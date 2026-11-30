import type { FieldKey } from './types';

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
  r('breathing', /(saans|saas|sans)\s*(bhi\s*)?(nahi|nahin|nai|band|ruk)|not breathing|no breathing|सांस\s*(भी\s*)?(नहीं|नही|बंद|रुक)|श्वास\s*(नहीं|बंद|नथी|लेता\s*नथी)|\b(shwaas|shwas)\s*(nathi|bandh)\b|શ્વાસ\s*(નથી|બંધ)|શ્વાસ\s*લેતા\s*નથી/i, 'no'),
  r('breathing', /(saans|saas|sans)\s*(le|aa)\s*(pa\s*)?(rahe|raha|rahi)|is breathing|breathing (fine|ok)|सांस\s*ले\s*(पा\s*)?(रहे|रहा|रही)|श्वास\s*ले\s*छे|\b(shwaas|shwas|swas|saans|sans)\s*le\s*(chhe|che)\b|શ્વાસ\s*લે/i, 'yes'),
  r('breathing', /(saans|saas)\s*(lene\s*me|mein)\s*(taklif|dikkat)|breathless|can'?t breathe|cannot breathe|struggling to breathe|सांस\s*लेने\s*में\s*(तकलीफ|दिक्कत|परेशानी)|सांस\s*फूल|हांफ|શ્વાસ\s*ચડ|શ્વાસ\s*લેવામાં\s*તકલીફ/i, 'difficult'),

  // ---------- consciousness ----------
  r('conscious', /behosh|be-hosh|unconscious|not responding|bol\s*(nahi|nahin|nai)\s*(rahe|raha|rahi)|kuch\s*bol\s*nahi|aankh\s*(nahi|nahin)\s*khol|not waking|won'?t wake|not moving|uth\s*(nahi|nahin)|jaag\s*(nahi|nahin)|hil\s*(nahi|nahin)|बेहोश|बोल\s*(भी\s*)?नहीं|होश\s*में\s*नहीं|आंख\s*(भी\s*)?नहीं\s*खोल|जवाब\s*(भी\s*)?नहीं|(उठ|जाग|हिल)(\s*(भी|जाग|उठ))*\s*नहीं|કંઈ\s*બોલતા\s*નથી|ઉઠતા\s*નથી|बेभान|भान\s*मा(ं)?\s*नथी|\bbebhan\b|બેભાન|બોલતા\s*નથી|જવાબ\s*નથી/i, 'no'),
  r('conscious', /hosh\s*me|(?<!main\s(?:\S+\s){0,3})(bol|baat\s*kar)\s*(rahe|raha|rahi)(?!\s*(hoon|hu|hun)\b)|aankh\s*khol\s*(rahe|raha|rahi|li)|is conscious|he is awake|she is awake|is talking|होश\s*में(?!\s*नहीं)|(?<!मैं\s+(?:\S+\s+){0,3})(बोल|बात\s*कर)\s*(रहे|रहा|रही)(?!\s*हूं)|आंख\s*खोल\s*(रहे|रहा|रही|ली)|ભાનમાં|બોલે\s*છે|વાત\s*કરે|भान\s*मा(ं)?\s*(छे|छ)|भानमा|वात\s*करे|bhan\s*ma\s*chhe|vaat\s*kare/i, 'yes'),

  // ---------- bleeding ----------
  r('bleeding', /(bahut|bohot|bahot|zyada|jyada|a lot of|lots of)\s*(khoon|khun|blood|bleeding)|(बहुत|ज्यादा|काफी)\s*(ब्लीडिंग|bleeding|blood)|khoon\s*ruk\s*(nahi|nahin)|heavy bleeding|bleeding a lot|(बहुत|ज्यादा|काफी)\s*खून|खून\s*(रुक|बंद\s*हो)\s*नहीं|ખૂબ\s*લોહી|ખૂબ\s*લોઈ|બહુ\s*લોહી|લોહી\s*બંધ\s*નથી/i, 'heavy'),
  r('bleeding', /(લોઈ|લોહી)\s*નથી|(लोही|लोई|लोइ|\blohi|\bloi)\s*(न\s*)?(नथी|नती|थी|nathi)|लोइन\s*(थी|ती)|लोइनती|लोईनथी/i, 'no'),
  r('bleeding', /khoon|khun|bleeding|blood|खून|रक्त|ब्लड|લોહી|લોઈ|लोही|लोई|\blohi\b/i, 'yes', 'heard', 'no'),

  // ---------- incident type ----------
  r('incident', /accident|takkar|takar|ठोकर|टक्कर|एक्सीडेंट|दुर्घटना|बाइक\s*से\s*गिर|गाडी\s*ने\s*(मार|ठोक)|અકસ્માત|એક્સિડન્ટ|bike\s*se\s*gir|gaadi\s*ne\s*maar/i, 'accident'),
  r('incident', /heart\s*attack|chest\s*pain|seen[ae]\s*(me|mein)\s*dard|dil\s*ka\s*daura|सीने\s*में\s*दर्द|छाती\s*में\s*दर्द|दिल\s*का\s*दौरा|हार्ट\s*अटैक|છાતીમાં\s*દુખ|હાર્ટ\s*એટેક/i, 'cardiac'),
  r('incident', /gale\s*(me|mein)\s*(atak|fas)|choking|choke|गले\s*में\s*(अटक|फंस)|दम\s*घुट|ગળામાં\s*(અટક|ફસા)/i, 'choking'),
  r('incident', /delivery|prasav|labou?r\s*pain|pregnant|garbh|dard\s*shuru|पानी\s*की\s*थैली|प्रसव|गर्भवती|डिलीवरी|डिलिवरी|सुवावड|प्रेग्नेंट|दर्द\s*शुरू|ડિલિવરી|પ્રસૂતિ|સગર્ભા|પ્રેગ્નન્ટ/i, 'labour'),
  r('incident', /jal\s*(gaya|gayi|gaye)|aag|burn|झुलस|जल\s*गय|आग\s*लग|દાઝ|આગ/i, 'burn'),
  r('incident', /gir\s*(gaye|gaya|gayi|pade|padi)|fell\s*down|fallen|गिर\s*(गए|गया|गई|पडे|पडी)|પડી\s*ગ(યા|યો|ઈ)/i, 'fall'),

  // ---------- number of patients ----------
  r('patients', /\b(2|do|two)\s*(log|logon|aadmi|people|persons|jan)\b|બે\s*(જણ|લોકો|વ્યક્તિ)|दो\s*(लोग|आदमी)/i, '2'),
  r('patients', /\b(3|teen|three|tran)\s*(log|logon|aadmi|people|persons|jan)\b|ત્રણ\s*(જણ|લોકો)|तीन\s*(लोग|आदमी)/i, '3'),
  r('patients', /\b(4|char|chaar|four)\s*(log|logon|aadmi|people|persons|jan)\b|ચાર\s*(જણ|લોકો)|चार\s*लोग/i, '4'),
  r('patients', /एक\s*और\s*(दोस्त|आदमी|लडका|लडकी|व्यक्ति|बंदा|भी)|\b(ek\s*aur|aur\s*ek)\s*(dost|aadmi|banda|ladka|ladki)|\banother\s*(person|friend|man|woman)|\bmy friend (is|was) also|વધુ\s*એક|બીજો\s*એક/i, '2', 'guess'),
  r('patients', /\b(1|ek|one)\s*(log|aadmi|person|jan)\b|એક\s*(જણ|વ્યક્તિ)|एक\s*आदमी/i, '1'),
  r('patients', /\b(papa|mummy|mumma|maa|bhai|behen|beta|beti|dada|dadaji|dadi|nana|nanaji|wife|husband|pati|patni|a man|a woman|a lady|a boy|a girl|mera accident|i had an accident|my accident)\b|मेरा\s*एक्सीडेंट|मेरी\s*दुर्घटना|मुझे\s*चोट|पापा|मम्मी|दादाजी|दादा|दादी|नाना|नानी|भाई|बहन|बेटा|बेटी|पति|पत्नी|ભાઈ|મમ્મી|પપ્પા|દાદા|પત્ની|પતિ/i, '1', 'guess'),

  // ---------- callback number ----------
  r('callback', /(?<![\d])([6-9](?:[\s-]?\d){9})(?![\d])/, '$1'),
];

/** Known areas for the demo gazetteer (Ahmedabad). Location is never auto-confirmed. */
/** Hedge words: when present, every fact in that line is only a guess. */
export const HEDGE_RE = /\b(shayad|lagta|maybe|probably|pata nahi)\b|शायद|लगता\s*है|લાગે\s*છે|કદાચ/i;

export const AREAS = [
  'Naroda', 'Nikol', 'Bapunagar', 'Odhav', 'Vastral', 'Maninagar', 'Isanpur', 'Vatva',
  'Satellite', 'Bopal', 'Gota', 'Chandkheda', 'Sabarmati', 'Ranip', 'Vastrapur', 'Navrangpura',
  'Paldi', 'Juhapura', 'Sarkhej', 'Thaltej', 'Ghatlodia', 'Naranpura', 'Kalupur', 'Dariyapur',
];

export const AREA_ALIASES: Record<string, string> = {
  'નરોડા': 'Naroda', 'नरोडा': 'Naroda', 'बापूनगर': 'Bapunagar', 'बापुनगर': 'Bapunagar', 'निकोल': 'Nikol', 'ओढव': 'Odhav', 'वस्त्राल': 'Vastral', 'सैटेलाइट': 'Satellite', 'बोपल': 'Bopal', 'गोता': 'Gota', 'शिवरंजनी': 'Satellite', 'સેટેલાઇટ': 'Satellite', 'નિકોલ': 'Nikol', 'બાપુનગર': 'Bapunagar', 'ઓઢવ': 'Odhav',
  'વસ્ત્રાલ': 'Vastral', 'મણિનગર': 'Maninagar', 'मणिनगर': 'Maninagar', 'બોપલ': 'Bopal', 'ગોતા': 'Gota',
};

export const LANDMARK_RE =
  /(petrol\s*pump|mandir|masjid|school|hospital|bus\s*stand|bus\s*stop|char\s*rasta|chowk|circle|society|flyover|station|temple|garden|market|bazaar|पेट्रोल\s*पंप|मंदिर|मस्जिद|स्कूल|चार\s*रस्ता|चौराहा|सोसाइटी|सोसायटी|अस्पताल|हॉस्पिटल|बस\s*स्टैंड|ચાર\s*રસ્તા|મંદિર|પેટ્રોલ\s*પંપ|સોસાયટી|સ્કૂલ|દવાખાન|હોસ્પિટલ|બસ\s*સ્ટેન્ડ)/gi;
