import { UNCLEAR_CONFIDENCE, type CaseFields, type TranscriptLine } from './types';

export type PatientSeverity = 'critical' | 'serious' | 'stable' | 'unknown';

/** One row per injured person in a multi-victim call, filled strictly from what the caller reported. */
export interface PatientRow {
  id: string;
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
  seriousCount: number;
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
  '3': 3, three: 3, teen: 3, teeno: 3, teenon: 3, tran: 3, तीन: 3, तीनों: 3, ત્રણ: 3,
  '4': 4, four: 4, char: 4, chaar: 4, charon: 4, chaaron: 4, चार: 4, चारों: 4, ચાર: 4,
  '5': 5, five: 5, paanch: 5, panch: 5, पांच: 5, पाँच: 5, पांचों: 5, પાંચ: 5,
  '6': 6, six: 6, chhe: 6, छह: 6, છ: 6,
};

const NUM_TOKEN =
  '(?:1|2|3|4|5|6|one|two|three|four|five|six|both|ek|do|duno|dono|teen|teeno|teenon|tran|char|chaar|charon|chaaron|paanch|panch|एक|दो|दोनों|तीन|तीनों|चार|चारों|पांच|पाँच|पांचों|એક|બે|બંને|ત્રણ|ચાર|પાંચ)';

// Clause-level vital detectors (English, Hinglish, Devanagari, Gujarati)
const UNCONSCIOUS_CLAUSE_RE =
  /\b(?:unconscious|unresponsive|behosh|be-hosh|bebhan)\b|\b(?:not|never|isn'?t|aren'?t|wasn'?t|weren'?t)\s+(?:at\s+all\s+|fully\s+)?(?:conscious|awake|responsive|responding|waking|moving)\b|\b(?:won'?t|cannot|can'?t)\s+wake\b|\bhosh\s*me(?:in)?\s*(?:bhi\s*)?(?:nahi|nahin)\b|\b(?:uth|jaag|bol|hil)\s*(?:bhi\s*)?(?:nahi|nahin)\b|\bbhaa?n\s*(?:ma|maa|me|mein)?\s*(?:nathi|nahi|nahin)\b|बेहोश|होश\s*में\s*(?:भी\s*)?नहीं|(?:उठ|जाग|बोल)\s*(?:भी\s*)?नहीं|બેભાન|ભાન(?:માં)?\s*નથી|ઉઠતા\s*નથી/i;

const CONSCIOUS_CLAUSE_RE =
  /(?<!\b(?:not|no|never|isn't|isnt|aren't|arent|wasn't|weren't)\s+(?:at\s+all\s+|fully\s+)?)\b(?:conscious|awake)\b(?!\s*(?:nahi|nahin|nathi))|\bhosh\s*me(?:in)?\b(?!\s*(?:bhi\s*)?(?:nahi|nahin))|होश\s*में(?!\s*(?:भी\s*)?नहीं)|ભાનમાં(?!\s*નથી)|\b(?:is|am|are)\s+(?:fine|okay|ok|alright|talking|alert)\b|\b(?:main|mai|hum|ek|doosra|sab|sabhi)\s+(?:theek|thik)\s*(?:hoon|hu|hai|hain)\b/i;

const NOT_BREATHING_CLAUSE_RE =
  /\b(?:not|no|isn'?t|aren'?t)\s+breathing\b|\bbreathing\s*(?:नहीं|nahi|nahin|nathi|band)(?=$|[\s,.।])|\b(?:can'?t|cannot|struggling\s+to)\s+breathe\b|\bbreathless\b|\b(?:saans|saas|sans)\s*(?:bhi\s*)?(?:nahi|nahin|nai|nathi|band|ruk)\b|\b(?:saans|saas)\s*(?:lene\s*)?(?:me|mein)\s*(?:taklif|dikkat)\b|सांस\s*(?:भी\s*)?(?:नहीं|बंद|रुक)|सांस\s*लेने\s*में\s*(?:तकलीफ|दिक्कत)|શ્વાસ\s*(?:નથી|બંધ|લેવામાં\s*તકલીફ)/i;

const BREATHING_OK_CLAUSE_RE =
  /(?<!\b(?:not|no|isn't|isnt|aren't|arent|नहीं|nahi|nahin)\s+)(?:\b(?:is|am|are)\s+breathing\b|\bbreathing\s+(?:fine|ok|normally|hai|hain|है|हैं|कर\s*रहा|कर\s*रहे)(?=$|[\s,.।]))|\b(?:saans|saas|sans)\s*(?:chal|le)\s*(?:rahi|raha|rahe)\b(?!\s*(?:nahi|nahin))|सांस\s*(?:चल|ले)\s*(?:रही|रहा|रहे)(?!\s*नहीं)|શ્વાસ\s*(?:ચાલે|લે)\s*છે/i;

// Includes catastrophic extremity trauma / amputation ("एक का पैर कट चुका है", "leg cut off", "severed")
const HEAVY_BLEED_CLAUSE_RE =
  /(?:पैर|हाथ|गला|सिर|सर|उंगली)\s*(?:कट|फट|कुचल)|\b(?:pair|paer|haath|hath|sir|sar|leg|arm|hand|foot)\s*(?:kat|phat|kuchal|cut\s*off|severed|amputat\w*|crushed)\b|\bamputat\w*\b|\b(?:heavy\s+bleeding|bleeding\s+(?:a\s+lot|heavily|badly|profusely|non-?stop))\b|\b(?:a\s+lot\s+of|lots\s+of|bahut|bohot|zyada|jyada)\s*(?:blood|bleeding|khoon|khun)\b|\bkhoon\s*ruk\s*(?:nahi|nahin)\b|(?:बहुत|ज्यादा|काफी)\s*(?:खून|ब्लीडिंग|bleeding)|(?:ખૂબ|બહુ)\s*(?:લોહી|લોઈ)/i;

const NO_BLEED_CLAUSE_RE =
  /\bno\s+(?:blood|bleeding|khoon|khun)\b|\b(?:not|isn'?t|aren'?t)\s+bleeding\b|\b(?:bleeding|khoon|blood)\s*(?:toh\s*|bilkul\s*)?(?:nahi|nahin|nathi)\b|(?:खून|ब्लीडिंग|bleeding)\s*नहीं|(?:લોહી|લોઈ)\s*નથી/i;

const MOD_BLEED_CLAUSE_RE =
  /\b(?:bleeding|khoon|khun)\b(?!\s*(?:nahi|nahin|nathi|नहीं|group|test|pressure|sugar|bank|donat|ka\s*rishta))|खून(?!\s*(?:नहीं|का\s*रिश्ता))|ब्लीडिंग(?!\s*नहीं)|લોહી(?!\s*નથી)/i;

const WE_ACCIDENT_RE =
  /\b(?:we\s+(?:got\s+into|had|were\s+in|met\s+with)\s+(?:an?\s+)?(?:accident|crash)|we\s+(?:crashed|fell)|our\s+(?:car|bike|auto|bus|vehicle|accident)|hum(?:ara|logon?\s*ka)\s+accident|हमारा\s+एक्सीडेंट|हम\s*लोगों\s*का\s*एक्सीडेंट|અમારો\s*અકસ્માત)\b/i;

// Denominator prefix ("चारों में से दो लोग..." -> denominator = 4, stripped clause = "दो लोग...")
const DENOM_PREFIX_RE = new RegExp(
  `^(?:.*?(?:out\\s+of\\s+(?:the\\s+)?(${NUM_TOKEN})(?:\\s+(?:people|persons?|log|लोग))?|(${NUM_TOKEN})(?:\\s*(?:लोग|लोगों|log|logon))?\\s*(?:में\\s*से|me(?:in)?\\s*se|માંથી)))\\s*`,
  'i',
);

// Collective "all patients" ("चारों होश में हैं", "all 4 are awake", "सब सांस ले रहे हैं") when NOT followed by "में से" / "out of"
const ALL_PATIENTS_RE =
  /(?:\b(?:all(?:\s+of\s+them|\s+four|\s+three|\s+five|\s+\d+)?|everyone|everybody|both\s+of\s+them|sab|sabhi|saare|chaaron|charon|teenon|teeno|dono)\b|चारों|तीनों|दोनों|सब(?:\s*लोग)?|सभी|सारे|બધા|બંને)(?!\s*(?:में\s*से|me(?:in)?\s*se|માંથી|out\s+of))/i;

const NONE_PATIENTS_RE =
  /\b(?:nobody|no\s+one|none(?:\s+of\s+them)?|kisi\s*ko(?:\s*bhi)?)\b|किसी\s*को(?:\s*भी)?|કોઈને(?:\s*પણ)?/i;

const REMAINING_GROUP_RE = /(?:^|[\s,.।])(?:बाकी|બાકી(?:ના)?|baki|baaki|remaining|the\s+other|other)(?=$|[\s,.।])/i;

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

interface CountedSubgroup {
  count: number; // -1 means "all patients"
  isRemaining: boolean;
  vitals: PersonVitals;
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
    .split(/(?:[,.!?;।\u0964]+|\s+(?:and|but|while|whereas|aur|par|lekin|magar|और|पर|लेकिन|मगर|અને|પણ)\s+)/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Extracts a subgroup headcount anywhere in a vital clause, e.g.:
 * - "दो लोग तो हाँ थोड़े होश में है" -> 2
 * - "बाकी जो दो लोग हैं वो breathing है" -> 2
 * - "two persons are not awake" -> 2
 * - "1 is awake" -> 1
 */
function parseSubgroupCount(clause: string): number | null {
  if (/\b\d+\s*(?:saal|years?|yrs?|min|minutes?)\b/i.test(clause)) return null;
  // Pattern A: number followed by person noun ("दो लोग ...", "two people ...", "3 injured ...")
  const withNoun = clause.match(
    new RegExp(
      `(?:^|[\\s,.।])(${NUM_TOKEN})\\s+(?:people|persons?|victims?|men|women|kids?|children|injured|patients?|of\\s+them|of\\s+us|log|logon|aadmi|aurat|jan|लोग|लोगों|आदमी|औरत|जण|જણ|લોકો)(?=$|[\\s,.।])`,
      'i',
    ),
  );
  if (withNoun) {
    return WORD_NUM[withNoun[1].toLowerCase()] ?? null;
  }
  // Pattern B: bare number acting as subject before verb/postposition ("two are awake", "1 is bleeding", "दो होश में हैं", "बाकी दो ...")
  const bare = clause.match(
    new RegExp(
      `(?:^|(?:^|[\\s,.।])(?:बाकी|baki|baaki|remaining|other)\\s+(?:जो\\s*|jo\\s*)?)(${NUM_TOKEN})\\s+(?:are|is|were|have|has|तो|हैं|है|को|का|की|होश|बेहोश|सांस|खून|not|unconscious|awake|conscious|bleeding|breathing|behosh|hosh|saans|khoon)(?=$|[\\s,.।])`,
      'i',
    ),
  );
  if (bare) {
    return WORD_NUM[bare[1].toLowerCase()] ?? null;
  }
  return null;
}

/**
 * Inspects a single normalized caller line and returns an inferred multi-person count (>= 2) when multiple
 * distinct victims or counted victim sub-groups are clearly described in that line.
 */
export function inferMultiPersonCountFromLine(text: string): { count: number; certainty: 'heard' | 'guess' } | null {
  const summary = analyzeClausesForVictims([text]);
  if (summary.denomTotal >= 2) {
    return { count: summary.denomTotal, certainty: 'heard' };
  }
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

function applyVitalsToObj(target: PersonVitals, flags: {
  hasUnconscious: boolean;
  hasConscious: boolean;
  hasNotBreathing: boolean;
  hasBreathingOk: boolean;
  hasHeavyBleed: boolean;
  hasModBleed: boolean;
  hasNoBleed: boolean;
}) {
  if (flags.hasUnconscious) target.conscious = 'no';
  else if (flags.hasConscious && target.conscious !== 'no') target.conscious = 'yes';
  if (flags.hasNotBreathing) target.breathing = 'no';
  else if (flags.hasBreathingOk && target.breathing !== 'no') target.breathing = 'yes';
  if (flags.hasHeavyBleed) target.bleeding = 'heavy';
  else if (flags.hasModBleed && target.bleeding !== 'heavy') target.bleeding = 'yes';
  else if (flags.hasNoBleed && !target.bleeding) target.bleeding = 'no';
}

function analyzeClausesForVictims(texts: string[]) {
  const people = new Map<string, PersonVitals>();
  const subgroups: CountedSubgroup[] = [];
  let lastSubgroup: CountedSubgroup | null = null;
  let lastNamedKey: string | null = null;
  let lastNamedGender: 'male' | 'female' | 'any' = 'any';
  let otherSeq = 0;
  let weAccident = false;
  let callerUnhurt = false;
  let denomTotal = 0;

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
    for (const rawCl of clauses) {
      if (SELF_FINE_RE.test(rawCl)) {
        callerUnhurt = true;
        people.delete('self');
        lastSubgroup = null;
        continue;
      }

      // Strip denominator prefix ("चारों में से दो लोग..." -> denomTotal = 4, cl = "दो लोग...")
      let cl = rawCl;
      const dm = cl.match(DENOM_PREFIX_RE);
      if (dm) {
        const dWord = (dm[1] || dm[2] || '').toLowerCase();
        const dVal = WORD_NUM[dWord] ?? 0;
        if (dVal >= 2) denomTotal = Math.max(denomTotal, dVal);
        cl = cl.slice(dm[0].length).trim() || rawCl;
      }

      const isRemaining = REMAINING_GROUP_RE.test(cl);
      const isAllGroup = !isRemaining && !dm && (ALL_PATIENTS_RE.test(cl) || NONE_PATIENTS_RE.test(cl));

      const ordFirst = !isRemaining && ORD_FIRST_RE.test(cl);
      const ordSecond = !ordFirst && !isRemaining && ORD_SECOND_RE.test(cl);
      const ordThird = !ordFirst && !ordSecond && !isRemaining && ORD_THIRD_RE.test(cl);

      const hasUnconscious = UNCONSCIOUS_CLAUSE_RE.test(cl);
      const hasConscious = !hasUnconscious && CONSCIOUS_CLAUSE_RE.test(cl);
      const hasNotBreathing = NOT_BREATHING_CLAUSE_RE.test(cl);
      const hasBreathingOk = !hasNotBreathing && BREATHING_OK_CLAUSE_RE.test(cl);
      const hasHeavyBleed = HEAVY_BLEED_CLAUSE_RE.test(cl);
      const hasNoBleed = !hasHeavyBleed && NO_BLEED_CLAUSE_RE.test(cl);
      const hasModBleed = !hasHeavyBleed && !hasNoBleed && MOD_BLEED_CLAUSE_RE.test(cl);

      const flags = {
        hasUnconscious,
        hasConscious,
        hasNotBreathing,
        hasBreathingOk,
        hasHeavyBleed,
        hasModBleed,
        hasNoBleed,
      };
      const hasAnyVital =
        hasUnconscious || hasConscious || hasNotBreathing || hasBreathingOk || hasHeavyBleed || hasNoBleed || hasModBleed;

      let matchedNamed = false;
      for (const [, re] of NAMED_SUBJECTS) {
        if (re.test(cl)) {
          matchedNamed = true;
          break;
        }
      }

      // 0. Collective statement across ALL patients ("चारों होश में हैं", "all four are awake", "किसी को खून नहीं")
      if (isAllGroup && hasAnyVital && !matchedNamed) {
        const allNumMatch = cl.match(new RegExp(`(${NUM_TOKEN})`, 'i'));
        if (allNumMatch) {
          const n = WORD_NUM[allNumMatch[1].toLowerCase()] ?? 0;
          if (n >= 2) denomTotal = Math.max(denomTotal, n);
        }
        const grp: CountedSubgroup = { count: -1, isRemaining: false, vitals: {} };
        applyVitalsToObj(grp.vitals, flags);
        subgroups.push(grp);
        lastSubgroup = grp;
        lastNamedKey = null;
        continue;
      }

      // 1. Explicit counted sub-group ("दो लोग तो हाँ थोड़े होश में है", "बाकी जो दो लोग हैं वो breathing है", "two persons not awake")
      const grpCount = parseSubgroupCount(cl);
      if (grpCount !== null && !matchedNamed) {
        if (hasAnyVital) {
          const grp: CountedSubgroup = { count: grpCount, isRemaining, vitals: {} };
          applyVitalsToObj(grp.vitals, flags);
          subgroups.push(grp);
          lastSubgroup = grp;
          lastNamedKey = null;

          if (hasUnconscious) countedUnconscious += grpCount;
          if (hasConscious) countedConscious += grpCount;
          if (hasNotBreathing) countedNotBreathing += grpCount;
          if (hasBreathingOk) countedBreathingOk += grpCount;
          if (hasHeavyBleed) countedHeavyBleed += grpCount;
          if (hasModBleed) countedModBleed += grpCount;
          if (hasNoBleed) countedNoBleed += grpCount;
        } else {
          // Remember group count if vital arrives after a conjunction ("बाकी जो दो लोग हैं ... वो breathing हैं")
          const grp: CountedSubgroup = { count: grpCount, isRemaining, vitals: {} };
          subgroups.push(grp);
          lastSubgroup = grp;
          lastNamedKey = null;
        }
        continue;
      }

      // 2. Named individual or ordinal ("एक का पैर कट चुका है", "my father", "दूसरा")
      let subjectKey: string | null = null;
      for (const [key, re, gender] of NAMED_SUBJECTS) {
        if (re.test(cl)) {
          subjectKey = key;
          lastNamedKey = key;
          lastNamedGender = gender;
          lastSubgroup = null;
          break;
        }
      }

      if (!subjectKey && (ordFirst || ordSecond || ordThird)) {
        subjectKey = ordFirst ? 'ord_1' : ordSecond ? 'ord_2' : 'ord_3';
        lastNamedKey = subjectKey;
        lastNamedGender = 'any';
        lastSubgroup = null;
        if (!hasAnyVital) {
          if (!people.has(subjectKey)) people.set(subjectKey, {});
          continue;
        }
      }

      if (!subjectKey && !isRemaining && OTHER_PERSON_RE.test(cl) && hasAnyVital) {
        subjectKey = `other_${++otherSeq}`;
        lastNamedKey = subjectKey;
        lastSubgroup = null;
      }

      // Continuation on active counted subgroup ("...दो लोग होश में हैं" + "but थोड़ा bleeding है")
      if (!subjectKey && hasAnyVital && lastSubgroup && !SELF_SUBJECT_RE.test(cl)) {
        applyVitalsToObj(lastSubgroup.vitals, flags);
        if (lastSubgroup.count > 0) {
          if (hasUnconscious) countedUnconscious += lastSubgroup.count;
          if (hasConscious) countedConscious += lastSubgroup.count;
          if (hasNotBreathing) countedNotBreathing += lastSubgroup.count;
          if (hasBreathingOk) countedBreathingOk += lastSubgroup.count;
          if (hasHeavyBleed) countedHeavyBleed += lastSubgroup.count;
          if (hasModBleed) countedModBleed += lastSubgroup.count;
          if (hasNoBleed) countedNoBleed += lastSubgroup.count;
        }
        continue;
      }

      if (!subjectKey && hasAnyVital && lastNamedKey && HI_PRONOUN_RE.test(cl)) {
        subjectKey = lastNamedKey;
      }

      if (!subjectKey && SELF_SUBJECT_RE.test(cl)) {
        const selfInjured = /\b(?:i\s+(?:got\s+hurt|am\s+injured|am\s+bleeding|fell)|mujhe\s+(?:bhi\s+)?chot|मुझे\s+(?:भी\s+)?चोट)\b/i.test(cl);
        if (hasAnyVital || selfInjured) {
          subjectKey = 'self';
          lastSubgroup = null;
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
        applyVitalsToObj(cur, flags);
        people.set(subjectKey, cur);
      }
    }
  }

  if (weAccident && !callerUnhurt && people.size === 1 && subgroups.length === 0 && !people.has('self')) {
    people.set('self', { conscious: 'yes' });
  }

  const countedTotal = Math.max(
    denomTotal,
    countedUnconscious + countedConscious,
    countedNotBreathing + countedBreathingOk,
    countedHeavyBleed + countedModBleed + countedNoBleed,
  );

  return {
    people,
    subgroups: subgroups.filter((g) => Object.keys(g.vitals).length > 0),
    callerUnhurt,
    denomTotal,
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

function buildPatientRows(
  people: Map<string, PersonVitals>,
  subgroups: CountedSubgroup[],
  total: number,
  fields: CaseFields,
): PatientRow[] {
  type Slot = PersonVitals & { key: string; who: string | null; primaryGroup?: number };
  const slotCount = Math.max(total, people.size);
  const slots: Slot[] = Array.from({ length: slotCount }, (_, i) => ({
    key: `p_${i}`,
    who: null,
  }));

  // 1. Place non-remaining counted subgroups first ("दो लोग होश में हैं + थोड़ा bleeding है")
  let cursor = 0;
  subgroups.forEach((grp, gIdx) => {
    if (grp.count === -1) {
      // Collective "all patients" statement
      for (const s of slots) {
        if (grp.vitals.conscious && !s.conscious) s.conscious = grp.vitals.conscious;
        if (grp.vitals.breathing && !s.breathing) s.breathing = grp.vitals.breathing;
        if (grp.vitals.bleeding && !s.bleeding) s.bleeding = grp.vitals.bleeding;
      }
      return;
    }
    if (grp.isRemaining) return;
    let placed = 0;
    for (let i = cursor; i < slots.length && placed < grp.count; i++) {
      const s = slots[i];
      Object.assign(s, grp.vitals);
      s.primaryGroup = gIdx;
      placed++;
      cursor = i + 1;
    }
  });

  // 2. Place "remaining / other" counted subgroups onto slots not in the first conscious subgroup ("बाकी जो दो लोग हैं वो breathing है")
  subgroups.forEach((grp, gIdx) => {
    if (!grp.isRemaining || grp.count <= 0) return;
    let placed = 0;
    const candidates = [
      ...slots.filter((s) => s.primaryGroup === undefined),
      ...slots.filter((s) => s.primaryGroup !== undefined && s.conscious === undefined),
      ...slots.filter((s) => s.primaryGroup !== undefined && s.conscious !== undefined),
    ];
    for (const s of candidates) {
      if (placed >= grp.count) break;
      const canApply =
        (!grp.vitals.conscious || !s.conscious) &&
        (!grp.vitals.breathing || !s.breathing) &&
        (!grp.vitals.bleeding || !s.bleeding);
      if (!canApply) continue;
      if (grp.vitals.conscious) s.conscious = grp.vitals.conscious;
      if (grp.vitals.breathing) s.breathing = grp.vitals.breathing;
      if (grp.vitals.bleeding) s.bleeding = grp.vitals.bleeding;
      if (s.primaryGroup === undefined) s.primaryGroup = gIdx;
      placed++;
    }
  });

  // 3. Place named/ordinal individuals ("एक का पैर कट चुका है", "my father", "दूसरा") onto compatible or empty slots
  for (const [key, v] of people) {
    const who = WHO_LABEL[key] ?? null;
    // Prefer an empty slot first; otherwise a slot that does not conflict with any vital in `v`
    let target = slots.find((s) => !s.who && s.conscious === undefined && s.breathing === undefined && s.bleeding === undefined);
    if (!target) {
      target = slots.find(
        (s) =>
          !s.who &&
          (!v.conscious || !s.conscious || s.conscious === v.conscious) &&
          (!v.breathing || !s.breathing || s.breathing === v.breathing) &&
          (!v.bleeding || !s.bleeding || s.bleeding === v.bleeding),
      );
    }
    if (!target && slots.length < Math.max(total, people.size)) {
      target = { key, who };
      slots.push(target);
    }
    if (target) {
      target.key = key;
      if (who) target.who = who;
      if (v.conscious) target.conscious = v.conscious;
      if (v.breathing) target.breathing = v.breathing;
      if (v.bleeding) target.bleeding = v.bleeding;
    }
  }

  // 4. Ensure card-level confirmed/heard critical vitals appear on at least one patient row
  const cardVal = (k: 'conscious' | 'breathing' | 'bleeding') =>
    fields[k].status !== 'conflict' && fields[k].status !== 'unknown' ? fields[k].value : null;
  const ensureOne = <K extends keyof PersonVitals>(field: K, val: NonNullable<PersonVitals[K]>) => {
    if (slots.some((s) => s[field] === val)) return;
    const free = slots.find((s) => s[field] === undefined);
    if (free) (free as PersonVitals)[field] = val;
  };
  const c = cardVal('conscious');
  if (c === 'no' || c === 'yes') ensureOne('conscious', c);
  const b = cardVal('breathing');
  if (b === 'no' || b === 'difficult') ensureOne('breathing', 'no');
  else if (b === 'yes') ensureOne('breathing', 'yes');
  const bl = cardVal('bleeding');
  if (bl === 'heavy' || bl === 'yes' || bl === 'no') ensureOne('bleeding', bl);

  return slots
    .map((r) => ({ ...r, severity: severityOf(r) }))
    .sort((a, b2) => SEV_ORDER[a.severity] - SEV_ORDER[b2.severity])
    .map((r, i) => ({
      id: `${r.key}_${i}`,
      label: `Patient ${i + 1}`,
      who: r.who,
      conscious: r.conscious,
      breathing: r.breathing,
      bleeding: r.bleeding,
      severity: r.severity,
    }));
}

/**
 * Derives per-person START/MPDS triage rows across all clear caller utterances + Dispatch Card fields,
 * and builds the simultaneous Ambulance Crew & Receiving Hospital ER Pre-Alert summary.
 */
export function deriveMultiVictim(lines: TranscriptLine[], fields: CaseFields): MultiVictimSummary {
  const clearCallerTexts = lines
    .filter((l) => l.speaker === 'caller' && !l.interim && l.confidence >= UNCLEAR_CONFIDENCE && !/\[unclear\]/i.test(l.text))
    .map((l) => l.text);

  const parsed = analyzeClausesForVictims(clearCallerTexts);

  const fieldPatients =
    fields.patients.value && fields.patients.status !== 'unknown' && fields.patients.status !== 'conflict'
      ? Math.max(1, Number(fields.patients.value) || 1)
      : 0;

  const impliedMin = Math.max(
    1,
    fieldPatients,
    parsed.denomTotal,
    parsed.countedTotal,
    parsed.subjectCount,
  );
  const total =
    fields.patients.confirmedByDispatcher && fieldPatients >= 1
      ? Math.max(fieldPatients, parsed.denomTotal)
      : impliedMin;

  const isMulti = total >= 2;
  const patients = isMulti ? buildPatientRows(parsed.people, parsed.subgroups, total, fields) : [];

  // Derive aggregate counts directly from the resolved per-patient rows when multi-patient, else from single patient
  let unconscious = 0;
  let conscious = 0;
  let notBreathing = 0;
  let breathingOk = 0;
  let heavyBleed = 0;
  let modBleed = 0;
  let noBleed = 0;

  if (isMulti) {
    for (const p of patients) {
      if (p.conscious === 'no') unconscious++;
      else if (p.conscious === 'yes') conscious++;
      if (p.breathing === 'no') notBreathing++;
      else if (p.breathing === 'yes') breathingOk++;
      if (p.bleeding === 'heavy') heavyBleed++;
      else if (p.bleeding === 'yes') modBleed++;
      else if (p.bleeding === 'no') noBleed++;
    }
  } else {
    if (fields.conscious.status !== 'conflict' && fields.conscious.status !== 'unknown') {
      if (fields.conscious.value === 'no') unconscious = 1;
      else if (fields.conscious.value === 'yes') conscious = 1;
    }
    if (fields.breathing.status !== 'conflict' && fields.breathing.status !== 'unknown') {
      if (fields.breathing.value === 'no' || fields.breathing.value === 'difficult') notBreathing = 1;
      else if (fields.breathing.value === 'yes') breathingOk = 1;
    }
    if (fields.bleeding.status !== 'conflict' && fields.bleeding.status !== 'unknown') {
      if (fields.bleeding.value === 'heavy') heavyBleed = 1;
      else if (fields.bleeding.value === 'yes') modBleed = 1;
      else if (fields.bleeding.value === 'no') noBleed = 1;
    }
  }

  const unassessedConscious = Math.max(0, total - (unconscious + conscious));
  const criticalCount = isMulti
    ? patients.filter((p) => p.severity === 'critical').length
    : Math.min(1, Math.max(unconscious, notBreathing, heavyBleed));
  const seriousCount = isMulti
    ? patients.filter((p) => p.severity === 'serious').length
    : modBleed > 0 && criticalCount === 0
      ? 1
      : 0;
  const stableCount = isMulti
    ? patients.filter((p) => p.severity === 'stable').length
    : Math.max(0, 1 - criticalCount - seriousCount);
  const unassessedCount = isMulti
    ? patients.filter((p) => p.severity === 'unknown').length
    : Math.max(0, 1 - criticalCount - seriousCount - stableCount);

  const backupUnitAdvised = criticalCount >= 2 || total >= 3;

  let tagLine: string | null = null;
  if (isMulti) {
    const parts: string[] = [];
    if (criticalCount > 0) parts.push(`${criticalCount} critical`);
    if (unconscious > 0 || conscious > 0) {
      const cParts: string[] = [];
      if (unconscious > 0) cParts.push(`${unconscious} unconscious`);
      if (conscious > 0) cParts.push(`${conscious} conscious`);
      if (unassessedConscious > 0) cParts.push(`${unassessedConscious} unassessed`);
      parts.push(cParts.join(', '));
    }
    if (heavyBleed > 0) parts.push(`${heavyBleed} heavy bleeding`);
    else if (modBleed > 0) parts.push(`${modBleed} bleeding`);
    if (notBreathing > 0) parts.push(`${notBreathing} not breathing`);
    tagLine = parts.length ? parts.join(' · ') : `${total} patients reported`;
  }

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
  if (heavyBleed > 0) teamPrep.push('Trauma surgery & O-neg blood prep');
  else if (fields.incident.value === 'cardiac') teamPrep.push('Cath/ECG standby');
  else if (fields.incident.value === 'labour') teamPrep.push('Obstetric/neonatal standby');
  else if (unconscious > 0) teamPrep.push('Neuro/trauma team');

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
    seriousCount,
    stableCount,
    unassessedCount,
    backupUnitAdvised,
    tagLine,
    hospitalPrepLine,
    resuscitationBeds,
    traumaOrObsBays,
  };
}
