import { UNCLEAR_CONFIDENCE, type CaseFields, type TranscriptLine } from './types';

export type PatientSeverity = 'critical' | 'serious' | 'stable' | 'unknown';

/** One row per person in a multi-victim call, filled only from what the caller said (never guessed). */
export interface PatientRow {
  id: string;
  /** "Patient 1", with who they are when the caller said it ("Father", "Caller") */
  label: string;
  who: string | null;
  conscious?: 'yes' | 'no';
  breathing?: 'yes' | 'no';
  bleeding?: 'heavy' | 'yes' | 'no';
  severity: PatientSeverity;
}

export interface MultiVictimSummary {
  total: number;
  /** Per-person breakdown, worst first. Empty for a single patient. */
  patients: PatientRow[];
  /** The caller said they themselves are not hurt ("mujhe kuch nahi hua", "I'm fine"). */
  callerUnhurt: boolean;
  isMulti: boolean;
  conscious: {
    unconscious: number;
    conscious: number;
    unassessed: number;
  };
  breathing: {
    critical: number; // not breathing or struggling
    ok: number;
  };
  bleeding: {
    heavy: number;
    moderate: number;
    none: number;
  };
  criticalCount: number;
  stableCount: number;
  unassessedCount: number;
  backupUnitAdvised: boolean;
  /** Concise breakdown for Incident Tag & Crew Tablet, e.g. "2 unconscious · 1 conscious · 1 heavy bleeding" */
  tagLine: string | null;
  /** Receiving Hospital ER pre-alert readiness line (beds & bay prep) */
  hospitalPrepLine: string;
  resuscitationBeds: number;
  traumaOrObsBays: number;
}

const WORD_NUM: Record<string, number> = {
  '1': 1, one: 1, a: 1, single: 1, ek: 1, एक: 1, એક: 1,
  '2': 2, two: 2, both: 2, do: 2, duno: 2, dono: 2, दो: 2, दोनों: 2, બે: 2, બંને: 2,
  '3': 3, three: 3, teen: 3, teeno: 3, tran: 3, तीन: 3, तीनों: 3, ત્રણ: 3,
  '4': 4, four: 4, char: 4, chaar: 4, चार: 4, ચાર: 4,
  '5': 5, five: 5, paanch: 5, panch: 5, पांच: 5, पाँच: 5, પાંચ: 5,
  '6': 6, six: 6, chhe: 6, छह: 6, છ: 6,
};

const NUM_TOKEN = '(?:1|2|3|4|5|6|one|two|three|four|five|six|both|ek|do|duno|dono|teen|teeno|tran|char|chaar|paanch|panch|एक|दो|दोनों|तीन|तीनों|चार|पांच|पाँच|એક|બે|બંને|ત્રણ|ચાર|પાંચ)';
const PERSON_OPT = '(?:\\s+(?:people|persons?|victims?|men|women|kids?|children|injured|of\\s+them|of\\s+us|log|logon|aadmi|aurat|jan|लोग|लोगों|आदमी|જણ|લોકો))?';

// Clause-level vital detectors (English, Roman Hindi/Gujarati, Devanagari, Gujarati)
const UNCONSCIOUS_CLAUSE_RE =
  /\b(?:unconscious|unresponsive|behosh|be-hosh|bebhan)\b|\b(?:not|never|isn'?t|aren'?t|wasn'?t|weren'?t)\s+(?:at\s+all\s+|fully\s+)?(?:conscious|awake|responsive|responding|waking|moving)\b|\b(?:won'?t|cannot|can'?t)\s+wake\b|\bhosh\s*me(?:in)?\s*(?:bhi\s*)?(?:nahi|nahin)\b|\b(?:uth|jaag|bol|hil)\s*(?:bhi\s*)?(?:nahi|nahin)\b|\bbhaa?n\s*(?:ma|maa|me|mein)?\s*(?:nathi|nahi|nahin)\b|बेहोश|होश\s*में\s*(?:भी\s*)?नहीं|(?:उठ|जाग|बोल)\s*(?:भी\s*)?नहीं|બેભાન|ભાન(?:માં)?\s*નથી|ઉઠતા\s*નથી/i;

const CONSCIOUS_CLAUSE_RE =
  /(?<!\b(?:not|no|never|isn't|isnt|aren't|arent|wasn't|weren't)\s+(?:at\s+all\s+|fully\s+)?)\b(?:conscious|awake)\b(?!\s*(?:nahi|nahin|nathi))|\bhosh\s*me(?:in)?\b(?!\s*(?:bhi\s*)?(?:nahi|nahin))|होश\s*में(?!\s*(?:भी\s*)?नहीं)|ભાનમાં(?!\s*નથી)|\b(?:is|am|are)\s+(?:fine|okay|ok|alright|talking|alert)\b|\b(?:main|mai|hum|ek|doosra)\s+(?:theek|thik)\s*(?:hoon|hu|hai|hain)\b/i;

const NOT_BREATHING_CLAUSE_RE =
  /\b(?:not|no|isn'?t|aren'?t)\s+breathing\b|\b(?:can'?t|cannot|struggling\s+to)\s+breathe\b|\bbreathless\b|\b(?:saans|saas|sans)\s*(?:bhi\s*)?(?:nahi|nahin|nai|nathi|band|ruk)\b|\b(?:saans|saas)\s*(?:lene\s*)?(?:me|mein)\s*(?:taklif|dikkat)\b|सांस\s*(?:भी\s*)?(?:नहीं|बंद|रुक)|सांस\s*लेने\s*में\s*(?:तकलीफ|दिक्कत)|શ્વાસ\s*(?:નથી|બંધ|લેવામાં\s*તકલીફ)/i;

const BREATHING_OK_CLAUSE_RE =
  /(?<!\b(?:not|no|isn't|isnt|aren't|arent)\s+)\b(?:is|am|are)\s+breathing\b|\bbreathing\s+(?:fine|ok|normally)\b|\b(?:saans|saas|sans)\s*(?:chal|le)\s*(?:rahi|raha|rahe)\b(?!\s*(?:nahi|nahin))|सांस\s*(?:चल|ले)\s*(?:रही|रहा|रहे)(?!\s*नहीं)|શ્વાસ\s*(?:ચાલે|લે)\s*છે/i;

const HEAVY_BLEED_CLAUSE_RE =
  /\b(?:heavy\s+bleeding|bleeding\s+(?:a\s+lot|heavily|badly|profusely|non-?stop))\b|\b(?:a\s+lot\s+of|lots\s+of|bahut|bohot|zyada|jyada)\s*(?:blood|bleeding|khoon|khun)\b|\bkhoon\s*ruk\s*(?:nahi|nahin)\b|(?:बहुत|ज्यादा)\s*(?:खून|ब्लीडिंग)|(?:ખૂબ|બહુ)\s*(?:લોહી|લોઈ)/i;

const NO_BLEED_CLAUSE_RE =
  /\bno\s+(?:blood|bleeding|khoon|khun)\b|\b(?:not|isn'?t|aren'?t)\s+bleeding\b|\b(?:bleeding|khoon|blood)\s*(?:toh\s*|bilkul\s*)?(?:nahi|nahin|nathi)\b|(?:खून|ब्लीडिंग)\s*नहीं|(?:લોહી|લોઈ)\s*નથી/i;

const MOD_BLEED_CLAUSE_RE =
  /\b(?:bleeding|khoon|khun)\b(?!\s*(?:nahi|nahin|nathi|group|test|pressure|sugar|bank|donat|ka\s*rishta))|खून(?!\s*(?:नहीं|का\s*रिश्ता))|લોહી(?!\s*નથી)/i;

const WE_ACCIDENT_RE =
  /\b(?:we\s+(?:got\s+into|had|were\s+in|met\s+with)\s+(?:an?\s+)?(?:accident|crash)|we\s+(?:crashed|fell)|our\s+(?:car|bike|auto|bus|vehicle|accident)|hum(?:ara|logon?\s*ka)\s+accident|हमारा\s+एक्सीडेंट|हम\s*लोगों\s*का\s*एक्सीडेंट|અમારો\s*અકસ્માત)\b/i;

type SubjectKey =
  | 'self'
  | 'father'
  | 'mother'
  | 'wife'
  | 'husband'
  | 'brother'
  | 'sister'
  | 'son'
  | 'daughter'
  | 'grandfather'
  | 'grandmother'
  | 'friend'
  | 'child'
  | 'driver';

const NAMED_SUBJECTS: [SubjectKey, RegExp, 'male' | 'female' | 'any'][] = [
  ['father', /\b(?:my\s+)?(?:father|dad|papa|pita|pitaji)\b|पापा|पिता|પપ્પા|પિતા/i, 'male'],
  ['mother', /\b(?:my\s+)?(?:mother|mom|mummy|mumma|maa|mata)\b|मम्मी|माँ|माता|મમ્મી|માતા/i, 'female'],
  ['wife', /\b(?:my\s+)?(?:wife|patni|biwi)\b|पत्नी|बीवी|પત્ની/i, 'female'],
  ['husband', /\b(?:my\s+)?(?:husband|pati)\b|पति|પતિ/i, 'male'],
  ['brother', /\b(?:my\s+)?(?:brother|bhai)\b(?!\s*(?:sahab|saheb|ji\s*jaldi))|भाई|ભાઈ/i, 'male'],
  ['sister', /\b(?:my\s+)?(?:sister|behen|bahan)\b|बहन|બહેન/i, 'female'],
  ['son', /\b(?:my\s+)?(?:son|beta)\b|बेटा|દીકરો/i, 'male'],
  ['daughter', /\b(?:my\s+)?(?:daughter|beti)\b|बेटी|દીકરી/i, 'female'],
  ['grandfather', /\b(?:my\s+)?(?:grandfather|grandpa|dada|dadaji|nana|nanaji)\b|दादाजी|दादा|नाना|દાદા/i, 'male'],
  ['grandmother', /\b(?:my\s+)?(?:grandmother|grandma|dadi|dadiji|nani)\b|दादी|नानी|દાદી/i, 'female'],
  ['friend', /\b(?:my\s+)?(?:friend|dost)\b|दोस्त|મિત્ર/i, 'any'],
  ['child', /\b(?:my\s+)?(?:child|kid|baby|bachcha|baccha)\b|बच्चा|બાળક/i, 'any'],
  ['driver', /\b(?:the\s+)?driver\b|ड्राइवर|ડ્રાઇવર/i, 'any'],
];

const SELF_SUBJECT_RE =
  /(?:^|\b(?:and|but|par|lekin|aur)\s+)(?:i\s+am|i'm|im|i\s+got|i\s+have|main|mai|mujhe|मैं|मुझे|હું|મને)\b/i;

const OTHER_PERSON_RE =
  /\b(?:the\s+other(?:\s+person|\s+one|\s+guy|\s+man|\s+woman)?|another\s+(?:person|one|man|woman)|doosra(?:\s+aadmi|\s+banda|\s+log)?|dusra|ek\s+aur|दूसरा|एक\s*और|બીજો)\b/i;

const ORD_FIRST_RE =
  /(?:^|\s)(?:उसमें\s*से\s*एक|उनमें\s*से\s*एक|इनमें\s*से\s*एक|पहला|पहले\s*वाले|एक\s*(?:को|का|की|वाला)|unme\s*se\s*ek|usme\s*se\s*ek|inme\s*se\s*ek|pehla|pehle\s*wale|ek\s*(?:ko|ka|ki|wala)|one\s+of\s+them|the\s+first(?:\s+one)?|first\s+one|તેમાંથી\s*એક|એકને)(?=\s|$|[,.।])/i;
const ORD_SECOND_RE =
  /(?:^|\s)(?:दूसरा|दूसरे|दूसरी|doosra|doosre|doosri|dusra|dusre|dusri|the\s+other(?:\s+one|\s+person|\s+guy|\s+man|\s+woman)?|second\s+one|બીજો|બીજા|બીજી)(?=\s|$|[,.।])/i;
const ORD_THIRD_RE = /(?:^|\s)(?:तीसरा|तीसरे|तीसरी|teesra|teesre|tisra|third\s+one|the\s+third|ત્રીજો|ત્રીજા)(?=\s|$|[,.।])/i;
const HI_PRONOUN_RE =
  /(?:^|\s)(?:उसका|उसकी|उसको|उसे|उसके|वो|वह|uska|uski|usko|uske|use|woh|wo|tenu|teni|તેનો|તેની|તેને|એનો|એની|એને)(?=\s|$|[,.।])/i;
const SELF_FINE_RE =
  /(?:मुझे|मुझको|मेको|मेरे\s*को|mujhe|mujhko|meko|mereko|mane|મને)\s*(?:तो\s*|to\s*)?(?:कुछ|kuch|kai|કંઈ)\s*(?:भी\s*|bhi\s*)?(?:नहीं|nahi|nahin|nathi|નથી)\s*(?:हुआ|hua|thayu|થયું)?|\bi(?:'m|\s+am)\s+(?:fine|ok(?:ay)?|not\s+hurt|unhurt|safe)\b|(?:^|\s)(?:मैं|main|mai|हम)\s+(?:fine|ठीक|theek|thik|safe)(?=\s|$|[,.।])|\bnothing\s+happened\s+to\s+me\b/i;

const PRONOUN_MALE_RE = /(?:^|\b(?:and|but|par|lekin|aur)\s+)he\s+(?:is|isn'?t|was|has|can'?t|won'?t)\b/i;
const PRONOUN_FEMALE_RE = /(?:^|\b(?:and|but|par|lekin|aur)\s+)she\s+(?:is|isn'?t|was|has|can'?t|won'?t)\b/i;

interface PersonVitals {
  conscious?: 'yes' | 'no';
  breathing?: 'yes' | 'no';
  bleeding?: 'heavy' | 'yes' | 'no';
}

/** True when a clause strictly reports the caller's own status ("I am conscious", "main theek hoon") with no other person named. */
export function isSelfCallerClause(clause: string): boolean {
  if (!SELF_SUBJECT_RE.test(clause)) return false;
  for (const [, re] of NAMED_SUBJECTS) {
    if (re.test(clause)) return false;
  }
  return true;
}

function splitIntoSubClauses(text: string): string[] {
  return text
    .split(/(?:[,.!?;।\u0964]+|\s+(?:and|but|while|whereas|aur|par|lekin|magar|और|पर|लेकिन|અને|પણ)\s+)/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseLeadingCount(clause: string): number | null {
  const re = new RegExp(
    `(?:^|\\b)${NUM_TOKEN}${PERSON_OPT}\\s+(?:are|is|were|have|has|got|not|unconscious|awake|conscious|bleeding|breathing|behosh|hosh|saans|khoon|fine|okay|ok|theek|thik|बेहोश|होश|सांस|खून|બેભાન|ભાન)`,
    'i',
  );
  const m = clause.match(new RegExp(`(${NUM_TOKEN})`, 'i'));
  if (!re.test(clause) || !m) return null;
  // Guard against "108" or ages ("45 years")
  if (/\b\d+\s*(?:saal|years?|yrs?|min|minutes?)\b/i.test(clause)) return null;
  return WORD_NUM[m[1].toLowerCase()] ?? null;
}

/**
 * Inspects a single normalized caller line and returns an inferred multi-person count (>= 2) when multiple
 * distinct victims or counted victim sub-groups are clearly described in that line.
 */
export function inferMultiPersonCountFromLine(text: string): { count: number; certainty: 'heard' | 'guess' } | null {
  const summary = analyzeClausesForVictims([text]);
  if (summary.countedTotal >= 2) {
    return { count: summary.countedTotal, certainty: 'heard' };
  }
  if (summary.subjectCount >= 2) {
    return { count: summary.subjectCount, certainty: 'guess' };
  }
  if (summary.weAccident) {
    return { count: 2, certainty: 'guess' };
  }
  return null;
}

function analyzeClausesForVictims(texts: string[]) {
  const people = new Map<string, PersonVitals>();
  let lastNamedKey: string | null = null;
  let lastNamedGender: 'male' | 'female' | 'any' = 'any';
  let otherSeq = 0;
  let weAccident = false;
  let callerUnhurt = false;

  // Explicit counted group tallies ("2 people are not awake, 1 is awake")
  let countedUnconscious = 0;
  let countedConscious = 0;
  let countedNotBreathing = 0;
  let countedBreathingOk = 0;
  let countedHeavyBleed = 0;
  let countedModBleed = 0;
  let countedNoBleed = 0;

  for (const text of texts) {
    if (WE_ACCIDENT_RE.test(text)) weAccident = true;
    const clauses = splitIntoSubClauses(text);
    for (const cl of clauses) {
      // "Mujhe kuch nahi hua" / "I'm fine": the caller is not a patient. Never turn this into a vital.
      if (SELF_FINE_RE.test(cl)) {
        callerUnhurt = true;
        people.delete('self');
        continue;
      }
      // "Unme se ek…" with no vital in this clause: remember that "person 1" is now being talked about.
      const ordFirst = ORD_FIRST_RE.test(cl);
      const ordSecond = !ordFirst && ORD_SECOND_RE.test(cl);
      const ordThird = !ordFirst && !ordSecond && ORD_THIRD_RE.test(cl);
      const hasUnconscious = UNCONSCIOUS_CLAUSE_RE.test(cl);
      const hasConscious = !hasUnconscious && CONSCIOUS_CLAUSE_RE.test(cl);
      const hasNotBreathing = NOT_BREATHING_CLAUSE_RE.test(cl);
      const hasBreathingOk = !hasNotBreathing && BREATHING_OK_CLAUSE_RE.test(cl);
      const hasHeavyBleed = HEAVY_BLEED_CLAUSE_RE.test(cl);
      const hasNoBleed = !hasHeavyBleed && NO_BLEED_CLAUSE_RE.test(cl);
      const hasModBleed = !hasHeavyBleed && !hasNoBleed && MOD_BLEED_CLAUSE_RE.test(cl);

      const hasAnyVital =
        hasUnconscious || hasConscious || hasNotBreathing || hasBreathingOk || hasHeavyBleed || hasNoBleed || hasModBleed;

      // 1. Check explicit counted sub-group first ("two persons are not awake", "1 is awake", "do log behosh hain")
      const grpCount = hasAnyVital ? parseLeadingCount(cl) : null;
      let matchedNamed = false;
      for (const [, re] of NAMED_SUBJECTS) {
        if (re.test(cl)) {
          matchedNamed = true;
          break;
        }
      }

      if (grpCount !== null && !matchedNamed) {
        if (hasUnconscious) countedUnconscious = Math.max(countedUnconscious, grpCount);
        if (hasConscious) countedConscious = Math.max(countedConscious, grpCount);
        if (hasNotBreathing) countedNotBreathing = Math.max(countedNotBreathing, grpCount);
        if (hasBreathingOk) countedBreathingOk = Math.max(countedBreathingOk, grpCount);
        if (hasHeavyBleed) countedHeavyBleed = Math.max(countedHeavyBleed, grpCount);
        if (hasModBleed) countedModBleed = Math.max(countedModBleed, grpCount);
        if (hasNoBleed) countedNoBleed = Math.max(countedNoBleed, grpCount);
        continue;
      }

      // 2. Check individual distinct subject mentions
      let subjectKey: string | null = null;
      for (const [key, re, gender] of NAMED_SUBJECTS) {
        if (re.test(cl)) {
          subjectKey = key;
          lastNamedKey = key;
          lastNamedGender = gender;
          break;
        }
      }

      if (!subjectKey && (ordFirst || ordSecond || ordThird)) {
        subjectKey = ordFirst ? 'ord_1' : ordSecond ? 'ord_2' : 'ord_3';
        lastNamedKey = subjectKey;
        lastNamedGender = 'any';
        if (!hasAnyVital) {
          if (!people.has(subjectKey)) people.set(subjectKey, {});
          continue;
        }
      }

      if (!subjectKey && OTHER_PERSON_RE.test(cl) && hasAnyVital) {
        subjectKey = `other_${++otherSeq}`;
      }

      // Hindi/Gujarati pronoun ("uska saans nahi", "उसको बहुत खून") refers to the person just mentioned.
      if (!subjectKey && hasAnyVital && lastNamedKey && HI_PRONOUN_RE.test(cl)) {
        subjectKey = lastNamedKey;
      }

      if (!subjectKey && SELF_SUBJECT_RE.test(cl)) {
        // Count caller themselves only if they report a vital/injury OR said "we got into an accident"
        const selfInjured = /\b(?:i\s+(?:got\s+hurt|am\s+injured|am\s+bleeding|fell)|mujhe\s+chot|मुझे\s+चोट)\b/i.test(cl);
        if (hasAnyVital || selfInjured) {
          subjectKey = 'self';
        }
      }

      if (!subjectKey && hasAnyVital && (PRONOUN_MALE_RE.test(cl) || PRONOUN_FEMALE_RE.test(cl))) {
        const isMale = PRONOUN_MALE_RE.test(cl);
        const pronounGender = isMale ? 'male' : 'female';
        const prev = lastNamedKey ? people.get(lastNamedKey) : undefined;
        const temporalRecovery = /\b(?:now|ab|abhi|अब|अभी)\b/i.test(cl);
        const conflictsWithLast =
          prev &&
          !temporalRecovery &&
          ((hasConscious && prev.conscious === 'no') ||
            (hasUnconscious && prev.conscious === 'yes') ||
            (hasBreathingOk && prev.breathing === 'no') ||
            (hasNotBreathing && prev.breathing === 'yes'));
        const genderMismatch =
          lastNamedKey && lastNamedGender !== 'any' && lastNamedGender !== pronounGender;

        if (conflictsWithLast || genderMismatch || !lastNamedKey) {
          subjectKey = `other_${pronounGender}`;
        } else {
          subjectKey = lastNamedKey;
        }
      }

      if (subjectKey) {
        const cur = people.get(subjectKey) ?? {};
        if (hasUnconscious) cur.conscious = 'no';
        else if (hasConscious && cur.conscious !== 'no') cur.conscious = 'yes';
        if (hasNotBreathing) cur.breathing = 'no';
        else if (hasBreathingOk && cur.breathing !== 'no') cur.breathing = 'yes';
        if (hasHeavyBleed) cur.bleeding = 'heavy';
        else if (hasModBleed && cur.bleeding !== 'heavy') cur.bleeding = 'yes';
        else if (hasNoBleed && !cur.bleeding) cur.bleeding = 'no';
        people.set(subjectKey, cur);
      }
    }
  }

  // If "we got into an accident" was said and 1 other relative was tracked without explicit self status, caller is person #2
  if (weAccident && !callerUnhurt && people.size === 1 && !people.has('self')) {
    people.set('self', { conscious: 'yes' });
  }

  const countedTotal = Math.max(
    countedUnconscious + countedConscious,
    countedNotBreathing + countedBreathingOk,
    countedHeavyBleed + countedModBleed + countedNoBleed,
  );

  return {
    people,
    callerUnhurt,
    subjectCount: people.size,
    weAccident,
    countedTotal,
    counted: {
      unconscious: countedUnconscious,
      conscious: countedConscious,
      notBreathing: countedNotBreathing,
      breathingOk: countedBreathingOk,
      heavyBleed: countedHeavyBleed,
      modBleed: countedModBleed,
      noBleed: countedNoBleed,
    },
  };
}

/**
 * Derives per-condition victim counts across all clear caller utterances + Dispatch Card fields,
 * and builds the simultaneous Ambulance Crew & Receiving Hospital ER Pre-Alert summary.
 */
export function deriveMultiVictim(lines: TranscriptLine[], fields: CaseFields): MultiVictimSummary {
  const clearCallerTexts = lines
    .filter((l) => l.speaker === 'caller' && !l.interim && l.confidence >= UNCLEAR_CONFIDENCE && !/\[unclear\]/i.test(l.text))
    .map((l) => l.text);

  const parsed = analyzeClausesForVictims(clearCallerTexts);

  let subjUnconscious = 0;
  let subjConscious = 0;
  let subjNotBreathing = 0;
  let subjBreathingOk = 0;
  let subjHeavyBleed = 0;
  let subjModBleed = 0;
  let subjNoBleed = 0;

  for (const v of parsed.people.values()) {
    if (v.conscious === 'no') subjUnconscious++;
    else if (v.conscious === 'yes') subjConscious++;
    if (v.breathing === 'no') subjNotBreathing++;
    else if (v.breathing === 'yes') subjBreathingOk++;
    if (v.bleeding === 'heavy') subjHeavyBleed++;
    else if (v.bleeding === 'yes') subjModBleed++;
    else if (v.bleeding === 'no') subjNoBleed++;
  }

  let unconscious = Math.max(parsed.counted.unconscious, subjUnconscious);
  let conscious = Math.max(parsed.counted.conscious, subjConscious);
  let notBreathing = Math.max(parsed.counted.notBreathing, subjNotBreathing);
  let breathingOk = Math.max(parsed.counted.breathingOk, subjBreathingOk);
  let heavyBleed = Math.max(parsed.counted.heavyBleed, subjHeavyBleed);
  let modBleed = Math.max(parsed.counted.modBleed, subjModBleed);
  let noBleed = Math.max(parsed.counted.noBleed, subjNoBleed);

  const fieldPatients =
    fields.patients.value && fields.patients.status !== 'unknown' && fields.patients.status !== 'conflict'
      ? Math.max(1, Number(fields.patients.value) || 1)
      : 0;

  // Ensure confirmed/heard card vitals are reflected at least once
  if (fields.conscious.status !== 'conflict' && fields.conscious.status !== 'unknown') {
    if (fields.conscious.value === 'no' && unconscious === 0) unconscious = 1;
    if (fields.conscious.value === 'yes' && conscious === 0 && unconscious === 0) conscious = 1;
  }
  if (fields.breathing.status !== 'conflict' && fields.breathing.status !== 'unknown') {
    if ((fields.breathing.value === 'no' || fields.breathing.value === 'difficult') && notBreathing === 0) notBreathing = 1;
    if (fields.breathing.value === 'yes' && breathingOk === 0 && notBreathing === 0) breathingOk = 1;
  }
  if (fields.bleeding.status !== 'conflict' && fields.bleeding.status !== 'unknown') {
    if (fields.bleeding.value === 'heavy' && heavyBleed === 0) heavyBleed = 1;
    if (fields.bleeding.value === 'yes' && modBleed === 0 && heavyBleed === 0) modBleed = 1;
    if (fields.bleeding.value === 'no' && noBleed === 0 && heavyBleed === 0 && modBleed === 0) noBleed = 1;
  }

  const impliedMin = Math.max(
    1,
    fieldPatients,
    parsed.countedTotal,
    parsed.subjectCount,
    unconscious + conscious,
    notBreathing + breathingOk,
    heavyBleed + modBleed + noBleed,
  );
  // Dispatcher-confirmed patient count always wins if explicitly set
  const total =
    fields.patients.confirmedByDispatcher && fieldPatients >= 1
      ? Math.max(fieldPatients, unconscious + conscious)
      : impliedMin;

  const isMulti = total >= 2;
  const unassessedConscious = Math.max(0, total - (unconscious + conscious));

  const criticalCount = Math.min(
    total,
    Math.max(unconscious, notBreathing, heavyBleed),
  );
  const stableCount = Math.min(
    Math.max(0, total - criticalCount),
    Math.max(conscious, breathingOk, modBleed > 0 ? 0 : noBleed),
  );
  const unassessedCount = Math.max(0, total - criticalCount - stableCount);
  const backupUnitAdvised = criticalCount >= 2 || total >= 4;

  // Build concise human breakdown line ONLY when >= 2 victims
  let tagLine: string | null = null;
  if (isMulti) {
    const parts: string[] = [];
    if (unconscious > 0 || conscious > 0) {
      const cParts: string[] = [];
      if (unconscious > 0) cParts.push(`${unconscious} unconscious`);
      if (conscious > 0) cParts.push(`${conscious} conscious`);
      if (unassessedConscious > 0 && (unconscious > 0 || conscious > 0)) cParts.push(`${unassessedConscious} unassessed`);
      parts.push(cParts.join(', '));
    } else {
      parts.push(`${total} people reported (vitals pending)`);
    }
    if (heavyBleed > 0) parts.push(`${heavyBleed} heavy bleeding`);
    else if (modBleed > 0) parts.push(`${modBleed} bleeding`);
    if (notBreathing > 0) parts.push(`${notBreathing} breathing distress/stopped`);
    tagLine = parts.join(' · ');
  }

  // Hospital ER bed & equipment pre-alert sizing
  const resuscitationBeds = Math.max(criticalCount, fields.incident.value === 'cardiac' ? 1 : 0);
  const traumaOrObsBays = Math.max(0, total - resuscitationBeds);

  const bedParts: string[] = [];
  if (resuscitationBeds > 0) {
    bedParts.push(`${resuscitationBeds} resuscitation/ICU ${resuscitationBeds === 1 ? 'bed' : 'beds'}`);
  }
  if (traumaOrObsBays > 0) {
    const bayType = fields.incident.value === 'labour' ? 'maternity delivery bay' : 'trauma/observation';
    bedParts.push(`${traumaOrObsBays} ${bayType} ${traumaOrObsBays === 1 ? 'bay' : 'bays'}`);
  }
  if (!bedParts.length) {
    bedParts.push('1 emergency bay');
  }

  const teamPrep: string[] = [];
  if (notBreathing > 0) teamPrep.push('Airway/CPR team');
  if (heavyBleed > 0) teamPrep.push('Trauma & O-neg blood prep');
  else if (fields.incident.value === 'cardiac') teamPrep.push('Cath/ECG standby');
  else if (fields.incident.value === 'labour') teamPrep.push('Obstetric/neonatal standby');
  else if (unconscious > 0) teamPrep.push('Neuro/trauma assessment');

  const patients = isMulti ? buildPatientRows(parsed.people, parsed.counted, total, fields) : [];

  const hospitalPrepLine = `Hold ${bedParts.join(' + ')}${teamPrep.length ? ` · ${teamPrep.join(', ')}` : ''}`;

  return {
    total,
    patients,
    callerUnhurt: parsed.callerUnhurt,
    isMulti,
    conscious: {
      unconscious,
      conscious,
      unassessed: unassessedConscious,
    },
    breathing: {
      critical: notBreathing,
      ok: breathingOk,
    },
    bleeding: {
      heavy: heavyBleed,
      moderate: modBleed,
      none: noBleed,
    },
    criticalCount,
    stableCount,
    unassessedCount,
    backupUnitAdvised,
    tagLine,
    hospitalPrepLine,
    resuscitationBeds,
    traumaOrObsBays,
  };
}

const WHO_LABEL: Record<string, string> = {
  self: 'Caller',
  father: 'Father',
  mother: 'Mother',
  wife: 'Wife',
  husband: 'Husband',
  brother: 'Brother',
  sister: 'Sister',
  son: 'Son',
  daughter: 'Daughter',
  grandfather: 'Grandfather',
  grandmother: 'Grandmother',
  friend: 'Friend',
  child: 'Child',
  driver: 'Driver',
};

export function severityOf(p: Pick<PatientRow, 'conscious' | 'breathing' | 'bleeding'>): PatientSeverity {
  if (p.breathing === 'no' || p.conscious === 'no' || p.bleeding === 'heavy') return 'critical';
  if (p.bleeding === 'yes') return 'serious';
  if (p.conscious === 'yes' || p.breathing === 'yes' || p.bleeding === 'no') return 'stable';
  return 'unknown';
}

const SEV_ORDER: Record<PatientSeverity, number> = { critical: 0, serious: 1, unknown: 2, stable: 3 };

/**
 * One row per person. Named people ("my father", "the other one") keep what was said about them; counted groups
 * ("do log behosh hain") and the card's own vitals fill people we have no name for; the rest stay blank (unknown).
 */
function buildPatientRows(
  people: Map<string, PersonVitals>,
  counted: { unconscious: number; conscious: number; notBreathing: number; breathingOk: number; heavyBleed: number; modBleed: number; noBleed: number },
  total: number,
  fields: CaseFields,
): PatientRow[] {
  type Draft = PersonVitals & { key: string; who: string | null };
  const rows: Draft[] = [];
  for (const [key, v] of people) {
    const who = WHO_LABEL[key] ?? null;
    rows.push({ key, who, ...v });
  }
  const ensure = <K extends keyof PersonVitals>(field: K, value: NonNullable<PersonVitals[K]>, n: number) => {
    let have = rows.filter((r) => r[field] === value).length;
    while (have < n) {
      const free = rows.find((r) => r[field] === undefined);
      if (free) (free as PersonVitals)[field] = value;
      else if (rows.length < Math.max(total, 1)) rows.push({ key: `g_${rows.length}`, who: null, [field]: value } as Draft);
      else break;
      have++;
    }
  };
  ensure('conscious', 'no', counted.unconscious);
  ensure('conscious', 'yes', counted.conscious);
  ensure('breathing', 'no', counted.notBreathing);
  ensure('breathing', 'yes', counted.breathingOk);
  ensure('bleeding', 'heavy', counted.heavyBleed);
  ensure('bleeding', 'yes', counted.modBleed);
  ensure('bleeding', 'no', counted.noBleed);

  // The card's single-patient vitals must appear on at least one person.
  const usable = (k: 'conscious' | 'breathing' | 'bleeding') =>
    fields[k].status !== 'conflict' && fields[k].status !== 'unknown' ? fields[k].value : null;
  const c = usable('conscious');
  if (c === 'no' || c === 'yes') ensure('conscious', c, 1);
  const b = usable('breathing');
  if (b === 'no' || b === 'difficult') ensure('breathing', 'no', 1);
  else if (b === 'yes') ensure('breathing', 'yes', 1);
  const bl = usable('bleeding');
  if (bl === 'heavy' || bl === 'yes' || bl === 'no') ensure('bleeding', bl, 1);

  while (rows.length < total) rows.push({ key: `g_${rows.length}`, who: null });

  return rows
    .slice(0, Math.max(total, rows.length))
    .map((r) => ({ ...r, severity: severityOf(r) }))
    .sort((a, b2) => SEV_ORDER[a.severity] - SEV_ORDER[b2.severity])
    .map((r, i) => ({
      id: r.key,
      label: `Patient ${i + 1}`,
      who: r.who,
      conscious: r.conscious,
      breathing: r.breathing,
      bleeding: r.bleeding,
      severity: r.severity,
    }));
}
