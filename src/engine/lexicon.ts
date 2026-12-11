import type { FieldKey } from './types';
export { AREAS, AREA_ALIASES, LANDMARK_RE, MEDICAL_FALSE_FRIEND_GUARD } from './vocabulary';

/**
 * Rule-based multilingual lexicon (romanised Hinglish, Devanagari, Gujarati, English).
 * Rules are checked in order per field; the first match in a line wins.
 * `negValue`: if a negation word follows the match closely, use this value instead.
 */
export interface Rule {
  field: FieldKey;
  re: RegExp;
  value: string;
  certainty: 'heard' | 'guess';
  negValue?: string;
}

const NEG = /^.{0,22}?(nahi|nahin|nai|nathi|not|no\b|नहीं|नही|नथी|नती|નથી|ના(?=\s|$))/i;

/** A "not" only counts if it is in the same clause: "bleeding ho rahi hai, saans bhi nahi" is not "no bleeding". */
const CLAUSE_END = /[,.!?;\u0964]|\s(aur|and|but|lekin|par|और|लेकिन|पर|પણ|અને)\s/i;

export function isNegatedAfter(text: string, endIndex: number): boolean {
  const clause = text.slice(endIndex).split(CLAUSE_END)[0];
  return NEG.test(clause);
}

const r = (field: FieldKey, re: RegExp, value: string, certainty: 'heard' | 'guess' = 'heard', negValue?: string): Rule => ({
  field,
  re,
  value,
  certainty,
  negValue,
});

export const RULES: Rule[] = [
  // ---------- breathing (explicit negatives first) ----------
  r('breathing', /(saans|saas|sans)\s*(bhi\s*)?(nahi|nahin|nai|band|ruk)|not breathing|no breathing|सांस\s*(भी\s*)?(नहीं|नही|बंद|रुक)|श्वास\s*(नहीं|बंद|नथी|लेता\s*नथी)|\b(shwaas|shwas)\s*(nathi|bandh)\b|શ્વાસ\s*(નથી(\s*આવતો)?|બંધ)|શ્વાસ\s*(લેતા|આવતો)\s*નથી/i, 'no'),
  r('breathing', /(saans|saas|sans)\s*(le|aa)\s*(pa\s*)?(rahe|raha|rahi)|is breathing|breathing\s*(fine|ok)|सांस\s*ले\s*(पा\s*)?(रहे|रहा|रही)|श्वास\s*ले\s*छे|\b(shwaas|shwas|swas|saans|sans)\s*le\s*(chhe|che)\b|શ્વાસ\s*લે/i, 'yes'),
  r('breathing', /(saans|saas)\s*(lene\s*m[ae]in?|lene\s*me|mein)\s*(taklif|dikkat)|breathless|can'?t breathe|cannot breathe|struggling to breathe|सांस\s*लेने\s*में\s*(तकलीफ|दिक्कत|परेशानी)|सांस\s*फूल|हांफ|શ્વાસ\s*ચડ|શ્વાસ\s*લેવામાં\s*તકલીફ/i, 'difficult'),

  // ---------- consciousness ----------
  r('conscious', /\b(unconscious|not conscious)\b(?!.{0,12}(nahi|nahin|nathi))|behosh|be-hosh|not responding|bol\s*(nahi|nahin|nai)\s*(rahe|raha|rahi)|kuch\s*bol\s*nahi|aankh\s*(nahi|nahin)\s*khol|not waking|won'?t wake|not moving|uth\s*(nahi|nahin)|jaag\s*(nahi|nahin)|hil\s*(nahi|nahin)|hosh\s*me(?:in)?\s*(?:bhi\s*)?(nahi|nahin)|बेहोश|बोल\s*(भी\s*)?नहीं|होश\s*में\s*(भी\s*)?नहीं|आंख\s*(भी\s*)?नहीं\s*खोल|जवाब\s*(भी\s*)?नहीं|(उठ|जाग|हिल)(\s*(भी|जाग|उठ))*\s*नहीं|કંઈ\s*બોલતા\s*નથી|ઉઠતા\s*નથી|बेभान|भान\s*मा(ं)?\s*नथी|\bbebhan\b|બેભાન|બોલતા\s*નથી|જવાબ\s*નથી/i, 'no', 'heard', 'yes'),
  r('conscious', /\b(unconscious|not conscious)\s*(nahi|nahin|nathi)\b|hosh\s*me(?!in\s*(?:bhi\s*)?(?:nahi|nahin))|(?<!main\s(?:\S+\s){0,3})(bol|baat\s*kar)\s*(rahe|raha|rahi)(?!\s*(hoon|hu|hun)\b)|aankh\s*khol\s*(rahe|raha|rahi|li)|\b(conscious|awake)\b(?!\s*(nahi|nahin|nathi))|he is awake|she is awake|is talking|होश\s*में(?!\s*(?:भी\s*)?नहीं)|(?<!मैं\s+(?:\S+\s+){0,3})(बोल|बात\s*कर)\s*(रहे|रहा|रही)(?!\s*हूं)|आंख\s*खोल\s*(रहे|रहा|रही|ली)|ભાનમાં|બોલે\s*છે|વાત\s*કરે|भान\s*मा(ं)?\s*(छे|छ)|भानमा|वात\s*करे|bhan\s*ma\s*chhe|vaat\s*kare/i, 'yes'),

  // ---------- bleeding ----------
  r('bleeding', /(bahut|bohot|bahot|zyada|jyada|a lot of|lots of)\s*(khoon|khun|blood|bleeding)|(बहुत|ज्यादा|काफी)\s*(ब्लीडिंग|bleeding|blood)|khoon\s*ruk\s*(nahi|nahin)|heavy bleeding|bleeding a lot|(बहुत|ज्यादा|काफी)\s*खून|खून\s*(रुक|बंद\s*हो)\s*नहीं|(ખૂબ|બહુ)\s*(લોહી|લોઈ)|(લોહી|લોઈ)\s*(બહુ|ખૂબ)\s*(નીકળે|વહે)|લોહી\s*બંધ\s*નથી/i, 'heavy'),
  r('bleeding', /\bno\s*(khoon|khun|bleeding|blood)\b|(bleeding|khoon|blood)\s*(toh\s*|bilkul\s*)?(nahi|nahin|nathi)|(લોઈ|લોહી)\s*નથી|(लोही|लोई|लोइ|\blohi|\bloi)\s*(न\s*)?(नथी|नती|थी|nathi)|लोइन\s*(थी|ती)|लोइनती|लोईनथी/i, 'no'),
  r('bleeding', /khoon|khun|bleeding|blood|खून|रक्त|ब्लड|લોહી|લોઈ|लोही|लोई|\blohi\b/i, 'yes', 'heard', 'no'),

  // ---------- incident type ----------
  r('incident', /accident|takkar|takar|\bskid\b|ठोकर|टक्कर|एक्सीडेंट|दुर्घटना|बाइक\s*से\s*गिर|गाडी\s*ने\s*(मार|ठोक)|અકસ્માત|એક્સિડન્ટ|bike\s*se\s*gir|gaadi\s*ne\s*maar/i, 'accident'),
  r('incident', /heart\s*attack|heart\s*problem|chest\s*pain|seen[ae]\s*(me|mein)\s*dard|chhati\s*(ma|me|mein)\s*(dard|dukh)|dil\s*pakad|dil\s*ka\s*daura|सीने\s*में\s*दर्द|छाती\s*में\s*दर्द|दिल\s*का\s*दौरा|हार्ट\s*अटैक|છાતીમાં\s*દુખ|હાર્ટ\s*એટેક/i, 'cardiac'),
  r('incident', /gale\s*(me|mein)\s*(?:\S+\s+){0,2}(atak|fas)|choking|\bchoke\b|गले\s*में\s*(?:\S+\s+){0,2}(अटक|फंस)|दम\s*घुट|ગળામાં\s*(?:\S+\s+){0,2}(અટક|ફસા)/i, 'choking'),
  r('incident', /delivery|prasav|labou?r\s*pain|pregnant|garbh|dard\s*shuru|पानी\s*की\s*थैली|प्रसव|गर्भवती|डिलीवरी|डिलिवरी|सुवावड|प्रेग्नेंट|दर्द\s*शुरू|ડિલિવરી|પ્રસૂતિ|સગર્ભા|પ્રેગ્નન્ટ/i, 'labour'),
  r('incident', /jal\s*(gaya|gayi|gaye)|jhulas|aag|\bburn(s|ed|ing)?\b|झुलस|जल\s*गय|आग\s*लग|દાઝ|આગ/i, 'burn'),
  r('incident', /gir\s*(gaye|gaya|gayi|pade|padi)|fell\s*down|\bfell\b(?!\s*(asleep|better))|fallen|गिर\s*(गए|गया|गई|पडे|पडी)|પડી\s*ગ(યા|યો|ઈ)/i, 'fall'),

  // ---------- number of patients ----------
  r('patients', /\b(2|do|two)\s*(log|logon|aadmi|people|persons|jan)\b|બે\s*(જણ|લોકો|વ્યક્તિ)|दो\s*(लोग|आदमी)/i, '2'),
  r('patients', /\b(3|teen|three|tran)\s*(log|logon|aadmi|people|persons|jan)\b|ત્રણ\s*(જણ|લોકો)|तीन\s*(लोग|आदमी)/i, '3'),
  r('patients', /\b(4|char|chaar|four)\s*(log|logon|aadmi|people|persons|jan)\b|ચાર\s*(જણ|લોકો)|ચાર\s*લોકો|चार\s*लोग/i, '4'),
  r('patients', /\b(5|paanch|panch|five)\s*(log|logon|aadmi|people|persons|jan)\b|પાંચ\s*(જણ|લોકો)|पांच\s*(लोग|आदमी)/i, '5'),
  r('patients', /एक\s*और\s*(दोस्त|आदमी|लडका|लडकी|व्यक्ति|बंदा|भी)|\b(ek\s*aur|aur\s*ek)\s*(dost|aadmi|banda|ladka|ladki)|\banother\s*(person|friend|man|woman)|\bmy friend (is|was) also|વધુ\s*એક|બીજો\s*એક/i, '2', 'guess'),
  r('patients', /\b(1|ek|one)\s*(log|aadmi|person|jan)\b|એક\s*(જણ|વ્યક્તિ)|एक\s*आदमी/i, '1'),
  r('patients', /\b(papa|mummy|mumma|maa|bhai|behen|beta|beti|dada|dadaji|dadi|nana|nanaji|wife|husband|pati|patni|a man|a woman|a lady|a boy|a girl|mera accident|i had an accident|my accident)\b|मेरा\s*एक्सीडेंट|मेरी\s*दुर्घटना|मुझे\s*चोट|पापा|मम्मी|दादाजी|दादा|दादी|नाना|नानी|भाई|बहन|बेटा|बेटी|पति|पत्नी|ભાઈ|મમ્મી|પપ્પા|દાદા|પત્ની|પતિ/i, '1', 'guess'),

  // ---------- callback number ----------
  r('callback', /(?<![\d])([6-9](?:[\s-]?\d){9})(?![\d])/, '$1'),
];

/** Hedge words: when present on a clause, facts in that clause are only a guess. */
export const HEDGE_RE = /\b(shayad|lagta|maybe|probably|pata nahi)\b|शायद|लगता\s*है|લાગે\s*છે|કદાચ/i;

/**
 * Explicit epistemic uncertainty / retraction phrases (when caller retracts a prior claim or says they cannot tell).
 */
export const UNCERTAINTY_RETRACTION_RE =
  /(mujhe\s*)?pata\s*nahi\s*(chal\s*raha|lag\s*raha|hai)|samajh\s*nahi\s*(aa\s*raha|aata)|confirm\s*nahi(\s*hai)?|dekh\s*nahi\s*pa\s*rah|khabar\s*nathi(\s*padti)?|samjhatu\s*nathi|not\s*sure|can'?t\s*tell|cannot\s*tell|don'?t\s*know|ya\s*nahi\b|पता\s*नहीं\s*चल\s*रहा|समझ\s*नहीं\s*आ\s*रहा|ખબર\s*નથી(\s*પડતી)?|સમજાતું\s*નથી/i;

/** Self-correction markers where caller amends what they just said (works mid-line or at start of follow-up line). */
export const SELF_CORRECTION_RE =
  /(?:^|\.\.\.\s*|,\s*|\s+)(sorry|actually|mera\s*matlab|galti\s*se(?:\s*bola)?|wait\s*no|i\s*mean|maaf\s*karna|nahi\s*nahi|ના\s*ના|માફ\s*કરજો|સોરી|गलती\s*से|मेरा\s*मतलब|माफ\s*करना)(?=\s|,|$)/i;

export const PATIENT_RELATION_PATTERNS: [RegExp, string][] = [
  [/\b(papa|father|pita|pitaji)\b|पापा|पिता|પપ્પા/i, 'Father'],
  [/\b(mummy|mumma|maa|mother|mata)\b|मम्मी|माँ|મમ્મી|માતા/i, 'Mother'],
  [/\b(dada|dadaji|grandfather)\b|दादाजी|दादा|દાદા/i, 'Grandfather'],
  [/\b(dadi|dadiji|grandmother)\b|दादी|દાદી/i, 'Grandmother'],
  [/\b(patni|wife|biwi)\b|पत्नी|પત્ની/i, 'Wife'],
  [/\b(pati|husband)\b|पति|પતિ/i, 'Husband'],
  [/\b(bhai|brother)\b|भाई|ભાઈ/i, 'Brother'],
  [/\b(behen|sister)\b|बहन|બહેન/i, 'Sister'],
  [/\b(beta|son|ladka|boy)\b|बेटा|લડકો|દીકરો/i, 'Son / boy'],
  [/\b(beti|daughter|ladki|girl)\b|बेटी|દીકરી/i, 'Daughter / girl'],
  [/\b(bachcha|baccha|bacche|child|kid|baby)\b|बच्चा|બાળક/i, 'Child'],
  [/\b(dost|friend)\b|दोस्त|મિત્ર/i, 'Friend'],
];
