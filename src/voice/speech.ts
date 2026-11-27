/**
 * Thin wrapper over the browser Web Speech API (no keys needed; best in Chrome/Edge).
 * Production would replace this with the control room's call-audio stream + an Indic STT model.
 */
export type SpeechLang = 'hi-IN' | 'gu-IN' | 'en-IN';

export interface Recogniser {
  stop: () => void;
}

export interface RecogniserHandlers {
  onFinal: (text: string, confidence: number) => void;
  onInterim?: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecognition = any;

export function speechSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startRecogniser(lang: SpeechLang, continuous: boolean, h: RecogniserHandlers): Recogniser | null {
  const w = window as unknown as Record<string, AnyRecognition>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    h.onError?.('Speech recognition is not supported in this browser. Use Chrome or Edge, or play a demo call.');
    return null;
  }
  const rec: AnyRecognition = new Ctor();
  rec.lang = lang;
  rec.continuous = continuous;
  rec.interimResults = true;
  let stopped = false;

  rec.onresult = (e: AnyRecognition) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      const alt = r[0];
      if (r.isFinal) {
        // Some browsers report 0 when they don't know; treat that as "medium" confidence.
        const conf = typeof alt.confidence === 'number' && alt.confidence > 0 ? alt.confidence : 0.75;
        h.onFinal(alt.transcript.trim(), conf);
      } else {
        h.onInterim?.(alt.transcript);
      }
    }
  };
  rec.onerror = (e: AnyRecognition) => h.onError?.(`Mic error: ${e.error}`);
  rec.onend = () => {
    // Chrome stops continuous recognition after silence; restart until the user stops.
    if (continuous && !stopped) {
      try {
        rec.start();
        return;
      } catch {
        /* fall through */
      }
    }
    h.onEnd?.();
  };
  rec.start();
  return {
    stop: () => {
      stopped = true;
      rec.stop();
    },
  };
}

let activeAudio: HTMLAudioElement | null = null;

/** Play a pre-recorded realistic call clip, stopping any prior line cleanly. */
export function playAudioClip(url: string, fallbackText?: string, fallbackLang: 'hi' | 'gu' | 'en' | 'mix' = 'hi') {
  stopSpeaking();
  if (typeof Audio === 'undefined') {
    if (fallbackText) speak(fallbackText, fallbackLang);
    return;
  }
  const audio = new Audio(url);
  activeAudio = audio;
  audio.onended = () => {
    if (activeAudio === audio) activeAudio = null;
  };
  const playPromise = audio.play();
  if (playPromise && typeof playPromise.catch === 'function') {
    playPromise.catch(() => {
      if (fallbackText) speak(fallbackText, fallbackLang);
    });
  }
}

/** Optional: read demo lines aloud so the demo sounds like a call. */
export function speak(text: string, lang: 'hi' | 'gu' | 'en' | 'mix', rate = 1.05) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text.replace(/\[unclear\]/gi, ''));
  u.lang = lang === 'gu' ? 'gu-IN' : lang === 'en' ? 'en-IN' : 'hi-IN';
  u.rate = rate;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
