import type { Lang, Speaker } from '../engine/types';

export interface DemoLine {
  t: number;
  speaker: Speaker;
  text: string;
  lang: Lang;
  confidence: number;
  audio?: string;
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
      { t: 0, speaker: 'dispatcher', text: '108, aapki kya emergency hai?', lang: 'hi', confidence: 1, audio: '/audio/hinglish-accident/00.mp3' },
      { t: 4.1, speaker: 'caller', text: 'Bhaiya jaldi aao, accident ho gaya, mere papa bike se gir gaye', lang: 'mix', confidence: 0.92, audio: '/audio/hinglish-accident/01.mp3' },
      { t: 9.0, speaker: 'caller', text: 'Sar se bahut khoon nikal raha hai, ruk nahi raha', lang: 'hi', confidence: 0.9, audio: '/audio/hinglish-accident/02.mp3' },
      { t: 12.8, speaker: 'dispatcher', text: 'Aap kahan par hain?', lang: 'hi', confidence: 1, audio: '/audio/hinglish-accident/03.mp3' },
      { t: 15.0, speaker: 'caller', text: 'Narodaa mein, petrol pump ke peeche, Ram mandir wali gali', lang: 'mix', confidence: 0.85, audio: '/audio/hinglish-accident/04.mp3' },
      { t: 19.6, speaker: 'caller', text: '[unclear] … gaadi … log …', lang: 'mix', confidence: 0.35, audio: '/audio/hinglish-accident/05.mp3' },
      { t: 23.7, speaker: 'dispatcher', text: 'Kya woh baat kar rahe hain?', lang: 'hi', confidence: 1, audio: '/audio/hinglish-accident/06.mp3' },
      { t: 26.2, speaker: 'caller', text: 'Haan thoda bol rahe hai, aankh khol rahe hai', lang: 'hi', confidence: 0.88, audio: '/audio/hinglish-accident/07.mp3' },
      { t: 30.6, speaker: 'caller', text: 'Saans le rahe hain', lang: 'hi', confidence: 0.9, audio: '/audio/hinglish-accident/08.mp3' },
      { t: 33.4, speaker: 'caller', text: 'Mera number 9876543210 hai', lang: 'mix', confidence: 0.95, audio: '/audio/hinglish-accident/09.mp3' },
    ],
  },
  {
    id: 'gujarati-labour',
    title: 'Gujarati – labour pain at home',
    description: 'Gujarati-only caller, labour, negation ("લોહી નથી").',
    lines: [
      { t: 0, speaker: 'dispatcher', text: '108, શું ઇમરજન્સી છે?', lang: 'gu', confidence: 1, audio: '/audio/gujarati-labour/00.mp3' },
      { t: 5.2, speaker: 'caller', text: 'હેલો, મારી પત્નીને ડિલિવરીનો દુખાવો શરૂ થયો છે', lang: 'gu', confidence: 0.9, audio: '/audio/gujarati-labour/01.mp3' },
      { t: 10.1, speaker: 'caller', text: 'અમે નિકોલમાં છીએ, ગાયત્રી મંદિર પાસે', lang: 'gu', confidence: 0.87, audio: '/audio/gujarati-labour/02.mp3' },
      { t: 14.1, speaker: 'dispatcher', text: 'તે ભાનમાં છે?', lang: 'gu', confidence: 1, audio: '/audio/gujarati-labour/03.mp3' },
      { t: 16.3, speaker: 'caller', text: 'હા, તે ભાનમાં છે, વાત કરે છે', lang: 'gu', confidence: 0.9, audio: '/audio/gujarati-labour/04.mp3' },
      { t: 20.3, speaker: 'caller', text: 'શ્વાસ લે છે, પણ દુખાવો બહુ છે', lang: 'gu', confidence: 0.88, audio: '/audio/gujarati-labour/05.mp3' },
      { t: 24.0, speaker: 'caller', text: 'લોહી નથી', lang: 'gu', confidence: 0.86, audio: '/audio/gujarati-labour/06.mp3' },
    ],
  },
  {
    id: 'noisy-cardiac',
    title: 'Noisy – collapse, breathing changes mid-call',
    description: 'Background noise, conflicting incident, breathing changes from yes to no → CPR card after dispatcher review.',
    lines: [
      { t: 0, speaker: 'dispatcher', text: '108, emergency bataiye', lang: 'hi', confidence: 1, audio: '/audio/noisy-cardiac/00.mp3' },
      { t: 3.7, speaker: 'caller', text: 'Hello! Mere dadaji ko seene mein dard ho raha tha', lang: 'mix', confidence: 0.8, audio: '/audio/noisy-cardiac/01.mp3' },
      { t: 8.4, speaker: 'caller', text: '[unclear] … sab log … jaldi …', lang: 'mix', confidence: 0.3, audio: '/audio/noisy-cardiac/02.mp3' },
      { t: 12.8, speaker: 'caller', text: 'Ab woh gir gaye, behosh ho gaye hain', lang: 'hi', confidence: 0.82, audio: '/audio/noisy-cardiac/03.mp3' },
      { t: 16.3, speaker: 'caller', text: 'Bapunagar, char rasta ke paas, Shiv society', lang: 'mix', confidence: 0.8, audio: '/audio/noisy-cardiac/04.mp3' },
      { t: 20.4, speaker: 'caller', text: 'Saans le rahe hain', lang: 'hi', confidence: 0.78, audio: '/audio/noisy-cardiac/05.mp3' },
      { t: 24.0, speaker: 'caller', text: 'Nahi nahi, ab saans nahi le rahe!', lang: 'hi', confidence: 0.84, audio: '/audio/noisy-cardiac/06.mp3' },
    ],
  },
];
