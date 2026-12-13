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
  // Agonal / abnormal breathing ("khar khar", gasping, "beech beech mein saans") is NOT normal breathing.
  // Kept as a guess so the escalation watch asks the dispatcher to re-check for CPR (it never confirms on its own).
  r('breathing', /\b(saans|saas|sans)\s*(to|toh)?\s*chal\s*(rahi|raha|rahe)\b(?!\s*(nahi|nahin))|सांस\s*(तो\s*)?चल\s*(रही|रहा)(?!\s*नहीं)|શ્વાસ\s*(તો\s*)?ચાલે\s*છે/i, 'yes'),
  r('breathing', /khar[\s-]*khar|ghar[\s-]*ghar|kharr?ate|gasp(ing|s)?|agonal|beech[\s-]*beech\s*(me|mein)?\s*(saans|saas)|ruk[\s-]*ruk\s*(ke|kar)\s*(saans|saas)|(saans|saas)\s*ruk[\s-]*ruk\s*ke|ajeeb\s*(si\s*)?(saans|saas)|खर[\s-]*खर|घर[\s-]*घर|खर्राटे|रुक[\s-]*रुक\s*(कर|के)\s*सांस|ઘર[\s-]*ઘર|ખર[\s-]*ખર/i, 'no', 'guess'),
  r('breathing', /(saans|saas|sans)\s*(bhi\s*)?(nahi|nahin|nai|nathi|band|ruk)|chhati\s*(hil|chal)\s*(nahi|nahin)|chest\s*(is\s*)?not\s*moving|not breathing|no breathing|सांस\s*(भी\s*)?(नहीं|नही|बंद|रुक)|श्वास\s*(नहीं|बंद|नथी|लेता\s*नथी)|\b(shwaas|shwas)\s*(nathi|bandh)\b|શ્વાસ\s*(નથી(\s*આવતો)?|બંધ)|શ્વાસ\s*(લેતા|આવતો)\s*નથી/i, 'no'),
  r('breathing', /(saans|saas|sans)\s*(le|aa)\s*(pa\s*)?(rahe|raha|rahi)|(?<!(?:not|nahi|nahin|नहीं)\s)breathing\s*(?:fine|ok|hai|hain|है|हैं|कर\s*रहा|कर\s*रहे)|is\s+breathing|are\s+breathing|सांस\s*ले\s*(पा\s*)?(रहे|रहा|रही)|श्वास\s*ले\s*छे|\b(shwaas|shwas|swas|saans|sans)\s*le\s*(chhe|che)\b|શ્વાસ\s*લે/i, 'yes'),
  r('breathing', /(saans|saas)\s*(lene\s*m[ae]in?|lene\s*me|mein)\s*(taklif|dikkat)|breathless|can'?t breathe|cannot breathe|struggling to breathe|सांस\s*लेने\s*में\s*(तकलीफ|दिक्कत|परेशानी)|सांस\s*फूल|हांफ|શ્વાસ\s*ચડ|શ્વાસ\s*લેવામાં\s*તકલીફ/i, 'difficult'),

  // ---------- consciousness ----------
  r('conscious', /\bbol(ta|te|ti)\s*(nahi|nahin|nathi)\b|बोल(ता|ते|ती)\s*(नहीं|नही|नथी)/i, 'no', 'guess'),
  r('conscious', /\bbhaa?n\s*(ma|maa|me|mein)?\s*(nathi|nahi|nahin)\b|भान\s*(मा|में|मां)?\s*(नथी|नहीं|नही)|ભાન(માં)?\s*નથી|होश\s*में\s*(नहीं|नही)|\bhosh\s*(me|mein)\s*(nahi|nahin)\b|jawab\s*(bhi\s*)?(nahi|nahin|nai)\s*de/i, 'no'),
  r('conscious', /\b(unconscious|unresponsive)\b(?!.{0,12}(nahi|nahin|nathi))|\b(?:not|never|isn'?t|aren'?t|wasn'?t|weren'?t)\s+(?:at\s+all\s+|fully\s+)?(?:conscious|awake|responsive|responding|waking|moving)\b|behosh|be-hosh|bol\s*(nahi|nahin|nai)\s*(rahe|raha|rahi)|kuch\s*bol\s*nahi|aankh(?:e|en|ein|ien)?\s*(nahi|nahin)\s*khol|won'?t wake|uth\s*(nahi|nahin)|jaag\s*(nahi|nahin)|hil\s*(nahi|nahin)|hosh\s*me(?:in)?\s*(?:bhi\s*)?(nahi|nahin)|बेहोश|बोल\s*(भी\s*)?नहीं|होश\s*में\s*(भी\s*)?नहीं|आंख(?:ें|े)?\s*(भी\s*)?नहीं\s*खोल|जवाब\s*(भी\s*)?नहीं|(उठ|जाग|हिल)(\s*(भी|जाग|उठ))*\s*नहीं|કંઈ\s*બોલતા\s*નથી|ઉઠતા\s*નથી|बेभान|भान\s*मा(ं)?\s*नथी|\bbebhan\b|બેભાન|બોલતા\s*નથી|જવાબ\s*નથી|jawab\s*(bhi\s*)?(nahi|nahin|nai)\s*de|respond\s*(nahi|nahin)|ભાન(માં)?\s*નથી|ભાનમાં\s*નથી/i, 'no', 'heard', 'yes'),
  r('conscious', /\b(unconscious|not conscious)\s*(nahi|nahin|nathi)\b|hosh\s*me(?!in\s*(?:bhi\s*)?(?:nahi|nahin))|(?<!(?:main|aap|tum|kaun|kon)\s(?:\S+\s){0,3})(bol|baat\s*kar)\s*(rahe|raha|rahi)(?!\s*(hoon|hu|hun)\b)|aankh(?:e|en|ein|ien)?\s*khol\s*(rahe|raha|rahi|li)|(?<!\b(?:not|no|never|isn't|isnt|aren't|arent|wasn't|weren't)\s+(?:at\s+all\s+|fully\s+)?)\b(conscious|awake)\b(?!\s*(nahi|nahin|nathi))|he is awake|she is awake|is talking|होश\s*में(?!\s*(?:भी\s*)?नहीं)|(?<!मैं\s+(?:\S+\s+){0,3})(बोल|बात\s*कर)\s*(रहे|रहा|रही)(?!\s*हूं)|आंख(?:ें|े)?\s*खोल\s*(रहे|रहा|रही|ली)|ભાનમાં|બોલે\s*છે|વાત\s*કરે|भान\s*मा(ं)?\s*(छे|छ)|भानमा|वात\s*करे|bhan\s*ma\s*chhe|vaat\s*kare/i, 'yes'),

  // ---------- bleeding (including catastrophic trauma / severed limb) ----------
  r('bleeding', /(?:पैर|हाथ|गला|सिर|सर|उंगली)\s*(?:कट|फट|कुचल)|\b(?:pair|paer|haath|hath|sir|sar|leg|arm|hand|foot)\s*(?:kat|phat|kuchal|cut\s*off|severed|amputat\w*|crushed)\b|\bamputat\w*\b|(bahut|bohot|bahot|zyada|jyada|a lot of|lots of)\s*(khoon|khun|blood|bleeding)|(बहुत|ज्यादा|काफी)\s*(ब्लीडिंग|bleeding|blood)|khoon\s*ruk\s*(nahi|nahin)|heavy bleeding|bleeding a lot|bleeding\s*(very\s*|so\s*)?(heavily|badly|profusely|nonstop|non-stop)|(heavily|badly|profusely)\s*bleeding|(बहुत|ज्यादा|काफी)\s*खून|खून\s*(रुक|बंद\s*हो)\s*नहीं|(ખૂબ|બહુ)\s*(લોહી|લોઈ)|(લોહી|લોઈ)\s*(બહુ|ખૂબ)\s*(નીકળે|વહે)|લોહી\s*બંધ\s*નથી|(khoon|khun|blood|bleeding|lohi|loi|खून|लोही|लोई|લોહી|લોઈ)[^.!?।]{0,30}?(ruk|bandh?|रुक|बंद|बंध|બંધ)\s*(nahi|nahin|nai|nathi|नहीं|नही|नथी|નથી)|(not|won'?t)\s*stop(ping)?\s*bleeding|bleeding\s*(is\s*)?not\s*stopping/i, 'heavy'),
  r('bleeding', /\bno\s*(khoon|khun|bleeding|blood)\b|(bleeding|khoon|blood)\s*(toh\s*|bilkul\s*)?(nahi|nahin|nathi)|(લોઈ|લોહી)\s*નથી|(लोही|लोई|लोइ|\blohi|\bloi)\s*(न\s*)?(नथी|नती|थी|nathi)|लोइन\s*(थी|ती)|लोइनती|लोईनथी/i, 'no'),
  r('bleeding', /(khoon|khun|bleeding|blood)(?!\s*(group|test|report|pressure|sugar|bank|donat\w*|donor|sample|ka\s*rishta|ke\s*rishte|ki\s*kami|relation))|खून(?!\s*का\s*रिश्ता)|रक्त(?!\s*(चाप|दान|समूह))|ब्लड(?!\s*(ग्रुप|टेस्ट|प्रेशर|शुगर))|લોહી|લોઈ|लोही|लोई|\blohi\b/i, 'yes', 'heard', 'no'),

  // ---------- incident type ----------
  r('incident', /accident(?!\s*(insurance|claim|policy|cover))|takkar|takar|\bskid\b|ठोकर|टक्कर|एक्सीडेंट|दुर्घटना|बाइक\s*से\s*गिर|गाडी\s*ने\s*(मार|ठोक)|અકસ્માત|એક્સિડન્ટ|bike\s*se\s*gir|gaadi\s*ne\s*maar|\b(car|truck|bus|bike|auto|rickshaw|vehicle|tempo|scooter)\b[^.]{0,20}\b(hit|crash(ed)?|collided|rammed|overturned)\b|\b(truck|car|bus|gaadi|gadi|tempo|auto|rickshaw|bike|scooter|dumper|tractor)\s*(ne|se)\b[^.]{0,40}\b(maar|maara|mara|maari|thok|thoka|uda|udaa|udaya|kuchal|kuchla|kuchli|palat)\w*|ट्रक\s*ने|गाड़ी\s*ने\s*(मार|ठोक|उड़ा)|ટ્રકે|ગાડીએ|\b(crash|collision|hit\s*and\s*run|run\s*over)\b/i, 'accident'),
  r('incident', /heart\s*attack|heart\s*problem|chest\s*pain|seen[ae]\s*(me|mein)\s*(?:\S+\s+){0,2}dard|chhati\s*(ma|me|mein)\s*(?:\S+\s+){0,2}(dard|dukh)|dil\s*pakad|dil\s*ka\s*daura|सीने\s*में\s*(?:\S+\s+){0,2}दर्द|छाती\s*में\s*(?:\S+\s+){0,2}दर्द|दिल\s*का\s*दौरा|हार्ट\s*अटैक|છાતીમાં\s*દુખ|હાર્ટ\s*એટેક/i, 'cardiac'),
  r('incident', /gale\s*(me|mein)\s*(?:\S+\s+){0,2}(atak|fas)|choking|\bchoke\b|गले\s*में\s*(?:\S+\s+){0,2}(अटक|फंस)|दम\s*घुट|ગળામાં\s*(?:\S+\s+){0,2}(અટક|ફસા)/i, 'choking'),
  r('incident', /delivery|prasav|labou?r\s*pain|pregnant|garbh|dard\s*shuru|पानी\s*की\s*थैली|प्रसव|गर्भवती|डिलीवरी|डिलिवरी|सुवावड|प्रेग्नेंट|दर्द\s*शुरू|ડિલિવરી|પ્રસૂતિ|સગર્ભા|પ્રેગ્નન્ટ/i, 'labour'),
  r('incident', /\b(lakwa|lakva|paralysis|paralys(ed|is)|(?<!brush\s)stroke(?!\s*of\b)|brain\s*stroke)\b|\bmuh\s*(tedha|tirchha|terha)|face\s*(is\s*)?droop|ek\s*taraf\s*(kamzori|sunn)|one\s*side\s*(weak|numb)|लकवा|स्ट्रोक|मुंह\s*टेढ़ा|मुँह\s*टेढ़ा|लकवो|લકવો|સ્ટ્રોક/i, 'stroke'),
  r('incident', /\b(electric\s*shock|electrocut\w*|current\s*(lag|laga|lagi|lag\s*gaya)|bijli\s*ka\s*(jhatka|current|shock)|wire\s*(pakad|chhu))|करंट\s*लग|बिजली\s*का\s*(झटका|करंट)|કરંટ\s*લાગ/i, 'electrocution'),
  r('incident', /(?<!(?:suraj|sooraj|sun|din|chand)\s)\b(doob|dub|duub)\s*(gaya|gayi|gaye|raha|rahi|rahe|gya)\b|\bdrown(ed|ing|s)?\b|paani\s*mein\s*(gir|doob|dub)|डूब\s*(गया|गई|गए|रहा|रही)|પાણીમાં\s*(ડૂબ|પડ)|ડૂબી\s*ગ/i, 'drowning'),
  r('incident', /\b(mirgi|fits?\s*(aa|aaye|aaya|aayi|pad|padi|pade)|seizures?|convuls\w*|jhatke\s*(aa|lag|maar))|\bmirgi\s*ka\s*daura|मिर्गी|झटके\s*(आ|लग)|ખેંચ\s*(આવ|આવી)|આંચકી/i, 'seizure'),
  r('incident', /\bjal\s*(gaya|gayi|gaye)\b|\bjhulas|\baag\b|\bburn(s|ed|ing)?\b|झुलस|जल\s*गय|आग(?![\u0900-\u097F])|દાઝ|આગ(?![\u0A80-\u0AFF])/i, 'burn'),
  r('incident', /(?<!(?:daam|dam|price|prices|market|share|shares|rate|rates|bhav|bhaav|sensex|nifty|keemat|kimat|paara|temperature)\s(?:\S+\s)?)gir\s*(gaye|gaya|gayi|pade|padi)|fell\s*down|\bfell\b(?!\s*(asleep|better))|fallen|गिर\s*(गए|गया|गई|पडे|पडी)|પડી\s*ગ(યા|યો|ઈ)/i, 'fall'),

  r('incident', /(zeher|zehar|zahar|jahar)(?!\s*(jaisa|jaisi|jaise|lag\s*raha|lagta))|poison(ed|ing)?|overdose|(bahut|saari|sab|poori|puri)\s*(saari\s*)?(goli|goliyan|goliya|tablet|tablets|pills)\s*(kha|khaa|le)|keetnashak|keet\s*nashak|pesticide|phenyl|tezaab\s*pi|ज़हर|जहर|विष|ज़हरीला|(बहुत|सारी)\s*(सारी\s*)?गोलियां\s*खा|कीटनाशक|ઝેર|દવા\s*પી|ગોળીઓ\s*ખાઈ|\b(jer|zer|jher|zeher)\s*(pee|pi|pidhu|pi\s*lidhu|pee\s*lidhu|kha|khaa)/i, 'poisoning'),
  // ---------- number of patients (higher collective words like "चारों" / "तीनों" checked before smaller subset counts) ----------
  r('patients', /\b(5|paanch|panch|five)\s*(log|logon|aadmi|people|persons|jan|injured|patients?)\b|પાંચ\s*(જણ|લોકો)|पांच\s*(लोग|आदमी)|पाँच\s*(लोग|आदमी)|पांचों|पाँचों/i, '5'),
  r('patients', /\b(4|char|chaar|four|chaaron|charon)\s*(log|logon|aadmi|people|persons|jan|injured|patients?)\b|\b(chaaron|charon|all\s+four)\b|ચાર\s*(જણ|લોકો)|ચાર\s*લોકો|चार\s*(लोग|आदमी)|चारों/i, '4'),
  r('patients', /\b(3|teen|three|tran|teenon|teeno)\s*(log|logon|aadmi|people|persons|jan|injured|patients?)\b|\b(teeno|teenon|all\s+three)\b|ત્રણ\s*(જણ|લોકો)|तीन\s*(लोग|आदमी)|तीनों/i, '3'),
  r('patients', /\b(2|do|two)\s*(log|logon|aadmi|people|persons|jan|injured|patients?)\b|બે\s*(જણ|લોકો|વ્યક્તિ)|दो\s*(लोग|आदमी)/i, '2'),
  r('patients', /एक\s*और\s*(दोस्त|आदमी|लडका|लडकी|व्यक्ति|बंदा|भी)|\b(ek\s*aur|aur\s*ek)\s*(dost|aadmi|banda|ladka|ladki)|\banother\s*(person|friend|man|woman)|\bmy friend (is|was) also|\b(?:(?:i\s+am|i'm)\s+also\s+(?:injured|hurt|bleeding)|both\s+of\s+us\s+(?:are\s+)?(?:injured|hurt|bleeding)|mujhe\s+bhi\s+chot)\b|मुझे\s*भी\s*चोट|\b(?:we\s+(?:got\s+into|had|were\s+in|met\s+with)\s+(?:an?\s+)?(?:accident|crash)|we\s+crashed|hum(?:ara|logon?\s*ka)\s+accident)\b|हमारा\s+एक्सीडेंट|અમારો\s*અકસ્માત|વધુ\s*એક|બીજો\s*એક/i, '2', 'guess'),
  r('patients', /\b(1|ek|one)\s*(log|aadmi|person|jan)\b|એક\s*(જણ|વ્યક્તિ)|एक\s*आदमी/i, '1'),
  r('patients', /\b(papa|father|dad|mummy|mumma|maa|mother|mom|bhai|brother|behen|sister|beta|son|beti|daughter|dada|dadaji|grandfather|dadi|grandmother|nana|nanaji|wife|husband|pati|patni|friend|dost|a man|a woman|a lady|a boy|a girl|mera accident|i had an accident|my accident)\b|मेरा\s*एक्सीडेंट|मेरी\s*दुर्घटना|मुझे\s*चोट|पापा|पिता|मम्मी|माँ|दादाजी|दादा|दादी|नाना|नानी|भाई|बहन|बेटा|बेटी|पति|पत्नी|दोस्त|ભાઈ|મમ્મી|પપ્પા|દાદા|પત્ની|પતિ/i, '1', 'guess'),

  // ---------- callback number ----------
  r('callback', /(?<![\d])([6-9](?:[\s-]?\d){9})(?![\d])/, '$1'),
];

/** A clause about the remote past ("kal raat", "pichle saal") is history, not the patient's state now. */
export const REMOTE_PAST_RE =
  /\b(kal\s*raat|kal\s*subah|parson|pichle\s*(saal|mahine|hafte|baar|week)|last\s*(year|month|week|time)|(do|teen|kuch|ek)?\s*(saal|mahine|hafte)\s*pehle|years?\s*ago|months?\s*ago|weeks?\s*ago|pehle\s*bhi)\b|पिछले\s*(साल|महीने|हफ्ते)|कल\s*रात|साल\s*पहले|ગયા\s*(વર્ષે|મહિને|અઠવાડિયે)|ગઈકાલે/i;
/** A hypothetical ("agar saans band ho jaaye toh?") is a question, not a fact. */
export const HYPOTHETICAL_RE = /\b(agar|if|what\s*if|suppose|maan\s*lo)\b|अगर|मान\s*लो/i;
/** Words that put a clause back in the present even if it mentions the past. */
/** Bleeding that "won't stop", even when the STT puts a comma between ("khoon bah raha hai, ruk nahi raha"). */
export const HEAVY_BLEED_ACROSS_RE =
  /(khoon|khun|blood|bleeding|lohi|loi|खून|लोही|लोई|લોહી|લોઈ)[^.!?]{0,30}?(ruk|bandh?|रुक|बंद|बंध|બંધ)\s*(nahi|nahin|nai|nathi|नहीं|नही|नथी|નથી)/i;
export const NOW_RE = /\b(ab|abhi|now|right\s*now|aaj|currently)\b|अब|अभी|आज|હમણાં|અત્યારે|આજે/i;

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
