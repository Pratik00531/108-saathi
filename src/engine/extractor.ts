import {
  HEDGE_RE,
  LANDMARK_RE,
  MEDICAL_FALSE_FRIEND_GUARD,
  PATIENT_RELATION_PATTERNS,
  RULES,
  SELF_CORRECTION_RE,
  UNCERTAINTY_RETRACTION_RE,
  isNegatedAfter,
  REMOTE_PAST_RE,
  HYPOTHETICAL_RE,
  NOW_RE,
  HEAVY_BLEED_ACROSS_RE,
} from './lexicon';
import { collapseParentCities, levenshtein, matchContextualLocations } from './vocabulary';
import { matchIndiaPlaces } from '../data/areaGeo';
import { applyDictionaryReplacements } from './districtDictionary';
import { inferMultiPersonCountFromLine, isSelfCallerClause } from './multiVictim';
import { UNCLEAR_CONFIDENCE, type Extraction, type FieldKey, type Lang, type Speaker, type TranscriptLine } from './types';

export { levenshtein };

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  शून्य: '0', जीरो: '0', ज़ीरो: '0', एक: '1', दो: '2', तीन: '3', चार: '4', पांच: '5', पाँच: '5', छह: '6', छः: '6', छे: '6', सात: '7', आठ: '8', नौ: '9',
  શૂન્ય: '0', એક: '1', બે: '2', ત્રણ: '3', ચાર: '4', પાંચ: '5', છ: '6', સાત: '7', આઠ: '8', નવ: '9',
  // romanised Hindi / Gujarati (only used inside a run of 6+ number words, so common words are safe)
  shunya: '0', shoonya: '0', sunya: '0', ek: '1', do: '2', teen: '3', tran: '3', char: '4', chaar: '4', paanch: '5', panch: '5',
  chhe: '6', chhah: '6', chha: '6', che: '6', saat: '7', sat: '7', aath: '8', aat: '8', nau: '9', nav: '9',
};

/** Phone numbers read out as words ("nau aath saat...", "nine eight two...") become digits. Needs 6+ in a row. */
function spokenDigits(text: string): string {
  const tokens = text.split(/(\s+|[,.।])/);
  const isNum = (t: string) => NUMBER_WORDS[t.toLowerCase()] !== undefined || /^\d+$/.test(t);
  let out = '';
  let i = 0;
  while (i < tokens.length) {
    let j = i;
    let digits = '';
    let count = 0;
    while (j < tokens.length && (isNum(tokens[j]) || /^(\s+|[,.।])$/.test(tokens[j]) || tokens[j] === '')) {
      if (isNum(tokens[j])) {
        digits += NUMBER_WORDS[tokens[j].toLowerCase()] ?? tokens[j];
        count++;
      }
      j++;
    }
    if (count >= 6 && digits.length >= 10) {
      out += digits + ' ';
      i = j;
    } else {
      out += tokens[i];
      i++;
    }
  }
  return out;
}

export function normalise(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\u0901/g, '\u0902')
    .replace(/\u093C/g, '')
    .replace(/\u095C/g, '\u0921')
    .replace(/\u095D/g, '\u0922')
    .replace(/\u095B/g, '\u091C')
    .replace(/\u095E/g, '\u092B')
    .replace(/[\u0966-\u096F]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[\u0AE6-\u0AEF]/g, (d) => String(d.charCodeAt(0) - 0xae6))
    .replace(/\u0964/g, '.')
    .replace(/^.*$/s, (t) => spokenDigits(t));
}

export function isUnclear(line: TranscriptLine): boolean {
  return line.confidence < UNCLEAR_CONFIDENCE || /\[unclear\]/i.test(line.text);
}

function snippetAround(text: string, start: number, end: number): string {
  const a = Math.max(0, start - 18);
  const b = Math.min(text.length, end + 18);
  return (a > 0 ? '…' : '') + text.slice(a, b).trim() + (b < text.length ? '…' : '');
}

const AREA_STOP = new Set(['mein', 'main', 'me', 'in', 'hum', 'hu', 'hoon', 'sorry', 'actually', 'માં', 'में', 'मे']);

/** No real caller utterance is longer than this; longer input is cut so one line can never freeze the UI. */
export const MAX_LINE_CHARS = 1200;

export function matchAreas(rawText: string): string[] {
  const text = rawText.length > MAX_LINE_CHARS ? rawText.slice(0, MAX_LINE_CHARS) : rawText;
  const ctx = matchContextualLocations(text);
  return collapseParentCities([...new Set([...ctx.areas, ...ctx.hospitals])]);
}

const LANDMARK_NOISE = new Set([
  'bhaiya', 'bhai', 'sir', 'madam', 'didi', 'ji', 'arre', 'please', 'jaldi', 'hello', 'haan', 'ha',
  'truck', 'bike', 'car', 'bus', 'auto', 'uh', 'um', 'so', 'currently', 'basically', 'this', 'that',
  'our', 'my', 'we', 'are', 'is', 'was', 'were', 'at', 'the', 'a', 'an', 'location', 'hamara', 'humara',
  'kuch', 'ye', 'yeh', 'wala', 'wali', 'jo', 'usme', 'uske', 'uska', 'ki', 'ka', 'ya', 'aur', 'and', 'or',
]);

/** Translates Indic landmark nouns/prepositions to English and strips Devanagari/Gujarati conversational filler. */
function normalizeChunkToEnglishLandmark(rawChunk: string): { cleaned: string; hadIndicScript: boolean } {
  const hadIndicScript = /[\u0900-\u097F\u0A80-\u0AFF]/.test(rawChunk);
  let s = rawChunk
    // Fix common ASR stutters ("Vip-Wipro" -> "Wipro") & brand spellings ("scalar" -> "Scaler")
    .replace(/\b([a-z]{2,4})-(\1[a-z]{2,})\b/gi, '$2')
    .replace(/\bscalar\b/gi, 'Scaler')
    // Multi-word Indic landmark phrases -> clean English
    .replace(/पेट्रोल\s*पंप|પેટ્રોલ\s*પંપ/g, ' Petrol Pump ')
    .replace(/राम\s*मंदिर|રામ\s*મંદિર/g, ' Ram Mandir ')
    .replace(/हनुमान\s*मंदिर|હનુમાન\s*મંદિર/g, ' Hanuman Mandir ')
    .replace(/गणेश\s*मंदिर|ગણેશ\s*મંદિર/g, ' Ganesh Mandir ')
    .replace(/शिव\s*मंदिर|શિવ\s*મંદિર/g, ' Shiv Mandir ')
    .replace(/गायत्री\s*मंदिर|ગાયત્રી\s*મંદિર/g, ' Gayatri Mandir ')
    .replace(/मंदिर|મંદિર/g, ' Mandir ')
    .replace(/मस्जिद|મસ્જિદ/g, ' Masjid ')
    .replace(/अस्पताल|हॉस्पिटल|दवाखान\S*|હોસ્પિટલ|દવાખાન\S*/g, ' Hospital ')
    .replace(/बस\s*स्टैंड|बस\s*स्टॉप|બસ\s*સ્ટેન્ડ/g, ' Bus Stand ')
    .replace(/रेलवे\s*स्टेशन|स्टेशन|રેલવે\s*સ્ટેશન|સ્ટેશન/g, ' Station ')
    .replace(/चार\s*रस्ता|चौराहा|चौकडी|चौक|ચાર\s*રસ્તા|ચોકડી/g, ' Char Rasta ')
    .replace(/सोसाइटी|सोसायटी|સોસાયટી/g, ' Society ')
    .replace(/स्कूल|સ્કૂલ/g, ' School ')
    .replace(/हाईवे|હાઈवे|હાઈવે/g, ' Highway ')
    .replace(/फ्लाईओवर|पुल/g, ' Flyover ')
    .replace(/गली|शेरी|શેરી/g, ' Lane ')
    .replace(/गेट(?:\s*नंबर)?/g, ' Gate ')
    .replace(/के\s*पीछे|पीछे|પાછળ/g, ' behind ')
    .replace(/के\s*सामने|सामने|સામે/g, ' opposite ')
    .replace(/के\s*पास|पास\s*में|पास|પાસે|નજીક/g, ' near ')
    .replace(/\b(?:नया|नई|नये)\b|નવું|નવા/g, ' New ');

  // Replace any Indic-script city/locality names with their canonical English names before stripping Indic filler
  for (const place of [...matchIndiaPlaces(rawChunk), ...matchAreas(rawChunk)]) {
    if (hadIndicScript && !new RegExp(`\\b${place.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(s)) {
      s = `${place} ${s}`;
    }
  }

  if (hadIndicScript) {
    // Remove all remaining Devanagari / Gujarati conversational grammar words ("कि हम ये का जो है उसमें उसके")
    s = s.replace(/[\u0900-\u097F\u0A80-\u0AFF]+/g, ' ');
  }
  s = s.replace(/\s+/g, ' ').trim();
  return { cleaned: s, hadIndicScript };
}

export function extractLandmarks(text: string): string[] {
  const out: string[] = [];
  for (const rawChunk of text.split(/[,.…!?।;]/)) {
    const { cleaned: chunk, hadIndicScript } = normalizeChunkToEnglishLandmark(rawChunk);
    if (!chunk) continue;
    LANDMARK_RE.lastIndex = 0;
    if (!LANDMARK_RE.test(chunk)) continue;
    // Keep a short window around the landmark word ("GIDC gate number do ke saamne"), not the whole clause
    const all = chunk.trim().split(/\s+/);
    const hits = [...chunk.matchAll(new RegExp(LANDMARK_RE.source, 'gi'))];
    let from = 0;
    let to = all.length;
    if (hits.length) {
      const wordAt = (i: number) => chunk.slice(0, i).trim().split(/\s+/).filter(Boolean).length;
      const first = hits[0];
      const last = hits[hits.length - 1];
      from = Math.max(0, wordAt(first.index!) - 3);
      to = Math.min(all.length, wordAt(last.index!) + last[0].trim().split(/\s+/).length + 4);
    }
    const words = all
      .slice(from, to)
      .filter((w) => {
        const cleanW = w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
        if (!cleanW) return false;
        if (matchAreas(cleanW).length > 0) return false;
        // When Indic filler was cleaned, also avoid duplicating canonical India places already extracted
        if (hadIndicScript && matchIndiaPlaces(cleanW).length > 0) return false;
        if (AREA_STOP.has(cleanW.toLowerCase()) || LANDMARK_NOISE.has(cleanW.toLowerCase())) return false;
        if (/^(?:hain|hai)$/i.test(cleanW)) return false;
        return true;
      });
    // Trailing story words after the landmark phrase ("... ke saamne truck ne") are dropped at the first verb-ish word.
    const stop = words.findIndex((w, i) => i > 0 && /^(ne|ko|wala|walon|walo|maar|maara|gira|gir|pada|pade|padi|hua|ho)$/i.test(w));
    const sliced = stop > 0 ? words.slice(0, stop) : words;
    // Deduplicate repeated words inside the same landmark phrase ("Scaler New campus Scaler behind" -> "Scaler New campus behind")
    const deduped: string[] = [];
    const seenLower = new Set<string>();
    for (const w of sliced) {
      const lw = w.toLowerCase();
      if (hadIndicScript && seenLower.has(lw)) continue;
      seenLower.add(lw);
      deduped.push(w);
    }
    if (deduped.length) out.push(deduped.slice(0, 7).join(' '));
  }
  return out;
}

function extractPatientMeta(text: string): { relation?: string; ageGroup?: string; gender?: string } | undefined {
  let relation: string | undefined;
  for (const [re, label] of PATIENT_RELATION_PATTERNS) {
    if (re.test(text)) {
      relation = label;
      break;
    }
  }
  const ageMatch = text.match(/\b(\d{1,3})\s*(saal|years?|yrs?|varsh|વર્ષ|साल)\b/i);
  const ageGroup = ageMatch
    ? `${ageMatch[1]} yrs`
    : /\b(bachcha|baccha|bacche|child|kid|baby)\b|बच्चा|બાળક/i.test(text)
      ? 'child'
      : /\b(dada|dadaji|dadi|nana|elderly|budhe)\b|दादा|દાદા/i.test(text)
        ? 'elderly'
        : undefined;
  const gender = /\b(wife|patni|mother|mummy|lady|woman|girl|she|beti|behen|dadi)\b|पत्नी|માતા|પત્ની/i.test(text)
    ? 'female'
    : /\b(husband|pati|father|papa|man|boy|he|beta|bhai|dada)\b|पापा|પિતા|પપ્પા/i.test(text)
      ? 'male'
      : undefined;
  if (!relation && !ageGroup && !gender) return undefined;
  return { relation, ageGroup, gender };
}

function symptomLabel(field: FieldKey, value: string): string | undefined {
  if (field === 'bleeding' && value === 'heavy') return 'Heavy bleeding';
  if (field === 'bleeding' && value === 'yes') return 'Bleeding';
  if (field === 'breathing' && value === 'no') return 'Not breathing';
  if (field === 'breathing' && value === 'difficult') return 'Difficulty breathing';
  if (field === 'conscious' && value === 'no') return 'Unconscious / unresponsive';
  if (field === 'incident' && value === 'cardiac') return 'Chest pain / possible cardiac';
  if (field === 'incident' && value === 'choking') return 'Airway obstruction / choking';
  if (field === 'incident' && value === 'labour') return 'Labour pain';
  if (field === 'incident' && value === 'burn') return 'Burn injury';
  return undefined;
}

function extractFieldsFromClause(text: string, hedged: boolean): Extraction[] {
  const results: Extraction[] = [];
  const done = new Set<FieldKey>();

  for (const rule of RULES) {
    if (done.has(rule.field)) continue;
    if (rule.field === 'incident' && rule.value === 'cardiac' && MEDICAL_FALSE_FRIEND_GUARD.nonCardiac.test(text)) {
      if (!/chest\s*pain|heart\s*attack|seen[ae]\s*(me|mein)\s*dard|सीने\s*में\s*दर्द/i.test(text)) continue;
    }
    if (rule.field === 'incident' && rule.value === 'choking' && MEDICAL_FALSE_FRIEND_GUARD.nonChokingCough.test(text)) {
      if (!/chok(e|ing)|gale\s*(me|mein)\s*(?:\S+\s+){0,2}(atak|fas)|गले\s*में\s*(?:\S+\s+){0,2}(अटक|फंस)|ગળામાં\s*(?:\S+\s+){0,2}(અટક|ફસા)/i.test(text)) {
        continue;
      }
    }

    const m = rule.re.exec(text);
    if (!m) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (rule.field === 'incident' && isNegatedAfter(text, end)) continue;
    let value = rule.value.startsWith('$') ? m[Number(rule.value.slice(1))] : rule.value;
    if (rule.field === 'callback') value = value.replace(/\D/g, '');
    if (rule.negValue && isNegatedAfter(text, end)) value = rule.negValue;

    const certainty: 'heard' | 'guess' = hedged ? 'guess' : rule.certainty;
    const isVital = rule.field === 'conscious' || rule.field === 'breathing' || rule.field === 'bleeding';
    results.push({
      field: rule.field,
      value,
      certainty,
      snippet: snippetAround(text, start, end),
      symptom: symptomLabel(rule.field, value),
      selfCallerStatus: isVital && isSelfCallerClause(text) ? true : undefined,
    });
    done.add(rule.field);
  }
  return results;
}

const CONTRAST_START_RE = /^(par|pr|lekin|magar|but|however|पर|लेकिन|मगर|પણ|પરંતુ)(?=\s|$)/i;
/** Splits "...behosh ho gaye the par abhi baat kar rahe hain" before the contrast word (keeps it on the next clause). */
const CONTRAST_SPLIT_RE = /\s+(?=(?:lekin|magar|but|however|लेकिन|मगर|પણ|પરંતુ)\s|(?:par|pr|पर)\s+(?:ab|abhi|अब|अभी|હવે)(?=\s|$))/i;
/** Splits unpunctuated ASR multi-person run-ons ("my father is not conscious and I am conscious", "I am conscious my father is not conscious"). */
const SUBJECT_SHIFT_SPLIT_RE =
  /\s+(?=(?:(?:and|aur|और|અને)\s+)?(?:my\s+(?:father|dad|mother|mom|wife|husband|brother|sister|friend|son|daughter|child)|i\s+am\b|i'm\b|he\s+is\b|she\s+is\b|the\s+other\b|(?:one|two|three|ek|do)\s+(?:person|people|is|are|log)\b))/i;

const VITAL_SEVERITY_ORDER: Partial<Record<FieldKey, string[]>> = {
  conscious: ['no', 'yes'],
  breathing: ['no', 'difficult', 'yes'],
  bleeding: ['heavy', 'yes', 'no'],
};

function isMoreSevereVital(field: FieldKey, candidate: string, current: string): boolean {
  const rank = VITAL_SEVERITY_ORDER[field];
  if (!rank) return false;
  const ci = rank.indexOf(candidate);
  const cu = rank.indexOf(current);
  return ci >= 0 && cu >= 0 && ci < cu;
}

function extractFieldsClauseAware(text: string): Extraction[] {
  const multiPerson = inferMultiPersonCountFromLine(text) !== null;
  const clauses = text
    .split(/(?:\.\.\.+|[,.!?\u0964;])+/)
    .flatMap((c) => c.split(CONTRAST_SPLIT_RE))
    .flatMap((c) => c.split(SUBJECT_SHIFT_SPLIT_RE))
    .map((c) => c.trim())
    .filter(Boolean);
  if (clauses.length <= 1) {
    return extractFieldsFromClause(text, HEDGE_RE.test(text));
  }
  const seen = new Set<FieldKey>();
  const out: Extraction[] = [];
  const heavy = HEAVY_BLEED_ACROSS_RE.exec(text);
  if (heavy && !HEDGE_RE.test(text)) {
    seen.add('bleeding');
    out.push({ field: 'bleeding', value: 'heavy', certainty: 'heard', snippet: snippetAround(text, heavy.index, heavy.index + heavy[0].length), symptom: symptomLabel('bleeding', 'heavy') });
  }
  for (const clause of clauses) {
    const clauseHedged = HEDGE_RE.test(clause);
    // "...behosh ho gaye the, par abhi baat kar rahe hain": a later clause about NOW (or after "par/lekin/but" for the SAME patient)
    // describes the patient's present state. When 2+ people are in the line ("my father is not conscious, but I am conscious"),
    // worst-victim priority applies so a conscious bystander/caller never masks an unconscious victim.
    const overrides = NOW_RE.test(clause) || (!multiPerson && CONTRAST_START_RE.test(clause));
    for (const ex of extractFieldsFromClause(clause, clauseHedged)) {
      if (!seen.has(ex.field)) {
        seen.add(ex.field);
        out.push(ex);
      } else if (multiPerson && VITAL_SEVERITY_ORDER[ex.field]) {
        const i = out.findIndex((o) => o.field === ex.field);
        if (i >= 0 && isMoreSevereVital(ex.field, ex.value, out[i].value)) {
          out[i] = { ...ex, selfCallerStatus: false, multiVictimWorst: true };
        }
      } else if (overrides && ex.field !== 'location' && ex.field !== 'callback') {
        const i = out.findIndex((o) => o.field === ex.field);
        if (i >= 0 && out[i].value !== ex.value && !(out[i].field === 'bleeding' && out[i].value === 'heavy')) out[i] = ex;
      }
    }
  }
  return out;
}

/** Strips negated old place phrases inside a correction clause ("Gota નહીં Ghatlodia", "Vasna nahi Paldi"). */
function stripNegatedPlacePrefix(text: string): { cleaned: string; negatedPlaces: string[] } {
  const negatedMatch = text.match(/(.{2,35}?)\s+(?:nahi|nahin|nathi|नहीं|નહીં)\s+(.+)/i);
  if (!negatedMatch) return { cleaned: text, negatedPlaces: [] };
  const negPart = negatedMatch[1];
  const rest = negatedMatch[2];
  const negPlaces = matchAreas(negPart);
  if (negPlaces.length > 0 && matchAreas(rest).length > 0) {
    return { cleaned: rest, negatedPlaces: negPlaces };
  }
  return { cleaned: text, negatedPlaces: [] };
}

function extractLocationFromClause(text: string): { value: string; landmark?: string; ambiguous: boolean; areas: string[] } | null {
  const ctx = matchContextualLocations(text);
  const hadIndic = /[\u0900-\u097F\u0A80-\u0AFF]/.test(text);
  const rawAreas = matchAreas(text);
  // Include Pan-India canonical English place names whenever Indic script is mixed or matchAreas has no hit
  const indiaPlaces = hadIndic ? collapseParentCities([...new Set([...rawAreas, ...matchIndiaPlaces(text)])]) : rawAreas;
  // Also preserve explicit parent metro name in English when spoken alongside its locality in mixed speech ("Bangalore ... electronic city")
  const explicitCities = hadIndic ? matchIndiaPlaces(text).filter((c) => !indiaPlaces.includes(c)) : [];
  const areas = [...indiaPlaces, ...explicitCities];
  const landmarks = extractLandmarks(text);
  const landmarkStr = landmarks.length ? landmarks.join(' · ') : undefined;

  if (ctx.ambiguous.length && rawAreas.length === ctx.ambiguous[0].candidates.length) {
    return {
      value: `${ctx.ambiguous[0].candidates.join(' / ')} (uncertain)${landmarkStr ? ' · ' + landmarkStr : ''}`,
      landmark: landmarkStr,
      ambiguous: true,
      areas: ctx.ambiguous[0].candidates,
    };
  }
  if (areas.length || landmarks.length) {
    const parts = [...new Set([...areas, ...landmarks])];
    return {
      value: parts.join(' · '),
      landmark: landmarkStr,
      ambiguous: ctx.ambiguous.length > 0,
      areas,
    };
  }
  return null;
}

/**
 * Pulls structured facts from ONE caller line.
 * Never runs on unclear audio. Location is always only a guess.
 */
/** Marker: correct whatever value the field currently holds (resolved in caseState.mergeEvidence). */
export const PREVIOUS_VALUE = '__previous__';
const CROSS_LINE_CORRECTABLE = new Set<FieldKey>(['patients', 'incident', 'callback']);

/** Removes clauses about the remote past or hypotheticals, unless they also speak about now. */
export function dropNonCurrentClauses(text: string): string {
  const parts = text.split(/((?:\.\.\.+|[,.!?\u0964;])+)/);
  let out = '';
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i] ?? '';
    const sep = parts[i + 1] ?? '';
    const stale = (REMOTE_PAST_RE.test(clause) || HYPOTHETICAL_RE.test(clause)) && !NOW_RE.test(clause);
    if (!stale) out += clause + sep;
  }
  return out;
}

const COUNT_NUM: Record<string, number> = {
  '1': 1, ek: 1, one: 1, एक: 1, એક: 1, '2': 2, do: 2, two: 2, दो: 2, બે: 2, '3': 3, teen: 3, three: 3, तीन: 3, ત્રણ: 3,
  '4': 4, char: 4, chaar: 4, four: 4, चार: 4, ચાર: 4, '5': 5, paanch: 5, panch: 5, five: 5, पांच: 5, પાંચ: 5,
};
const COUNT_UNIT =
  '(?:log|logon|aadmi|aurat|aurtein|bachche|bacche|bachcha|baccha|bachchi|ladke|ladka|ladki|ladkiyan|people|persons?|men|man|women|woman|kids?|children|child|jan|लोग|आदमी|औरत|बच्चे|बच्चा|बच्ची|लड़के|लड़का|लड़की|જણ|લોકો|બાળક|બાળકો|છોકરા|છોકરી)';
const COUNT_RE = new RegExp(`(?:^|[\\s,])(${Object.keys(COUNT_NUM).join('|')})\\s+${COUNT_UNIT}(?=$|[\\s,.!?])`, 'gi');

/** "do bachche aur ek aadmi" → 3. Sums two or more counted groups in one line (never a single one). */
export function summedPatientCount(text: string): number | null {
  const nums = [...text.matchAll(COUNT_RE)].map((m) => COUNT_NUM[m[1].toLowerCase()] ?? 0).filter((n) => n > 0);
  if (nums.length < 2 || !/\b(aur|and|ane|plus)\b|और|અને/i.test(text)) return null;
  const total = nums.reduce((a, b) => a + b, 0);
  return total >= 2 && total <= 20 ? total : null;
}

/** Subset phrases ("चारों में से दो लोग", "बाकी जो दो लोग", "out of 4 two people") describe a subgroup, never total headcount. */
const SUBSET_PATIENT_QUALIFIER_RE =
  /में\s*से|\bme(?:in)?\s*se\b|\bout\s+of\b|(?:^|[\s,.।])(?:बाकी|baki|baaki|remaining|other)\s*(?:जो\s*|jo\s*|के\s*)?(?:1|2|3|4|एक|दो|तीन|चार|ek|do|teen|one|two|three)(?=$|[\s,.।])|માંથી|બાકી(?:ના)?/i;

export function extractLine(line: TranscriptLine): Extraction[] {
  let out = extractLineInner(line);
  if (line.speaker !== 'caller' || isUnclear(line)) return out;
  const normText = normalise(String(line.text ?? '').slice(0, MAX_LINE_CHARS));
  if (SUBSET_PATIENT_QUALIFIER_RE.test(normText)) {
    out = out.map((e) => (e.field === 'patients' ? { ...e, inferredPatientFloor: true } : e));
  }
  const total = summedPatientCount(normText);
  if (total !== null) {
    const prev = out.find((e) => e.field === 'patients');
    const summed: Extraction = { ...(prev ?? out[0] ?? ({} as Extraction)), field: 'patients', value: String(total), certainty: 'heard' };
    if (!prev && !out[0]) return out;
    return [...out.filter((e) => e.field !== 'patients'), summed];
  }
  const multi = inferMultiPersonCountFromLine(normText);
  if (multi && multi.count >= 2 && !HEDGE_RE.test(normText)) {
    const prev = out.find((e) => e.field === 'patients');
    const prevNum = prev ? Number(prev.value) || 0 : 0;
    if (!prev || prevNum < multi.count) {
      const snippet = prev?.snippet ?? (normText.length > 80 ? normText.slice(0, 80) + '…' : normText);
      const nextPatients: Extraction = {
        field: 'patients',
        value: String(multi.count),
        certainty: multi.certainty === 'heard' ? 'heard' : prev?.certainty === 'heard' ? 'heard' : 'guess',
        inferredPatientFloor: true,
        snippet,
      };
      return [...out.filter((e) => e.field !== 'patients'), nextPatients];
    }
  }
  return out;
}

function extractLineInner(line: TranscriptLine): Extraction[] {
  if (line.speaker !== 'caller' || isUnclear(line)) return [];
  const rawNormalised = normalise(String(line.text ?? '').slice(0, MAX_LINE_CHARS));
  const { text: dictNormalised } = applyDictionaryReplacements(rawNormalised);
  const text = dropNonCurrentClauses(dictNormalised);
  if (!text.trim()) return [];
  const patientDetail = extractPatientMeta(text);

  // 1. Epistemic uncertainty / retraction handling
  const clauses = text
    .split(/(?:\.\.\.+|[,.!?\u0964;])+/)
    .map((c) => c.trim())
    .filter(Boolean);
  const uncertaintyIdx = clauses.findIndex((c) => UNCERTAINTY_RETRACTION_RE.test(c));
  if (uncertaintyIdx >= 0) {
    const uncertaintyClause = clauses[uncertaintyIdx];
    const explicitFields = new Set<FieldKey>();
    if (/saans|saas|breath|શ્વાસ|सांस/i.test(uncertaintyClause)) explicitFields.add('breathing');
    if (/hosh|behosh|conscious|ભાન|होश/i.test(uncertaintyClause)) explicitFields.add('conscious');
    if (/khoon|bleed|લોહી|खून/i.test(uncertaintyClause)) explicitFields.add('bleeding');

    // Only if the uncertainty clause itself names no field, retract the vital(s) from the preceding content clause(s)
    const retractedFields = new Set<FieldKey>(explicitFields);
    if (retractedFields.size === 0 && uncertaintyIdx > 0) {
      for (let j = uncertaintyIdx - 1; j >= 0; j--) {
        const prevClause = clauses[j];
        if (/^(nahi|nahin|nai|no|haan|han|ok|sorry|actually|नहीं|નહીં)$/i.test(prevClause)) continue;
        for (const ex of extractFieldsFromClause(prevClause, true)) {
          if (['breathing', 'conscious', 'bleeding', 'patients'].includes(ex.field)) {
            retractedFields.add(ex.field);
          }
        }
        if (retractedFields.size > 0) break;
      }
    }

    const nonRetracted: Extraction[] = [];
    const seen = new Set<FieldKey>();
    for (let idx = 0; idx < clauses.length; idx++) {
      if (idx === uncertaintyIdx) continue;
      const cl = clauses[idx];
      const clauseHedged = HEDGE_RE.test(cl);
      for (const ex of extractFieldsFromClause(cl, clauseHedged)) {
        if (!retractedFields.has(ex.field) && !seen.has(ex.field)) {
          seen.add(ex.field);
          nonRetracted.push(ex);
        }
      }
    }
    for (const f of retractedFields) {
      nonRetracted.push({
        field: f,
        value: 'unknown',
        certainty: 'guess',
        uncertaintyReset: true,
        snippet: text.length > 90 ? text.slice(0, 90) + '…' : text,
      });
    }
    const loc = extractLocationFromClause(text);
    if (loc) {
      nonRetracted.push({
        field: 'location',
        value: loc.value,
        certainty: 'guess',
        landmark: loc.landmark,
        snippet: text.length > 80 ? text.slice(0, 80) + '…' : text,
      });
    }
    if (patientDetail && nonRetracted.length > 0) {
      nonRetracted[0].patientDetail = patientDetail;
    }
    if (nonRetracted.length > 0) return nonRetracted;
  }

  // 2. Explicit self-correction ("Maninagar... sorry, actually Isanpur", "માફ કરજો, ગોતા નહીં ઘાટલોડિયા", "galti se bola, hum Paldi mein hain")
  const corrMatch = SELF_CORRECTION_RE.exec(text);
  if (corrMatch) {
    const beforeText = text.slice(0, corrMatch.index).trim();
    const rawAfterText = text.slice(corrMatch.index + corrMatch[0].length).trim();
    const { cleaned: afterText, negatedPlaces } = stripNegatedPlacePrefix(rawAfterText);
    const beforeLoc = beforeText ? extractLocationFromClause(beforeText) : null;
    const afterLoc = afterText ? extractLocationFromClause(afterText) : null;

    const beforeFields = beforeText ? extractFieldsClauseAware(beforeText) : [];
    const afterFields = afterText ? extractFieldsClauseAware(afterText) : [];
    const afterMap = new Map<FieldKey, Extraction>(afterFields.map((e) => [e.field, e]));

    const merged: Extraction[] = [];
    for (const bf of beforeFields) {
      const af = afterMap.get(bf.field);
      if (af && af.value !== bf.value) {
        merged.push({ ...af, correctionOf: bf.value });
        afterMap.delete(bf.field);
      } else if (!af) {
        merged.push(bf);
      }
    }
    for (const af of afterMap.values()) {
      // "sorry, teen log hain" on a NEW line corrects what was said before. Only for non-vital fields:
      // a flip on breathing/consciousness/bleeding stays a conflict so the dispatcher re-checks.
      if (!beforeText && CROSS_LINE_CORRECTABLE.has(af.field)) merged.push({ ...af, correctionOf: PREVIOUS_VALUE });
      else merged.push(af);
    }

    if (afterLoc) {
      const fromLoc =
        negatedPlaces[0] ?? (beforeLoc && beforeLoc.value !== afterLoc.value ? beforeLoc.value : undefined);
      merged.push({
        field: 'location',
        value: afterLoc.value,
        certainty: 'guess',
        replaceLocation: true,
        correctionOf: fromLoc,
        landmark: afterLoc.landmark,
        snippet: text.length > 90 ? text.slice(0, 90) + '…' : text,
      });
    } else if (beforeLoc) {
      merged.push({
        field: 'location',
        value: beforeLoc.value,
        certainty: 'guess',
        landmark: beforeLoc.landmark,
        snippet: text.length > 80 ? text.slice(0, 80) + '…' : text,
      });
    }

    if (patientDetail && merged.length > 0) {
      merged[0].patientDetail = patientDetail;
    }
    return merged;
  }

  // 3. Standard clause-aware extraction path
  const results = extractFieldsClauseAware(text);
  const loc = extractLocationFromClause(text);
  if (loc) {
    results.push({
      field: 'location',
      value: loc.value,
      certainty: 'guess',
      landmark: loc.landmark,
      snippet: text.length > 80 ? text.slice(0, 80) + '…' : text,
    });
  }
  if (patientDetail && results.length > 0) {
    results[0].patientDetail = patientDetail;
  }
  return results;
}

/**
 * Incremental extraction from a stable interim or clause segment while the caller is still speaking.
 * Always capped to 'guess' certainty downstream in caseReducer so interim speech never drives medical actions.
 */
export function extractStableSegment(
  text: string,
  meta: { id: string; t: number; speaker: Speaker; lang: Lang; confidence: number },
): Extraction[] {
  if (meta.speaker !== 'caller') return [];
  return extractLine({
    id: meta.id,
    t: meta.t,
    speaker: meta.speaker,
    text,
    lang: meta.lang,
    confidence: meta.confidence,
    interim: true,
  });
}
