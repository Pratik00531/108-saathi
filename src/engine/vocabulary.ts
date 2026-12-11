/**
 * Contextual Vocabulary System for 108 Saathi (Gujarat & Ahmedabad 108 EMS).
 * Supplies:
 *   1. ASR contextual biasing keyterms (cities, areas, villages, hospitals, landmarks, medical terms).
 *   2. Multilingual alias resolution (English, Devanagari, Gujarati, phonetic/ASR variants).
 *   3. Confusable-term disambiguation so uncertain phonetic matches stay flagged instead of silently guessing.
 */

export interface VocabularyEntry {
  canonical: string;
  category: 'area' | 'city_village' | 'hospital' | 'landmark' | 'emergency_term';
  aliases: string[];
  confusables?: string[];
}

export const PLACE_VOCABULARY: VocabularyEntry[] = [
  // Ahmedabad wards & suburbs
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

  // Gujarat cities & nearby towns/villages
  { canonical: 'Ahmedabad', category: 'city_village', aliases: ['amdavad', 'अहमदाबाद', 'અમદાવાદ'] },
  { canonical: 'Gandhinagar', category: 'city_village', aliases: ['गांधीनगर', 'ગાંધીનગર'] },
  { canonical: 'Surat', category: 'city_village', aliases: ['सूरत', 'સુરત'] },
  { canonical: 'Vadodara', category: 'city_village', aliases: ['baroda', 'वडोदरा', 'વડોદરા'] },
  { canonical: 'Rajkot', category: 'city_village', aliases: ['राजकोट', 'રાજકોટ'] },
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

export const LANDMARK_RE =
  /(petrol\s*pump|mandir|masjid|school|hospital|bus\s*stand|bus\s*stop|brts|char\s*rasta|chokdi|chowk|circle|society|flyover|station|temple|garden|market|bazaar|gidc|highway|crossing|railway|पेट्रोल\s*पंप|मंदिर|मस्जिद|स्कूल|चार\s*रस्ता|चौराहा|चौकडी|सोसाइटी|सोसायटी|अस्पताल|हॉस्पिटल|बस\s*स्टैंड|हाईवे|પેટ્રોલ\s*પંપ|મંદિર|મસ્જિદ|સ્કૂલ|ચાર\s*રસ્તા|ચોકડી|સોસાયટી|દવાખાન|હોસ્પિટલ|બસ\s*સ્ટેન્ડ|હાઈવે)/gi;

/** Non-emergency lookalike words that must NOT trigger false emergency or area matches. */
export const MEDICAL_FALSE_FRIEND_GUARD = {
  /** "gastric" / "acidity" / "gas" should not be upgraded to cardiac unless chest pain is explicitly stated. */
  nonCardiac: /\b(gastric|acidity|gas\s*(ka|problem|ban)|pet\s*mein\s*(gas|dard)|stomach\s*(ache|pain)|indigestion)\b|गैस|एसिडिटी|પેટમાં\s*ગુડગુડ/i,
  /** Ordinary coughing should not trigger choking unless airway obstruction / unable to breathe/speak is reported. */
  nonChokingCough: /\b(coughing|khansi|khasi|khansi\s*aa)\b|खांसी|उधरस|ખાંસી/i,
};

/** Build a deduplicated list of high-value biasing keyterms for ASR providers (Sarvam, Deepgram, ElevenLabs). */
export function getContextualBiasTerms(limit = 80): string[] {
  const ordered = [
    ...EMERGENCY_EXPRESSIONS,
    ...HOSPITAL_VOCABULARY.map((h) => h.canonical),
    ...PLACE_VOCABULARY.map((p) => p.canonical),
  ];
  return [...new Set(ordered)].slice(0, limit);
}

export function levenshtein(a: string, b: string): number {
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
  'nikal',
  'jaldi',
  'hospital',
  'accident',
  'bleeding',
  'breathing',
  'conscious',
  'unconscious',
  'choking',
  'delivery',
  'pregnant',
  'station',
  'petrol',
  'mandir',
  'society',
  'pata',
  'nahi',
  'chalta',
  'sorry',
  'actually',
  'saans',
  'khoon',
  'behosh',
]);

/**
 * Matches Indian places, hospitals, and phonetic variants with ambiguity preservation.
 * If two close candidate places tie at edit distance <= 2 (e.g. phonetic confusion), both are
 * surfaced in `ambiguous` instead of silently picking one.
 */
export function matchContextualLocations(text: string): ContextualLocationMatch {
  const lower = text.toLowerCase();
  const areas = new Set<string>();
  const hospitals = new Set<string>();
  const ambiguous: { raw: string; candidates: string[] }[] = [];
  let matchConfidence: ContextualLocationMatch['matchConfidence'] = 'none';

  for (const entry of PLACE_VOCABULARY) {
    const canonicalLower = entry.canonical.toLowerCase();
    const escaped = canonicalLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(lower)) {
      areas.add(entry.canonical);
      matchConfidence = 'exact';
      continue;
    }
    for (const alias of entry.aliases) {
      if (lower.includes(alias.toLowerCase())) {
        areas.add(entry.canonical);
        if (matchConfidence === 'none') matchConfidence = 'alias';
      }
    }
  }

  for (const h of HOSPITAL_VOCABULARY) {
    const hLower = h.canonical.toLowerCase();
    if (lower.includes(hLower) || h.aliases.some((a) => lower.includes(a.toLowerCase()))) {
      hospitals.add(h.canonical);
      if (matchConfidence === 'none') matchConfidence = 'alias';
    }
  }

  // Phonetic/fuzzy pass for Romanised tokens >= 6 chars that did not already match cleanly.
  const words = lower.match(/[a-z]{6,}/g) || [];
  for (const w of words) {
    if (FUZZY_STOP.has(w)) continue;
    const alreadyExact = PLACE_VOCABULARY.some(
      (e) => e.canonical.toLowerCase() === w || e.aliases.some((a) => a.toLowerCase() === w),
    );
    if (alreadyExact) continue;

    const close: { name: string; dist: number }[] = [];
    for (const entry of PLACE_VOCABULARY) {
      const a = entry.canonical.toLowerCase();
      if (a.includes(' ')) continue;
      const maxDist = a.length >= 8 ? 2 : 1;
      const d = levenshtein(w, a);
      if (d <= maxDist) close.push({ name: entry.canonical, dist: d });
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
    areas: [...areas],
    hospitals: [...hospitals],
    ambiguous,
    matchConfidence,
  };
}
