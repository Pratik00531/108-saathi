import type { Lang, Speaker } from '../engine/types';

export interface DemoLine {
  t: number;
  speaker: Speaker;
  text: string;
  lang: Lang;
  confidence: number;
}

export interface DemoCall {
  id: string;
  title: string;
  description: string;
  lines: DemoLine[];
}

/** Synthetic demo calls only. No real caller or patient data. */
export const DEMO_CALLS: DemoCall[] = [
  {
    id: 'hinglish-accident',
    title: 'Hinglish – road accident with bleeding',
    description: 'Code-mixed caller, heavy bleeding, landmark-style address, one noisy segment.',
    lines: [
      { t: 0, speaker: 'dispatcher', text: '108, aapki kya emergency hai?', lang: 'hi', confidence: 1 },
      { t: 3, speaker: 'caller', text: 'Bhaiya jaldi aao, accident ho gaya, mere papa bike se gir gaye', lang: 'mix', confidence: 0.92 },
      { t: 8, speaker: 'caller', text: 'Sar se bahut khoon nikal raha hai, ruk nahi raha', lang: 'hi', confidence: 0.9 },
      { t: 12, speaker: 'dispatcher', text: 'Aap kahan par hain?', lang: 'hi', confidence: 1 },
      { t: 14, speaker: 'caller', text: 'Narodaa mein, petrol pump ke peeche, Ram mandir wali gali', lang: 'mix', confidence: 0.85 },
      { t: 19, speaker: 'caller', text: '[unclear] … gaadi … log …', lang: 'mix', confidence: 0.35 },
      { t: 23, speaker: 'dispatcher', text: 'Kya woh baat kar rahe hain?', lang: 'hi', confidence: 1 },
      { t: 25, speaker: 'caller', text: 'Haan thoda bol rahe hai, aankh khol rahe hai', lang: 'hi', confidence: 0.88 },
      { t: 29, speaker: 'caller', text: 'Saans le rahe hain', lang: 'hi', confidence: 0.9 },
      { t: 32, speaker: 'caller', text: 'Mera number 9876543210 hai', lang: 'mix', confidence: 0.95 },
    ],
  },
  {
    id: 'gujarati-labour',
    title: 'Gujarati – labour pain at home',
    description: 'Gujarati-only caller, labour, negation ("લોહી નથી").',
    lines: [
      { t: 0, speaker: 'dispatcher', text: '108, શું ઇમરજન્સી છે?', lang: 'gu', confidence: 1 },
      { t: 3, speaker: 'caller', text: 'હેલો, મારી પત્નીને ડિલિવરીનો દુખાવો શરૂ થયો છે', lang: 'gu', confidence: 0.9 },
      { t: 8, speaker: 'caller', text: 'અમે નિકોલમાં છીએ, ગાયત્રી મંદિર પાસે', lang: 'gu', confidence: 0.87 },
      { t: 12, speaker: 'dispatcher', text: 'તે ભાનમાં છે?', lang: 'gu', confidence: 1 },
      { t: 14, speaker: 'caller', text: 'હા, તે ભાનમાં છે, વાત કરે છે', lang: 'gu', confidence: 0.9 },
      { t: 18, speaker: 'caller', text: 'શ્વાસ લે છે, પણ દુખાવો બહુ છે', lang: 'gu', confidence: 0.88 },
      { t: 22, speaker: 'caller', text: 'લોહી નથી', lang: 'gu', confidence: 0.86 },
    ],
  },
  {
    id: 'noisy-cardiac',
    title: 'Noisy – collapse, breathing changes mid-call',
    description: 'Background noise, conflicting incident, breathing changes from yes to no → CPR card after dispatcher review.',
    lines: [
      { t: 0, speaker: 'dispatcher', text: '108, emergency bataiye', lang: 'hi', confidence: 1 },
      { t: 3, speaker: 'caller', text: 'Hello! Mere dadaji ko seene mein dard ho raha tha', lang: 'mix', confidence: 0.8 },
      { t: 7, speaker: 'caller', text: '[unclear] … sab log … jaldi …', lang: 'mix', confidence: 0.3 },
      { t: 10, speaker: 'caller', text: 'Ab woh gir gaye, behosh ho gaye hain', lang: 'hi', confidence: 0.82 },
      { t: 14, speaker: 'caller', text: 'Bapunagar, char rasta ke paas, Shiv society', lang: 'mix', confidence: 0.8 },
      { t: 18, speaker: 'caller', text: 'Saans le rahe hain', lang: 'hi', confidence: 0.78 },
      { t: 24, speaker: 'caller', text: 'Nahi nahi, ab saans nahi le rahe!', lang: 'hi', confidence: 0.84 },
    ],
  },
];
