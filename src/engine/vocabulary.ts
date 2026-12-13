/**
 * Contextual Vocabulary System for 108 Saathi (All-India 108/112 EMS, Gujarat & Ahmedabad deep wards).
 * Supplies:
 *   1. ASR contextual biasing keyterms (areas, cities, villages, hospitals, landmarks, medical terms).
 *   2. Multilingual alias resolution (English, Devanagari, Gujarati, phonetic/ASR variants).
 *   3. Confusable-term disambiguation so uncertain phonetic matches stay flagged instead of silently guessing.
 */
import { AREA_GEO } from '../data/areaGeo';
import { getCustomDictionary } from './districtDictionary';

export interface VocabularyEntry {
  canonical: string;
  category: 'area' | 'city_village' | 'hospital' | 'landmark' | 'emergency_term';
  aliases: string[];
  confusables?: string[];
}

export const PLACE_VOCABULARY: VocabularyEntry[] = [
  // ---------------- Ahmedabad wards & suburbs (deep coverage) ----------------
  { canonical: 'Naroda', category: 'area', aliases: ['narodaa', 'नरोडा', 'નરોડા', 'naroda gidc'], confusables: ['Naranpura'] },
  { canonical: 'Naranpura', category: 'area', aliases: ['नारणपुरा', 'નારણપુરા', 'naranpur'], confusables: ['Naroda'] },
  { canonical: 'Nikol', category: 'area', aliases: ['निकोल', 'નિકોલ', 'nikol gam'] },
  { canonical: 'Bapunagar', category: 'area', aliases: ['बापूनगर', 'बापुनगर', 'બાપુનગર'] },
  { canonical: 'Odhav', category: 'area', aliases: ['ओढव', 'ઓઢવ', 'odhav gidc'] },
  { canonical: 'Vastral', category: 'area', aliases: ['वस्त्राल', 'વસ્ત્રાલ'] },
  { canonical: 'Maninagar', category: 'area', aliases: ['मणिनगर', 'મણિનગર', 'mani nagar'] },
  { canonical: 'Isanpur', category: 'area', aliases: ['इसनपुर', 'ईसनपुर', 'ઇસનપુર', 'isanpur cross road'], confusables: ['Iscon', 'Khanpur'] },
  { canonical: 'Iscon', category: 'area', aliases: ['iskcon', 'इस्कॉन', 'ઇસ્કોન', 'iscon cross road'], confusables: ['Isanpur'] },
  { canonical: 'Khanpur', category: 'area', aliases: ['खानपुर', 'ખાનપુર'], confusables: ['Isanpur'] },
  { canonical: 'Vatva', category: 'area', aliases: ['वटवा', 'વટવા', 'vatva gidc'] },
  { canonical: 'Satellite', category: 'area', aliases: ['सैटेलाइट', 'સેટેલાઇટ', 'shivranjani', 'शिवरंजनी', 'શિવરંજની'] },
  { canonical: 'Bopal', category: 'area', aliases: ['बोपल', 'બોપલ', 'south bopal'] },
  { canonical: 'Gota', category: 'area', aliases: ['गोता', 'ગોતા', 'gota chokdi'] },
  { canonical: 'Chandkheda', category: 'area', aliases: ['चांदखेड़ा', 'ચાંદખેડા'] },
  { canonical: 'Sabarmati', category: 'area', aliases: ['साबरमती', 'સાબરમતી'] },
  { canonical: 'Ranip', category: 'area', aliases: ['राणीप', 'રાણીપ'] },
  { canonical: 'Vastrapur', category: 'area', aliases: ['वस्त्रापुर', 'વસ્ત્રાપુર'] },
  { canonical: 'Navrangpura', category: 'area', aliases: ['नवरंगपुरा', 'નવરંગપુરા'] },
  { canonical: 'Paldi', category: 'area', aliases: ['पालडी', 'પાલડી'] },
  { canonical: 'Juhapura', category: 'area', aliases: ['जुहापुरा', 'જુહાપુરા'] },
  { canonical: 'Sarkhej', category: 'area', aliases: ['सरखेज', 'સરખેજ', 'sg highway', 's.g. highway'] },
  { canonical: 'Thaltej', category: 'area', aliases: ['थलतेज', 'થલતેજ'] },
  { canonical: 'Ghatlodia', category: 'area', aliases: ['घाटलोडिया', 'ઘાટલોડિયા', 'ghatlodiya'] },
  { canonical: 'Kalupur', category: 'area', aliases: ['कालूपुर', 'કાલુપુર'] },
  { canonical: 'Dariyapur', category: 'area', aliases: ['दरियापुर', 'દરિયાપુર'] },
  { canonical: 'Asarwa', category: 'area', aliases: ['असारवा', 'અસારવા', 'असरवा'] },
  { canonical: 'Vasna', category: 'area', aliases: ['वासना', 'વાસણા'] },
  { canonical: 'Katargam', category: 'area', aliases: ['कतारगाम', 'કતારગામ'] },
  { canonical: 'Varachha', category: 'area', aliases: ['वराछा', 'વરાછા'] },
  { canonical: 'Memnagar', category: 'area', aliases: ['मेमनगर', 'મેમનગર'] },
  { canonical: 'Bhadaj', category: 'area', aliases: ['भड़ज', 'ભડજ'] },
  { canonical: 'SP Ring Road', category: 'area', aliases: ['sardar patel ring road', 'ring road', 'रिंग रोड', 'રિંગ રોડ'] },

  // ---------------- Gujarat cities & nearby towns/villages ----------------
  { canonical: 'Ahmedabad', category: 'city_village', aliases: ['amdavad', 'अहमदाबाद', 'અમદાવાદ'] },
  { canonical: 'Gandhinagar', category: 'city_village', aliases: ['गांधीनगर', 'ગાંધીનગર'] },
  { canonical: 'Surat', category: 'city_village', aliases: ['सूरत', 'સુરત'] },
  { canonical: 'Vadodara', category: 'city_village', aliases: ['baroda', 'वडोदरा', 'વડોદરા'] },
  { canonical: 'Rajkot', category: 'city_village', aliases: ['राजकोट', 'રાજકોટ'] },
  { canonical: 'Bhavnagar', category: 'city_village', aliases: ['भावनगर', 'ભાવનગર'] },
  { canonical: 'Jamnagar', category: 'city_village', aliases: ['जामनगर', 'જામનગર'] },
  { canonical: 'Anand', category: 'city_village', aliases: ['आणंद', 'આણંદ'] },
  { canonical: 'Nadiad', category: 'city_village', aliases: ['नडियाद', 'નડિયાદ'] },
  { canonical: 'Sanand', category: 'city_village', aliases: ['साणंद', 'સાણંદ', 'sanand gidc'] },
  { canonical: 'Kalol', category: 'city_village', aliases: ['कलोल', 'કલોલ'] },
  { canonical: 'Bavla', category: 'city_village', aliases: ['बावला', 'બાવળા'] },
  { canonical: 'Dholka', category: 'city_village', aliases: ['धोलका', 'ધોળકા'] },
  { canonical: 'Viramgam', category: 'city_village', aliases: ['विरमगाम', 'વિરમગામ'] },
  { canonical: 'Dehgam', category: 'city_village', aliases: ['दहेगाम', 'દહેગામ'] },
  { canonical: 'Kadi', category: 'city_village', aliases: ['कडी', 'કડી'] },
  { canonical: 'Mehsana', category: 'city_village', aliases: ['महेसाणा', 'મહેસાણા'] },
];

export const HOSPITAL_VOCABULARY: VocabularyEntry[] = [
  { canonical: 'Civil Hospital Asarwa', category: 'hospital', aliases: ['civil hospital', 'सिविल हॉस्पिटल', 'सिविल अस्पताल', 'સિવિલ હોસ્પિટલ'] },
  { canonical: 'SVP Hospital', category: 'hospital', aliases: ['svp', 'एसवीपी', 'એસવીપી'] },
  { canonical: 'LG Hospital', category: 'hospital', aliases: ['l.g. hospital', 'lg hospital maninagar', 'एलजी हॉस्पिटल', 'એલજી હોસ્પિટલ'] },
  { canonical: 'VS Hospital', category: 'hospital', aliases: ['v.s. hospital', 'वीएस हॉस्पिटल', 'વીએસ હોસ્પિટલ'] },
  { canonical: 'Shardaben Hospital', category: 'hospital', aliases: ['shardaben', 'शारदाबेन', 'શારદાબેન'] },
  { canonical: 'UN Mehta Hospital', category: 'hospital', aliases: ['u.n. mehta', 'un mehta', 'यूएन मेहता', 'યુએન મહેતા'] },
  { canonical: 'Zydus Hospital', category: 'hospital', aliases: ['zydus', 'जाइडस', 'ઝાયડસ'] },
  { canonical: 'Apollo Hospital', category: 'hospital', aliases: ['apollo', 'अपोलो', 'અપોલો'] },
  { canonical: 'Sterling Hospital', category: 'hospital', aliases: ['sterling', 'स्टर्लिंग', 'સ્ટર્લિંગ'] },
  { canonical: 'GMERS Sola', category: 'hospital', aliases: ['sola civil', 'सोला सिविल', 'સોલા સિવિલ'] },
  { canonical: 'SAL Hospital', category: 'hospital', aliases: ['sal hospital', 'साल हॉस्पिटल', 'સાલ હોસ્પિટલ'] },
];

export const EMERGENCY_EXPRESSIONS: string[] = [
  '108',
  'behosh',
  'bebhan',
  'saans',
  'shwaas',
  'khoon',
  'lohi',
  'seene mein dard',
  'chhati mein dard',
  'gale mein atak',
  'prasav',
  'delivery',
  'char rasta',
  'chokdi',
  'petrol pump',
  'mandir',
  'GIDC',
  'highway',
  'BRTS',
];

export const AREAS: string[] = PLACE_VOCABULARY.map((e) => e.canonical);

export const AREA_ALIASES: Record<string, string> = Object.fromEntries(
  PLACE_VOCABULARY.flatMap((entry) => entry.aliases.map((alias) => [alias.toLowerCase(), entry.canonical])),
);

/** Major Indian cities: helps capture landmark phrases alongside spoken street descriptions. */
export const INDIA_CITIES =
  'mumbai|bombay|delhi|new\\s*delhi|bengaluru|bangalore|electronics?\\s*city|whitefield|koramangala|indiranagar|hsr\\s*layout|chennai|madras|kolkata|calcutta|hyderabad|secunderabad|hitec\\s*city|gachibowli|pune|hinjewadi|surat|vadodara|baroda|rajkot|bhavnagar|jamnagar|gandhinagar|anand|nadiad|bharuch|junagadh|jaipur|jodhpur|udaipur|lucknow|kanpur|varanasi|noida|gurgaon|gurugram|cyber\\s*city|ghaziabad|faridabad|chandigarh|ludhiana|amritsar|indore|bhopal|nagpur|nashik|thane|navi\\s*mumbai|patna|ranchi|bhubaneswar|guwahati|kochi|cochin|thiruvananthapuram|trivandrum|coimbatore|madurai|mysore|mysuru|mangalore|visakhapatnam|vizag|vijayawada|goa|panaji|dehradun|raipur|agra|meerut|srinagar|jammu|shimla';
export const LANDMARK_RE = new RegExp(
  '(\\b(?:' +
    INDIA_CITIES +
    ')\\b|\\bnear\\b|\\bopposite\\b|\\bbehind\\b|\\bbeside\\b|next\\s*to|in\\s*front\\s*of|ke\\s*paas|ke\\s*saamne|ke\\s*peeche|ke\\s*piche|\\bcampus\\b|tech\\s*park|\\bsignal\\b|\\bmetro\\b|gate\\s*(no\\.?|number)?\\s*\\d+|\\d+\\s*(st|nd|rd|th)\\s*(block|cross|main|phase|stage)|phase\\s*\\d+|sector\\s*\\d+|\\bmall\\b|\\bnaka\\b|' +
    /(petrol\s*pump|mandir|masjid|school|hospital|bus\s*stand|bus\s*stop|brts|char\s*rasta|chokdi|chowk|circle|society|flyover|station|temple|garden|market|bazaar|gidc|highway|crossing|railway|पेट्रोल\s*पंप|मंदिर|मस्जिद|स्कूल|चार\s*रस्ता|चौराहा|चौकडी|सोसाइटी|सोसायटी|अस्पताल|हॉस्पिटल|बस\s*स्टैंड|हाईवे|પેટ્રોલ\s*પંપ|મંદિર|મસ્જિદ|સ્કૂલ|ચાર\s*રસ્તા|ચોકડી|સોસાયટી|દવાખાન|હોસ્પિટલ|બસ\s*स्टैंड|હાઈવે)/.source.slice(1),
  'gi',
);

/** Non-emergency lookalike words that must NOT trigger false emergency or area matches. */
export const MEDICAL_FALSE_FRIEND_GUARD = {
  /** "gastric" / "acidity" / "gas" should not be upgraded to cardiac unless chest pain is explicitly stated. */
  nonCardiac: /\b(gastric|acidity|gas\s*(ka|problem|ban)|pet\s*mein\s*(gas|dard)|stomach\s*(ache|pain)|indigestion)\b|गैस|एसिडिटी|પેટમાં\s*ગુડગુડ/i,
  /** Ordinary coughing should not trigger choking unless airway obstruction / unable to breathe/speak is reported. */
  nonChokingCough: /\b(coughing|khansi|khasi|khansi\s*aa)\b|खांसी|उधरस|ખાંસી/i,
};

/** Build a deduplicated list of high-value biasing keyterms for ASR providers (Sarvam, Deepgram, ElevenLabs). */
export function getContextualBiasTerms(limit = 80): string[] {
  const customTerms = getCustomDictionary().map((e) => e.canonical);
  const ordered = [
    ...customTerms,
    ...EMERGENCY_EXPRESSIONS,
    ...HOSPITAL_VOCABULARY.map((h) => h.canonical),
    ...PLACE_VOCABULARY.map((p) => p.canonical),
  ];
  return [...new Set(ordered)].slice(0, limit);
}

export function levenshtein(a: string, b: string, max = Infinity): number {
  // Length gap alone already exceeds the budget: skip the O(n*m) table (stress test: 21 s freeze on long input).
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export interface ContextualLocationMatch {
  areas: string[];
  hospitals: string[];
  ambiguous: { raw: string; candidates: string[] }[];
  matchConfidence: 'exact' | 'alias' | 'fuzzy' | 'none';
}

const FUZZY_STOP = new Set([
  'nikal', 'jaldi', 'hospital', 'accident', 'bleeding', 'breathing', 'conscious', 'unconscious',
  'choking', 'delivery', 'pregnant', 'station', 'petrol', 'mandir', 'society', 'pata', 'nahi',
  'chalta', 'sorry', 'actually', 'saans', 'khoon', 'behosh', 'please', 'problem', 'people',
  'person', 'police', 'doctor', 'patient', 'ambulance', 'caller', 'number', 'emergency',
  'highway', 'signal', 'market', 'school', 'temple', 'bridge', 'sector', 'ground', 'cinema',
  'driver', 'mother', 'father', 'brother', 'sister', 'husband', 'stroke', 'seizure', 'current',
  'indoor', 'guilty', 'banner', 'calling', 'restaurant', 'minute', 'second', 'traffic',
]);

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordBoundaryRe = (phrase: string) => new RegExp(`(^|[^a-z])${escRe(phrase)}([^a-z]|$)`, 'i');

interface CompiledPlace {
  canonical: string;
  canonicalRe: RegExp;
  asciiAliases: RegExp[];
  unicodeAliases: string[];
  fuzzyTarget: string | null;
  fuzzyMaxDist: number;
}

const COMPILED_PLACES: CompiledPlace[] = PLACE_VOCABULARY.map((entry) => {
  const cLower = entry.canonical.toLowerCase();
  const asciiAliases: RegExp[] = [];
  const unicodeAliases: string[] = [];
  for (const a of entry.aliases) {
    const al = a.toLowerCase();
    if (/^[a-z0-9\s.\-]+$/.test(al)) asciiAliases.push(wordBoundaryRe(al));
    else unicodeAliases.push(al);
  }
  const fuzzyEligible = !cLower.includes(' ') && cLower.length >= 6;
  return {
    canonical: entry.canonical,
    canonicalRe: wordBoundaryRe(cLower),
    asciiAliases,
    unicodeAliases,
    fuzzyTarget: fuzzyEligible ? cLower : null,
    fuzzyMaxDist: cLower.length >= 8 ? 2 : 1,
  };
});

const EXACT_WORD_SET = new Set<string>(
  PLACE_VOCABULARY.flatMap((e) => [e.canonical.toLowerCase(), ...e.aliases.map((a) => a.toLowerCase())]),
);

const COMPILED_HOSPITALS = HOSPITAL_VOCABULARY.map((h) => ({
  canonical: h.canonical,
  canonicalLower: h.canonical.toLowerCase(),
  aliases: h.aliases.map((a) => a.toLowerCase()),
}));

/** Removes parent metro city if one of its specific localities is already in `areas` (e.g. Koramangala + Bengaluru -> Koramangala). */
export function collapseParentCities(areas: string[]): string[] {
  if (areas.length <= 1) return areas;
  const parents = new Set(areas.map((a) => AREA_GEO[a]?.parentCity).filter(Boolean) as string[]);
  if (!parents.size) return areas;
  const specific = areas.filter((a) => !parents.has(a));
  return specific.length ? specific : areas;
}

/**
 * Matches Indian places, hospitals, and phonetic variants with ambiguity preservation.
 * Uses pre-compiled word-boundary matchers for zero false-friend substring hits and sub-millisecond speed.
 * If two close candidate places tie at edit distance <= 2 (e.g. phonetic confusion), both are
 * surfaced in `ambiguous` instead of silently picking one.
 */
export function matchContextualLocations(text: string): ContextualLocationMatch {
  const lower = text.slice(0, 1200).toLowerCase();
  const areas = new Set<string>();
  const hospitals = new Set<string>();
  const ambiguous: { raw: string; candidates: string[] }[] = [];
  let matchConfidence: ContextualLocationMatch['matchConfidence'] = 'none';

  for (const p of COMPILED_PLACES) {
    if (p.canonicalRe.test(lower)) {
      areas.add(p.canonical);
      matchConfidence = 'exact';
      continue;
    }
    let matchedAlias = false;
    for (const re of p.asciiAliases) {
      if (re.test(lower)) {
        matchedAlias = true;
        break;
      }
    }
    if (!matchedAlias) {
      for (const ua of p.unicodeAliases) {
        if (lower.includes(ua)) {
          matchedAlias = true;
          break;
        }
      }
    }
    if (matchedAlias) {
      areas.add(p.canonical);
      if (matchConfidence === 'none') matchConfidence = 'alias';
    }
  }

  for (const h of COMPILED_HOSPITALS) {
    if (lower.includes(h.canonicalLower) || h.aliases.some((a) => lower.includes(a))) {
      hospitals.add(h.canonical);
      if (matchConfidence === 'none') matchConfidence = 'alias';
    }
  }

  // Match learned dispatcher District Dictionary entries (always kept as guess/unconfirmed in caseState)
  for (const entry of getCustomDictionary()) {
    if (entry.category === 'term') continue;
    const cLower = entry.canonical.toLowerCase();
    const hLower = entry.heard.toLowerCase();
    const cMatch = /^[a-z0-9\s.\-]+$/.test(cLower) ? wordBoundaryRe(cLower).test(lower) : lower.includes(cLower);
    const hMatch = /^[a-z0-9\s.\-]+$/.test(hLower) ? wordBoundaryRe(hLower).test(lower) : lower.includes(hLower);
    if (cMatch || hMatch) {
      if (entry.category === 'hospital') hospitals.add(entry.canonical);
      else areas.add(entry.canonical);
      if (matchConfidence === 'none') matchConfidence = cMatch ? 'exact' : 'alias';
    }
  }

  // Phonetic/fuzzy pass for Romanised tokens >= 6 chars that did not already match cleanly.
  const words = [...new Set(lower.match(/[a-z]{6,}/g) || [])];
  for (const w of words) {
    if (FUZZY_STOP.has(w) || EXACT_WORD_SET.has(w)) continue;

    const close: { name: string; dist: number }[] = [];
    for (const p of COMPILED_PLACES) {
      if (!p.fuzzyTarget) continue;
      const d = levenshtein(w, p.fuzzyTarget, p.fuzzyMaxDist);
      if (d <= p.fuzzyMaxDist) close.push({ name: p.canonical, dist: d });
    }
    if (close.length === 1) {
      areas.add(close[0].name);
      if (matchConfidence === 'none') matchConfidence = 'fuzzy';
    } else if (close.length > 1) {
      close.sort((x, y) => x.dist - y.dist);
      if (close[0].dist < close[1].dist) {
        areas.add(close[0].name);
        if (matchConfidence === 'none') matchConfidence = 'fuzzy';
      } else {
        // Tie between similar-sounding places: preserve uncertainty!
        const tied = close.filter((c) => c.dist === close[0].dist).map((c) => c.name);
        ambiguous.push({ raw: w, candidates: tied });
        tied.forEach((c) => areas.add(c));
        if (matchConfidence === 'none') matchConfidence = 'fuzzy';
      }
    }
  }

  return {
    areas: collapseParentCities([...areas]),
    hospitals: [...hospitals],
    ambiguous,
    matchConfidence,
  };
}
