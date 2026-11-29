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
  rec.onerror = (e: AnyRecognition) => {
    const msg =
      e.error === 'network'
        ? 'Browser speech service unreachable (Brave/Arc block it, or check internet). Use Chrome/Edge, Wispr Flow in the box, or set ELEVENLABS_API_KEY.'
        : e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'Microphone permission blocked. Allow mic access in the browser.'
          : e.error === 'no-speech'
            ? 'Did not hear anything. Try speaking again.'
            : `Mic error: ${e.error}`;
    h.onError?.(msg);
  };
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
