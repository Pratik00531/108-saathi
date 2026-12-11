import {
  AREAS,
  AREA_ALIASES,
  HEDGE_RE,
  LANDMARK_RE,
  MEDICAL_FALSE_FRIEND_GUARD,
  PATIENT_RELATION_PATTERNS,
  RULES,
  SELF_CORRECTION_RE,
  UNCERTAINTY_RETRACTION_RE,
  isNegatedAfter,
} from './lexicon';
import { levenshtein, matchContextualLocations } from './vocabulary';
import { UNCLEAR_CONFIDENCE, type Extraction, type FieldKey, type Lang, type Speaker, type TranscriptLine } from './types';

export { levenshtein };

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  शून्य: '0', जीरो: '0', ज़ीरो: '0', एक: '1', दो: '2', तीन: '3', चार: '4', पांच: '5', पाँच: '5', छह: '6', छः: '6', छे: '6', सात: '7', आठ: '8', नौ: '9',
  શૂન્ય: '0', એક: '1', બે: '2', ત્રણ: '3', ચાર: '4', પાંચ: '5', છ: '6', સાત: '7', આઠ: '8', નવ: '9',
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

export function matchAreas(text: string): string[] {
  const ctx = matchContextualLocations(text);
  const found = new Set<string>([...ctx.areas, ...ctx.hospitals]);
  for (const [alias, area] of Object.entries(AREA_ALIASES)) if (text.toLowerCase().includes(alias)) found.add(area);
  const words = text.toLowerCase().match(/[a-z]{4,}/g) || [];
  for (const w of words) {
    for (const area of AREAS) {
      const a = area.toLowerCase();
      const maxDist = a.length >= 8 ? 2 : a.length >= 6 ? 1 : 0;
      if (w === a || (w.length >= 6 && levenshtein(w, a) <= maxDist)) found.add(area);
    }
  }
  return [...found];
}

export function extractLandmarks(text: string): string[] {
  const out: string[] = [];
  for (const chunk of text.split(/[,.…!?]/)) {
    LANDMARK_RE.lastIndex = 0;
    if (!LANDMARK_RE.test(chunk)) continue;
    const words = chunk
      .trim()
      .split(/\s+/)
      .filter((w) => matchAreas(w).length === 0 && !AREA_STOP.has(w.toLowerCase()) && !/છીએ|છે|hain|hai$/i.test(w));
    if (words.length) out.push(words.slice(0, 8).join(' '));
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
    results.push({
      field: rule.field,
      value,
      certainty,
      snippet: snippetAround(text, start, end),
      symptom: symptomLabel(rule.field, value),
    });
    done.add(rule.field);
  }
  return results;
}

function extractFieldsClauseAware(text: string): Extraction[] {
  const clauses = text
    .split(/(?:\.\.\.+|[,.!?\u0964;])+/)
    .map((c) => c.trim())
    .filter(Boolean);
  if (clauses.length <= 1) {
    return extractFieldsFromClause(text, HEDGE_RE.test(text));
  }
  const seen = new Set<FieldKey>();
  const out: Extraction[] = [];
  for (const clause of clauses) {
    const clauseHedged = HEDGE_RE.test(clause);
    for (const ex of extractFieldsFromClause(clause, clauseHedged)) {
      if (!seen.has(ex.field)) {
        seen.add(ex.field);
        out.push(ex);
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
  const areas = matchAreas(text);
  const landmarks = extractLandmarks(text);
  const landmarkStr = landmarks.length ? landmarks.join(' · ') : undefined;

  if (ctx.ambiguous.length && areas.length === ctx.ambiguous[0].candidates.length) {
    return {
      value: `${ctx.ambiguous[0].candidates.join(' / ')} (uncertain)${landmarkStr ? ' · ' + landmarkStr : ''}`,
      landmark: landmarkStr,
      ambiguous: true,
      areas: ctx.ambiguous[0].candidates,
    };
  }
  if (areas.length || landmarks.length) {
    return {
      value: [...areas, ...landmarks].join(' · '),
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
export function extractLine(line: TranscriptLine): Extraction[] {
  if (line.speaker !== 'caller' || isUnclear(line)) return [];
  const text = normalise(line.text);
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
      merged.push(af);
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
