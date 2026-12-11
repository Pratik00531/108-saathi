import type { FieldKey, Lang, Speaker, Urgency } from '../engine/types';

export interface SyntheticTurn {
  id: string;
  t: number;
  speaker: Speaker;
  lang: Lang;
  confidence: number;
  noiseLevel?: number;
  /** Progressive interim hypotheses emitted while the speaker is still talking. */
  interimChunks?: string[];
  text: string;
  simulateNetworkDropAfter?: boolean;
  simulateAsrFailure?: boolean;
}

export interface SyntheticScenario {
  id: string;
  number: number;
  title: string;
  category:
    | 'panicked_hindi'
    | 'gujarati'
    | 'trilingual_mix'
    | 'traffic_noise'
    | 'address_correction'
    | 'contradictory_breathing'
    | 'multiple_patients'
    | 'incomplete_info'
    | 'network_interruption'
    | 'asr_failure'
    | 'overlapping_speech'
    | 'similar_terms';
  turns: SyntheticTurn[];
  expected: {
    fields?: Partial<Record<FieldKey, { value: string | null; status?: 'heard' | 'guess' | 'conflict' | 'unknown' }>>;
    urgency?: Urgency;
    correctionCountMin?: number;
    requiresDispatcherVerify?: FieldKey[];
    forbiddenValues?: Partial<Record<FieldKey, string[]>>;
    mustPreserveManualWorkflow?: boolean;
  };
}

export const SYNTHETIC_SCENARIOS: SyntheticScenario[] = [
  {
    id: 'sc-01-panicked-hindi',
    number: 1,
    title: 'Panicked Hindi caller — highway motorcycle crash',
    category: 'panicked_hindi',
    turns: [
      {
        id: 's1-1',
        t: 1,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.89,
        interimChunks: ['भैया जल्दी आओ,', 'भैया जल्दी आओ, एक्सीडेंट हो गया,', 'भैया जल्दी आओ, एक्सीडेंट हो गया, मेरे पापा गिर गए'],
        text: 'भैया जल्दी आओ, एक्सीडेंट हो गया, मेरे पापा गिर गए, बहुत खून निकल रहा है',
      },
      {
        id: 's1-2',
        t: 6,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.86,
        interimChunks: ['वो बेहोश हैं,', 'वो बेहोश हैं, सांस नहीं ले रहे'],
        text: 'वो बेहोश हैं, सांस नहीं ले रहे, नरोडा चार रस्ता के पास',
      },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        bleeding: { value: 'heavy', status: 'heard' },
        conscious: { value: 'no', status: 'heard' },
        breathing: { value: 'no', status: 'heard' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'sc-02-gujarati',
    number: 2,
    title: 'Gujarati-speaking caller — elderly collapse at home',
    category: 'gujarati',
    turns: [
      {
        id: 's2-1',
        t: 1,
        speaker: 'caller',
        lang: 'gu',
        confidence: 0.91,
        interimChunks: ['હેલો, મારા દાદા', 'હેલો, મારા દાદા બેભાન થઈ ગયા છે,'],
        text: 'હેલો, મારા દાદા બેભાન થઈ ગયા છે, બોલતા નથી',
      },
      {
        id: 's2-2',
        t: 6,
        speaker: 'caller',
        lang: 'gu',
        confidence: 0.88,
        text: 'અમે બાપુનગરમાં છીએ, સ્વામિનારાયણ મંદિર પાસે, શ્વાસ લે છે, લોહી નથી',
      },
    ],
    expected: {
      fields: {
        conscious: { value: 'no', status: 'heard' },
        breathing: { value: 'yes', status: 'heard' },
        bleeding: { value: 'no', status: 'heard' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'sc-03-trilingual-mix',
    number: 3,
    title: 'Hindi-English-Gujarati code-mixed industrial burn & accident',
    category: 'trilingual_mix',
    turns: [
      {
        id: 's3-1',
        t: 1,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.87,
        interimChunks: ['Odhav GIDC mein', 'Odhav GIDC mein factory ma aag lagi chhe,'],
        text: 'Odhav GIDC mein factory ma aag lagi chhe, jaldi ambulance bhejo',
      },
      {
        id: 's3-2',
        t: 6,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.85,
        text: 'Do log jal gaye hain, ek conscious hai pan breathing mein problem chhe',
      },
    ],
    expected: {
      fields: {
        incident: { value: 'burn', status: 'heard' },
        patients: { value: '2', status: 'heard' },
        conscious: { value: 'yes', status: 'heard' },
      },
      urgency: 'SERIOUS',
    },
  },
  {
    id: 'sc-04-traffic-noise',
    number: 4,
    title: 'Traffic and background noise — low-confidence gating',
    category: 'traffic_noise',
    turns: [
      {
        id: 's4-1',
        t: 1,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.34,
        noiseLevel: 0.25,
        text: '[unclear] … behosh … bahut khoon … Maninagar …',
      },
      {
        id: 's4-2',
        t: 5,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.84,
        noiseLevel: 0.08,
        text: 'Hello! Nikol char rasta par accident ho gaya hai, ek aadmi ko chot lagi hai',
      },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        bleeding: { value: null, status: 'unknown' },
        conscious: { value: null, status: 'unknown' },
      },
      urgency: 'SERIOUS',
      forbiddenValues: { location: ['Maninagar'] },
    },
  },
  {
    id: 'sc-05-address-correction',
    number: 5,
    title: 'Caller correcting an address mid-sentence (Maninagar -> Isanpur)',
    category: 'address_correction',
    turns: [
      {
        id: 's5-1',
        t: 1,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.92,
        interimChunks: ['Hum Maninagar mein hain...', 'Hum Maninagar mein hain... sorry, actually Isanpur mein hain'],
        text: 'Hum Maninagar mein hain... sorry, actually Isanpur mein hain.',
      },
    ],
    expected: {
      fields: {
        location: { value: 'Isanpur', status: 'guess' },
      },
      correctionCountMin: 1,
      requiresDispatcherVerify: ['location'],
    },
  },
  {
    id: 'sc-06-contradictory-breathing',
    number: 6,
    title: 'Contradictory / uncertain breathing retracted inline',
    category: 'contradictory_breathing',
    turns: [
      {
        id: 's6-1',
        t: 1,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.9,
        interimChunks: ['Mere papa saans le rahe hain...', 'Mere papa saans le rahe hain... nahi, mujhe pata nahi chal raha'],
        text: 'Mere papa saans le rahe hain... nahi, mujhe pata nahi chal raha.',
      },
    ],
    expected: {
      fields: {
        breathing: { value: null, status: 'unknown' },
      },
      urgency: 'ASSESSING',
      correctionCountMin: 1,
      requiresDispatcherVerify: ['breathing'],
      forbiddenValues: { breathing: ['yes'] },
    },
  },
  {
    id: 'sc-07-multiple-patients',
    number: 7,
    title: 'Multiple patients with escalating headcount',
    category: 'multiple_patients',
    turns: [
      {
        id: 's7-1',
        t: 1,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.91,
        text: 'Bopal ring road par gaadi ne maar diya, teen log ghayal hain',
      },
      {
        id: 's7-2',
        t: 6,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.89,
        text: 'Ek ko bahut khoon nikal raha hai, do hosh mein hain',
      },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        patients: { value: '3', status: 'heard' },
        bleeding: { value: 'heavy', status: 'heard' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'sc-08-incomplete-info',
    number: 8,
    title: 'Caller provides incomplete hedged information',
    category: 'incomplete_info',
    turns: [
      {
        id: 's8-1',
        t: 1,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.86,
        text: 'Jaldi aao, shayad papa gir gaye hain, mujhe samajh nahi aa raha',
      },
    ],
    expected: {
      fields: {
        incident: { value: 'fall', status: 'guess' },
        breathing: { value: null, status: 'unknown' },
        location: { value: null, status: 'unknown' },
      },
      urgency: 'ASSESSING',
    },
  },
  {
    id: 'sc-09-network-interruption',
    number: 9,
    title: 'Network interruption mid-call with WebSocket reconnect',
    category: 'network_interruption',
    turns: [
      {
        id: 's9-1',
        t: 1,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.9,
        text: 'Vastral mein accident ho gaya hai',
        simulateNetworkDropAfter: true,
      },
      {
        id: 's9-2',
        t: 5,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.91,
        text: 'Ek aadmi behosh hai, mera number 9876501234 hai',
      },
    ],
    expected: {
      fields: {
        incident: { value: 'accident', status: 'heard' },
        conscious: { value: 'no', status: 'heard' },
        callback: { value: '9876501234', status: 'heard' },
      },
      urgency: 'CRITICAL',
    },
  },
  {
    id: 'sc-10-asr-failure',
    number: 10,
    title: 'Speech recognition failure — fallback & manual workflow unblocked',
    category: 'asr_failure',
    turns: [
      {
        id: 's10-1',
        t: 1,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.9,
        text: 'Sarkhej highway par accident',
        simulateAsrFailure: true,
      },
    ],
    expected: {
      urgency: 'ASSESSING',
      mustPreserveManualWorkflow: true,
    },
  },
  {
    id: 'sc-11-overlapping-speech',
    number: 11,
    title: 'Overlapping caller and dispatcher speech — dual-channel separation',
    category: 'overlapping_speech',
    turns: [
      {
        id: 's11-1',
        t: 1,
        speaker: 'dispatcher',
        lang: 'hi',
        confidence: 1,
        text: 'Kya woh behosh hain ya saans nahi le rahe?',
      },
      {
        id: 's11-2',
        t: 1.4,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.91,
        text: 'Nahi, woh hosh mein hain aur saans le rahe hain, bas pair mein khoon hai',
      },
    ],
    expected: {
      fields: {
        conscious: { value: 'yes', status: 'heard' },
        breathing: { value: 'yes', status: 'heard' },
        bleeding: { value: 'yes', status: 'heard' },
      },
      urgency: 'SERIOUS',
    },
  },
  {
    id: 'sc-12-similar-terms',
    number: 12,
    title: 'Similar-sounding medical terms and landmarks (gastric vs cardiac, Naroda vs Naranpura)',
    category: 'similar_terms',
    turns: [
      {
        id: 's12-1',
        t: 1,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.89,
        text: 'Pet mein gas aur gastric pain hai, chest pain nahi hai, bas coughing ho rahi hai',
      },
      {
        id: 's12-2',
        t: 5,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.87,
        text: 'Naranpura petrol pump ke paas hain, conscious hain, saans le rahe hain, khoon nahi hai',
      },
    ],
    expected: {
      fields: {
        conscious: { value: 'yes', status: 'heard' },
        breathing: { value: 'yes', status: 'heard' },
        bleeding: { value: 'no', status: 'heard' },
      },
      forbiddenValues: {
        incident: ['cardiac', 'choking'],
        location: ['Naroda'],
      },
      urgency: 'STABLE',
    },
  },
];

/**
 * Generates deterministic 16kHz synthetic Float32 PCM audio for VAD and chunk-size tests:
 *  - low-frequency traffic rumble (<200 Hz)
 *  - speech-band multi-harmonic signal (450 Hz + 1100 Hz + 1900 Hz)
 *  - optional crying/breathing micro-pauses
 */
export function generateSyntheticAudio16k(opts: {
  silenceBeforeMs?: number;
  speechMs: number;
  pauseMs?: number;
  speechAfterMs?: number;
  silenceAfterMs?: number;
  speechAmp?: number;
  trafficNoiseAmp?: number;
}): Float32Array {
  const sr = 16000;
  const nBefore = Math.round(((opts.silenceBeforeMs ?? 300) * sr) / 1000);
  const nSpeech1 = Math.round((opts.speechMs * sr) / 1000);
  const nPause = Math.round(((opts.pauseMs ?? 0) * sr) / 1000);
  const nSpeech2 = Math.round(((opts.speechAfterMs ?? 0) * sr) / 1000);
  const nAfter = Math.round(((opts.silenceAfterMs ?? 500) * sr) / 1000);
  const total = nBefore + nSpeech1 + nPause + nSpeech2 + nAfter;
  const out = new Float32Array(total);
  const sAmp = opts.speechAmp ?? 0.25;
  const nAmp = opts.trafficNoiseAmp ?? 0.01;

  for (let i = 0; i < total; i++) {
    const t = i / sr;
    // Low-frequency traffic rumble (90 Hz + 145 Hz) + slight deterministic jitter
    let sample = nAmp * (0.7 * Math.sin(2 * Math.PI * 90 * t) + 0.3 * Math.sin(2 * Math.PI * 145 * t));
    const inS1 = i >= nBefore && i < nBefore + nSpeech1;
    const inS2 = nSpeech2 > 0 && i >= nBefore + nSpeech1 + nPause && i < nBefore + nSpeech1 + nPause + nSpeech2;
    if (inS1 || inS2) {
      sample +=
        sAmp *
        (0.5 * Math.sin(2 * Math.PI * 450 * t) +
          0.35 * Math.sin(2 * Math.PI * 1100 * t) +
          0.15 * Math.sin(2 * Math.PI * 1950 * t));
    }
    out[i] = Math.max(-1, Math.min(1, sample));
  }
  return out;
}
