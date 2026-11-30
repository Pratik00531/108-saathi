import type { Lang } from '../engine/types';

/**
 * Real speech-to-text through the server (/api/transcribe → ElevenLabs Scribe).
 * The key never reaches the browser. If the server has no key, callers fall back
 * to the browser engine (Web Speech API).
 */
export interface EngineResult {
  text: string;
  lang: Lang;
  confidence: number;
  engine: string;
}

/** Romanised Hindi words that tell Hinglish apart from English when both use Latin letters. */
const HINGLISH = /\b(hai|hain|nahi|nahin|kya|mera|meri|mere|aap|bhaiya|jaldi|raha|rahe|rahi|gaya|gaye|ho|ko|ki|ka|ke|mein|se|saans|khoon|behosh|wala|wali|abhi|kahan|haan)\b/gi;

/** Gujarati words that engines often write in Devanagari or Roman when the accent sounds Hindi. */
const GUJARATI_WORDS = /(^|\s)(छे|छो|छीए|छिये|नथी|अमे|तमे|शुं|मारी|मारा|पासे|भानमा|लोई)(?=[\s.,!?।]|$)|\b(chhe|chhiye|nathi|ame|tame|shu|pase)\b/gi;

/** Decides the line's language from the engine's code and the text it returned. */
export function toLang(code: string, text: string): Lang {
  const hasDeva = /[\u0900-\u097F]/.test(text);
  const hasGuj = /[\u0A80-\u0AFF]/.test(text);
  const latinWords = text.match(/[a-z]{2,}/gi) || [];
  const hindiInLatin = (text.match(HINGLISH) || []).length;
  if (hasGuj) return latinWords.length ? 'mix' : 'gu';
  const gujWords = (text.match(GUJARATI_WORDS) || []).length;
  if (gujWords >= 1 && (hasDeva || latinWords.length) && gujWords / Math.max(text.split(/\s+/).length, 1) >= 0.15) return 'gu';
  if (hasDeva) return latinWords.length ? 'mix' : 'hi';
  if (latinWords.length && hindiInLatin / latinWords.length >= 0.2) return 'mix';
  if (/^gu/.test(code)) return 'gu';
  if (/^hi/.test(code)) return 'hi';
  return 'en';
}

/** prior = the language the caller has been speaking; only used if the engine is unsure. */
export async function transcribeAudio(audio: Blob, prior?: Lang): Promise<EngineResult> {
  const p = prior === 'gu' ? 'gu' : prior === 'en' ? 'en' : prior ? 'hi' : '';
  const q = p ? `?prior=${p}` : '';
  const r = await fetch(`/api/transcribe${q}`, { method: 'POST', body: audio, headers: { 'Content-Type': audio.type || 'audio/webm' } });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || `Speech engine error ${r.status}`);
  return { text: d.text, lang: toLang(d.language, d.text), confidence: d.confidence, engine: d.engine };
}

/**
 * Listens to the microphone and cuts it into utterances: recording starts when
 * the caller's voice rises above the room level and stops after a short silence.
 * Each utterance is handed over as an audio Blob for transcription.
 */
export interface UtteranceHandlers {
  onSpeaking: (speaking: boolean) => void;
  onUtterance: (audio: Blob) => void;
  onError: (message: string) => void;
}

export async function startUtteranceRecorder(h: UtteranceHandlers): Promise<{ stop: () => void } | null> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    h.onError('Microphone blocked. Allow microphone access in the browser to take a live call.');
    return null;
  }
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(analyser);
  const data = new Float32Array(analyser.fftSize);

  let floor = 0.01; // adapts to room noise
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let startedAt = 0;
  let lastVoice = 0;
  let stopped = false;

  const begin = () => {
    chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const long = Date.now() - startedAt > 500;
      if (long && chunks.length) h.onUtterance(new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }));
    };
    recorder.start(250);
    startedAt = Date.now();
    h.onSpeaking(true);
  };
  const end = () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
    h.onSpeaking(false);
  };

  const tick = () => {
    if (stopped) return;
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    const rms = Math.sqrt(sum / data.length);
    const now = Date.now();
    const voice = rms > Math.max(0.02, floor * 3);
    if (!voice) floor = floor * 0.98 + rms * 0.02;
    if (voice) {
      lastVoice = now;
      if (!recorder) begin();
    } else if (recorder && now - lastVoice > 900) {
      end();
    } else if (recorder && now - startedAt > 15000) {
      end(); // keep utterances short so text appears while the caller keeps talking
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  return {
    stop: () => {
      stopped = true;
      end();
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => undefined);
    },
  };
}
