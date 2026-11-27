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

const NEG = /^.{0,22}?(nahi|nahin|nai|nathi|not|no\b|नहीं|नही|નથી|ના(?=\s|$))/i;

export function isNegatedAfter(text: string, endIndex: number): boolean {
  return NEG.test(text.slice(endIndex));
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
  r('breathing', /(saans|saas|sans)\s*(nahi|nahin|nai|band|ruk)|not breathing|no breathing|साँस\s*नहीं|सांस\s*नहीं|श्वास\s*नहीं|શ્વાસ\s*(નથી|બંધ)|શ્વાસ\s*લેતા\s*નથી/i, 'no'),
  r('breathing', /(saans|saas|sans)\s*(le|aa)\s*(rahe|raha|rahi)|is breathing|breathing (fine|ok)|साँस\s*ले|सांस\s*ले|શ્વાસ\s*લે/i, 'yes'),
  r('breathing', /(saans|saas)\s*(lene\s*me|mein)\s*(taklif|dikkat)|breathless|हाँफ|શ્વાસ\s*ચડ/i, 'difficult'),

  // ---------- consciousness ----------
  r('conscious', /behosh|be-hosh|unconscious|not responding|bol\s*(nahi|nahin|nai)\s*(rahe|raha|rahi)|kuch\s*bol\s*nahi|aankh\s*(nahi|nahin)\s*khol|बेहोश|बोल\s*नहीं|બેભાન|બોલતા\s*નથી|જવાબ\s*નથી/i, 'no'),
  r('conscious', /hosh\s*me|(bol|baat\s*kar)\s*(rahe|raha|rahi)|aankh\s*khol\s*(rahe|raha|rahi|li)|conscious|is talking|होश\s*में|बात\s*कर\s*रहे|ભાનમાં|બોલે\s*છે|વાત\s*કરે/i, 'yes'),

  // ---------- bleeding ----------
  r('bleeding', /(bahut|bohot|bahot|zyada|jyada)\s*(khoon|khun|blood)|khoon\s*ruk\s*(nahi|nahin)|heavy bleeding|bleeding a lot|बहुत\s*खून|खून\s*रुक\s*नहीं|ખૂબ\s*લોહી|બહુ\s*લોહી|લોહી\s*બંધ\s*નથી/i, 'heavy'),
  r('bleeding', /khoon|khun|bleeding|blood|खून|रक्त|લોહી/i, 'yes', 'heard', 'no'),

  // ---------- incident type ----------
  r('incident', /accident|takkar|takar|ठोकर|टक्कर|एक्सीडेंट|અકસ્માત|એક્સિડન્ટ|bike\s*se\s*gir|gaadi\s*ne\s*maar/i, 'accident'),
  r('incident', /heart\s*attack|chest\s*pain|seen[ae]\s*(me|mein)\s*dard|dil\s*ka\s*daura|सीने\s*में\s*दर्द|दिल\s*का\s*दौरा|છાતીમાં\s*દુખ|હાર્ટ\s*એટેક/i, 'cardiac'),
  r('incident', /gale\s*(me|mein)\s*(atak|fas)|choking|choke|गले\s*में\s*(अटक|फंस)|ગળામાં\s*(અટક|ફસા)/i, 'choking'),
  r('incident', /delivery|prasav|labou?r\s*pain|pregnant|garbh|dard\s*shuru|पानी\s*की\s*थैली|प्रसव|गर्भवती|ડિલિવરી|પ્રસૂતિ|સગર્ભા|પ્રેગ્નન્ટ/i, 'labour'),
  r('incident', /jal\s*(gaya|gayi|gaye)|aag|burn|झुलस|जल\s*गय|દાઝ|આગ/i, 'burn'),
  r('incident', /gir\s*(gaye|gaya|gayi|pade|padi)|fell\s*down|fallen|गिर\s*(गए|गया|गई)|પડી\s*ગ(યા|યો|ઈ)/i, 'fall'),

  // ---------- number of patients ----------
  r('patients', /\b(2|do|two)\s*(log|logon|aadmi|people|persons|jan)\b|બે\s*(જણ|લોકો|વ્યક્તિ)|दो\s*लोग/i, '2'),
  r('patients', /\b(3|teen|three|tran)\s*(log|logon|aadmi|people|persons|jan)\b|ત્રણ\s*(જણ|લોકો)|तीन\s*लोग/i, '3'),
  r('patients', /\b(4|char|chaar|four)\s*(log|logon|aadmi|people|persons|jan)\b|ચાર\s*(જણ|લોકો)|चार\s*लोग/i, '4'),
  r('patients', /\b(1|ek|one)\s*(log|aadmi|person|jan)\b|એક\s*(જણ|વ્યક્તિ)|एक\s*आदमी/i, '1'),
  r('patients', /\b(papa|mummy|mumma|maa|bhai|behen|beta|beti|dada|dadaji|dadi|nana|nanaji|wife|husband|pati|patni)\b|पापा|मम्मी|ભાઈ|મમ્મી|પપ્પા|દાદા/i, '1', 'guess'),

  // ---------- callback number ----------
  r('callback', /(?<!\d)([6-9]\d{9})(?!\d)/, '$1'),
];

/** Known areas for the demo gazetteer (Ahmedabad). Location is never auto-confirmed. */
/** Hedge words: when present, every fact in that line is only a guess. */
export const HEDGE_RE = /\b(shayad|lagta|maybe|probably|pata nahi)\b|शायद|લાગે\s*છે|કદાચ/i;

export const AREAS = [
  'Naroda', 'Nikol', 'Bapunagar', 'Odhav', 'Vastral', 'Maninagar', 'Isanpur', 'Vatva',
  'Satellite', 'Bopal', 'Gota', 'Chandkheda', 'Sabarmati', 'Ranip', 'Vastrapur', 'Navrangpura',
  'Paldi', 'Juhapura', 'Sarkhej', 'Thaltej', 'Ghatlodia', 'Naranpura', 'Kalupur', 'Dariyapur',
];

export const AREA_ALIASES: Record<string, string> = {
  'નરોડા': 'Naroda', 'नरोडा': 'Naroda', 'નિકોલ': 'Nikol', 'બાપુનગર': 'Bapunagar', 'ઓઢવ': 'Odhav',
  'વસ્ત્રાલ': 'Vastral', 'મણિનગર': 'Maninagar', 'मणिनगर': 'Maninagar', 'બોપલ': 'Bopal', 'ગોતા': 'Gota',
};

export const LANDMARK_RE =
  /(petrol\s*pump|mandir|masjid|school|hospital|bus\s*stand|bus\s*stop|char\s*rasta|chowk|circle|society|flyover|station|temple|garden|market|bazaar|पेट्रोल\s*पंप|मंदिर|मस्जिद|स्कूल|ચાર\s*રસ્તા|મંદિર|પેટ્રોલ\s*પંપ|સોસાયટી|સ્કૂલ|દવાખાન|હોસ્પિટલ|બસ\s*સ્ટેન્ડ)/gi;
