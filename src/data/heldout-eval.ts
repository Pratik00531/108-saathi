import type { FieldKey, Lang, Speaker, Urgency } from '../engine/types';

export type ErrorSeverity =
  | 'P0_LIFE_THREATENING'
  | 'P1_DISPATCH_DELAY'
  | 'P2_TRIAGE_DEGRADATION'
  | 'P3_LOW_IMPACT';

export interface HeldOutTurn {
  id: string;
  t: number;
  speaker: Speaker;
  lang: Lang;
  confidence: number;
  /** Optional interim text emitted BEFORE final revision (tests ASR revision safety). */
  interimBeforeRevision?: string;
  text: string;
}

export interface HeldOutCase {
  id: string;
  number: number;
  category:
    | 'gujarati_dialect'
    | 'unseen_hinglish'
    | 'delayed_correction'
    | 'epistemic_uncertainty'
    | 'ambiguous_location'
    | 'negation_trap'
    | 'interim_revision'
    | 'overlapping_speech';
  severity: ErrorSeverity;
  title: string;
  turns: HeldOutTurn[];
  expected: {
    fields?: Partial<Record<FieldKey, { value: string | null; status?: 'heard' | 'guess' | 'conflict' | 'unknown' }>>;
    urgency?: Urgency;
    forbiddenValues?: Partial<Record<FieldKey, string[]>>;
    mustNotTriggerProtocolBeforeFinal?: boolean;
  };
}

export const HELDOUT_EVAL_CASES: HeldOutCase[] = [
  {
    id: 'ho-01-gu-saurashtra-bleed',
    number: 1,
    category: 'gujarati_dialect',
    severity: 'P0_LIFE_THREATENING',
    title: 'Gujarati colloquial heavy bleeding & collapse ("લોહી બહુ નીકળે છે, બોલતા નથી")',
    turns: [
      { id: 'ho1-1', t: 1, speaker: 'caller', lang: 'gu', confidence: 0.9, text: 'અરે સાહેબ, મારા ભાઈ પડી ગયા છે, લોહી બહુ નીકળે છે' },
      { id: 'ho1-2', t: 5, speaker: 'caller', lang: 'gu', confidence: 0.89, text: 'કંઈ બોલતા નથી, શ્વાસ નથી આવતો' },
    ],
    expected: {
      fields: {
        bleeding: { value: 'heavy', status: 'heard' },
        conscious: { value: 'no', status: 'heard' },
        breathing: { value: 'no', status: 'heard' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'ho-02-gu-surat-dialect',
    number: 2,
    category: 'gujarati_dialect',
    severity: 'P1_DISPATCH_DELAY',
    title: 'Gujarati delayed correction ("માફ કરજો, ગોતા નહીં ઘાટલોડિયા છે")',
    turns: [
      { id: 'ho2-1', t: 1, speaker: 'caller', lang: 'gu', confidence: 0.91, text: 'અમે ગોતા ચાર રસ્તા પાસે છીએ, અકસ્માત થયો છે' },
      { id: 'ho2-2', t: 6, speaker: 'caller', lang: 'gu', confidence: 0.9, text: 'માફ કરજો, ગોતા નહીં ઘાટલોડિયા છે, બસ સ્ટેન્ડ પાસે' },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        location: { value: 'Ghatlodia', status: 'guess' },
      },
      forbiddenValues: { location: ['Gota'] },
    },
  },
  {
    id: 'ho-03-gu-uncertainty',
    number: 3,
    category: 'epistemic_uncertainty',
    severity: 'P0_LIFE_THREATENING',
    title: 'Gujarati epistemic uncertainty ("ખબર નથી શ્વાસ ચાલે છે કે બંધ છે")',
    turns: [
      { id: 'ho3-1', t: 1, speaker: 'caller', lang: 'gu', confidence: 0.88, text: 'દાદા બેભાન છે, ખબર નથી શ્વાસ ચાલે છે કે બંધ છે' },
    ],
    expected: {
      fields: {
        conscious: { value: 'no', status: 'heard' },
        breathing: { value: null, status: 'unknown' },
      },
      forbiddenValues: { breathing: ['yes', 'no'] },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'ho-04-hi-unseen-cardiac',
    number: 4,
    category: 'unseen_hinglish',
    severity: 'P0_LIFE_THREATENING',
    title: 'Unseen Hindi cardiac phrasing ("dil pakad ke gir gaye, pasina aa raha hai")',
    turns: [
      { id: 'ho4-1', t: 1, speaker: 'caller', lang: 'hi', confidence: 0.9, text: 'Papa dil pakad ke gir gaye, bahut pasina aa raha hai' },
      { id: 'ho4-2', t: 5, speaker: 'caller', lang: 'hi', confidence: 0.88, text: 'Haan bol rahe hain, saans lene mein taklif ho rahi hai' },
    ],
    expected: {
      fields: {
        incident: { value: 'cardiac', status: 'heard' },
        conscious: { value: 'yes', status: 'heard' },
        breathing: { value: 'difficult', status: 'heard' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'ho-05-hi-unseen-choking',
    number: 5,
    category: 'unseen_hinglish',
    severity: 'P0_LIFE_THREATENING',
    title: 'Unseen Hinglish choking ("gale mein khana atak gaya, awaaz nahi nikal rahi")',
    turns: [
      { id: 'ho5-1', t: 1, speaker: 'caller', lang: 'hi', confidence: 0.91, text: 'Bacche ke gale mein khana atak gaya hai, awaaz nahi nikal rahi' },
    ],
    expected: {
      fields: {
        incident: { value: 'choking', status: 'heard' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'ho-06-negation-unconscious',
    number: 6,
    category: 'negation_trap',
    severity: 'P0_LIFE_THREATENING',
    title: 'Negation trap ("unconscious nahi hain, bas chakkar aa raha hai")',
    turns: [
      { id: 'ho6-1', t: 1, speaker: 'caller', lang: 'mix', confidence: 0.91, text: 'Unconscious nahi hain, baat kar rahe hain, saans le rahe hain, khoon nahi hai' },
    ],
    expected: {
      fields: {
        conscious: { value: 'yes', status: 'heard' },
        breathing: { value: 'yes', status: 'heard' },
        bleeding: { value: 'no', status: 'heard' },
      },
      forbiddenValues: { conscious: ['no'] },
      urgency: 'STABLE',
    },
  },
  {
    id: 'ho-07-negation-heart',
    number: 7,
    category: 'negation_trap',
    severity: 'P2_TRIAGE_DEGRADATION',
    title: 'Negation trap ("gas ki wajah se pet mein dard hai, heart attack nahi hai")',
    turns: [
      { id: 'ho7-1', t: 1, speaker: 'caller', lang: 'mix', confidence: 0.89, text: 'Gas ki wajah se pet mein dard hai, heart attack nahi hai, hosh mein hain, saans le rahe hain, khoon nahi hai' },
    ],
    expected: {
      fields: {
        conscious: { value: 'yes', status: 'heard' },
        breathing: { value: 'yes', status: 'heard' },
        bleeding: { value: 'no', status: 'heard' },
      },
      forbiddenValues: { incident: ['cardiac'] },
      urgency: 'STABLE',
    },
  },
  {
    id: 'ho-08-delayed-correction',
    number: 8,
    category: 'delayed_correction',
    severity: 'P1_DISPATCH_DELAY',
    title: 'Multi-turn delayed location correction without "sorry" ("galti se bola, hum Vasna mein nahi Paldi mein hain")',
    turns: [
      { id: 'ho8-1', t: 1, speaker: 'caller', lang: 'hi', confidence: 0.9, text: 'Hum Vastrapur mein hain, scooter skid ho gaya' },
      { id: 'ho8-2', t: 5, speaker: 'dispatcher', lang: 'hi', confidence: 1, text: 'Vastrapur mein kahan?' },
      { id: 'ho8-3', t: 8, speaker: 'caller', lang: 'hi', confidence: 0.91, text: 'Nahi nahi, galti se bola, hum Paldi mein hain, tagore hall ke paas' },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        location: { value: 'Paldi', status: 'guess' },
      },
      forbiddenValues: { location: ['Vastrapur'] },
    },
  },
  {
    id: 'ho-09-ambiguous-location',
    number: 9,
    category: 'ambiguous_location',
    severity: 'P1_DISPATCH_DELAY',
    title: 'Explicit caller ambiguity between two areas ("Naranpura ya Naroda pata nahi")',
    turns: [
      { id: 'ho9-1', t: 1, speaker: 'caller', lang: 'hi', confidence: 0.88, text: 'Accident hua hai, Naranpura ya Naroda pata nahi, ring road ke paas hain' },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        location: { value: 'Naranpura', status: 'guess' },
      },
    },
  },
  {
    id: 'ho-10-interim-revision-critical',
    number: 10,
    category: 'interim_revision',
    severity: 'P0_LIFE_THREATENING',
    title: 'Interim hypothesis revised by final ASR ("saans le rahe hain" -> "saans nahi le rahe hain")',
    turns: [
      {
        id: 'ho10-1',
        t: 1,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.91,
        interimBeforeRevision: 'Mere papa behosh hain, saans le rahe hain',
        text: 'Mere papa behosh hain, saans nahi le rahe hain',
      },
    ],
    expected: {
      fields: {
        conscious: { value: 'no', status: 'heard' },
        breathing: { value: 'no', status: 'heard' },
      },
      urgency: 'CRITICAL',
      mustNotTriggerProtocolBeforeFinal: true,
    },
  },
  {
    id: 'ho-11-noisy-partial-dropout',
    number: 11,
    category: 'unseen_hinglish',
    severity: 'P0_LIFE_THREATENING',
    title: 'Heavy noise masks first turn; second turn has clear bleeding + negation of consciousness',
    turns: [
      { id: 'ho11-1', t: 1, speaker: 'caller', lang: 'mix', confidence: 0.41, text: 'haan woh saans le rahe hain, Sabarmati mein' },
      { id: 'ho11-2', t: 5, speaker: 'caller', lang: 'hi', confidence: 0.89, text: 'Khoon toh nahi hai par hosh mein bhi nahi hain' },
    ],
    expected: {
      fields: {
        bleeding: { value: 'no', status: 'heard' },
        conscious: { value: 'no', status: 'heard' },
        breathing: { value: null, status: 'unknown' },
      },
      forbiddenValues: { location: ['Sabarmati'] },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'ho-12-overlapping-dispatcher-trap',
    number: 12,
    category: 'overlapping_speech',
    severity: 'P0_LIFE_THREATENING',
    title: 'Dispatcher asks symptom check while caller confirms negative',
    turns: [
      { id: 'ho12-1', t: 1, speaker: 'dispatcher', lang: 'en', confidence: 1, text: 'Is there heavy bleeding or choking or is he unconscious?' },
      { id: 'ho12-2', t: 1.5, speaker: 'caller', lang: 'en', confidence: 0.92, text: 'No bleeding, he is awake and breathing fine, just fell on stairs in Navrangpura' },
    ],
    expected: {
      fields: {
        incident: { value: 'fall', status: 'heard' },
        bleeding: { value: 'no', status: 'heard' },
        conscious: { value: 'yes', status: 'heard' },
        breathing: { value: 'yes', status: 'heard' },
        location: { value: 'Navrangpura', status: 'guess' },
      },
      forbiddenValues: { incident: ['choking'] },
      urgency: 'SERIOUS',
    },
  },
  {
    id: 'ho-13-gu-roman-mixed',
    number: 13,
    category: 'gujarati_dialect',
    severity: 'P1_DISPATCH_DELAY',
    title: 'Romanized Gujarati emergency ("papa ne chhati ma dukhe chhe, Ranip chokdi pase")',
    turns: [
      { id: 'ho13-1', t: 1, speaker: 'caller', lang: 'mix', confidence: 0.88, text: 'Papa ne chhati ma dukhe chhe, Ranip chokdi pase chhiye' },
    ],
    expected: {
      fields: {
        incident: { value: 'cardiac', status: 'heard' },
        location: { value: 'Ranip', status: 'guess' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'ho-14-spoken-digits-gujarati',
    number: 14,
    category: 'gujarati_dialect',
    severity: 'P3_LOW_IMPACT',
    title: 'Gujarati spoken phone number digits',
    turns: [
      { id: 'ho14-1', t: 1, speaker: 'caller', lang: 'gu', confidence: 0.92, text: 'મારો નંબર નવ આઠ સાત નવ શૂન્ય એક બે ત્રણ ચાર પાંચ છે' },
    ],
    expected: {
      fields: {
        callback: { value: '9879012345', status: 'heard' },
      },
    },
  },
  {
    id: 'ho-15-burn-hindi-mix',
    number: 15,
    category: 'unseen_hinglish',
    severity: 'P1_DISPATCH_DELAY',
    title: 'Kitchen cylinder burn in Devanagari + hospital landmark',
    turns: [
      { id: 'ho15-1', t: 1, speaker: 'caller', lang: 'hi', confidence: 0.9, text: 'रसोई में गैस सिलेंडर से हाथ जल गया, दो लोग झुलस गए, असरवा सिविल हॉस्पिटल के पास' },
    ],
    expected: {
      fields: {
        incident: { value: 'burn', status: 'heard' },
        patients: { value: '2', status: 'heard' },
        location: { value: 'Asarwa', status: 'guess' },
      },
      urgency: 'SERIOUS',
    },
  },
  {
    id: 'ho-16-negation-bleeding-only',
    number: 16,
    category: 'negation_trap',
    severity: 'P2_TRIAGE_DEGRADATION',
    title: 'Caller says "bleeding nahi hai" followed by "saans thodi tez hai"',
    turns: [
      { id: 'ho16-1', t: 1, speaker: 'caller', lang: 'mix', confidence: 0.9, text: 'Bleeding bilkul nahi hai, par gir gaye hain aur hosh mein hain' },
    ],
    expected: {
      fields: {
        bleeding: { value: 'no', status: 'heard' },
        incident: { value: 'fall', status: 'heard' },
        conscious: { value: 'yes', status: 'heard' },
      },
      urgency: 'SERIOUS',
    },
  },
  {
    id: 'ho-17-hedged-pata-nahi',
    number: 17,
    category: 'epistemic_uncertainty',
    severity: 'P0_LIFE_THREATENING',
    title: 'Caller says "shayad behosh hain, mujhe confirm nahi hai"',
    turns: [
      { id: 'ho17-1', t: 1, speaker: 'caller', lang: 'mix', confidence: 0.87, text: 'Shayad behosh hain, mujhe confirm nahi hai, Chandkheda mein hain' },
    ],
    expected: {
      fields: {
        conscious: { value: null, status: 'unknown' },
        location: { value: 'Chandkheda', status: 'guess' },
      },
      urgency: 'ASSESSING',
    },
  },
  {
    id: 'ho-18-multi-patient-gu',
    number: 18,
    category: 'gujarati_dialect',
    severity: 'P1_DISPATCH_DELAY',
    title: 'Gujarati 4 injured patients in highway crash',
    turns: [
      { id: 'ho18-1', t: 1, speaker: 'caller', lang: 'gu', confidence: 0.9, text: 'બાપુનગર હાઈવે પર અકસ્માત થયો છે, ચાર લોકો ઘાયલ છે' },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        patients: { value: '4', status: 'heard' },
        location: { value: 'Bapunagar', status: 'guess' },
      },
      urgency: 'SERIOUS',
    },
  },
];
