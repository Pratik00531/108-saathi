/**
 * Plays the recorded demo-call voices (public/audio/<call>/<line>.mp3).
 * Caller lines go through a telephone band-pass (300–3400 Hz) and optional
 * background noise, so they sound like a real phone line. The call taker's
 * voice stays clean, as heard on a headset.
 */
export interface AudioManifest {
  generatedWith: string;
  voices: Record<string, { name: string; role: string }>;
  calls: Record<string, (string | null)[]>;
}

let manifestPromise: Promise<AudioManifest | null> | null = null;

export function loadManifest(): Promise<AudioManifest | null> {
  if (!manifestPromise) {
    manifestPromise = fetch('/audio/manifest.json')
      .then((r) => (r.ok ? (r.json() as Promise<AudioManifest>) : null))
      .catch(() => null);
  }
  return manifestPromise;
}

export class CallAudio {
  private ctx: AudioContext;
  private current: AudioBufferSourceNode | null = null;
  private noiseSrc: AudioBufferSourceNode | null = null;
  private cache = new Map<string, Promise<AudioBuffer>>();
  private stopped = false;

  constructor() {
    this.ctx = new AudioContext();
  }

  preload(urls: string[]) {
    urls.forEach((u) => this.buffer(u));
  }

  private buffer(url: string): Promise<AudioBuffer> {
    let p = this.cache.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`Missing audio ${url}`);
          return r.arrayBuffer();
        })
        .then((b) => this.ctx.decodeAudioData(b));
      this.cache.set(url, p);
    }
    return p;
  }

  private noiseBuffer(): AudioBuffer {
    // Brown-ish noise: sounds like street / room hum rather than hiss.
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    return buf;
  }

  /** Plays one line. Resolves when it ends (or immediately if stopped). */
  async play(url: string, opts: { phone: boolean; noise: number; onStart?: (seconds: number) => void }): Promise<void> {
    if (this.stopped) return;
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const buf = await this.buffer(url);
    if (this.stopped) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    let node: AudioNode = src;

    if (opts.phone) {
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 300;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3400;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.ratio.value = 4;
      node.connect(hp);
      hp.connect(lp);
      lp.connect(comp);
      node = comp;
    }
    const gain = this.ctx.createGain();
    gain.gain.value = opts.phone ? 1.1 : 0.95;
    node.connect(gain);
    gain.connect(this.ctx.destination);

    if (opts.noise > 0) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer();
      n.loop = true;
      const ng = this.ctx.createGain();
      ng.gain.value = opts.noise;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'lowpass';
      nf.frequency.value = 2500;
      n.connect(nf);
      nf.connect(ng);
      ng.connect(this.ctx.destination);
      n.start();
      this.noiseSrc = n;
    }

    this.current = src;
    await new Promise<void>((resolve) => {
      src.onended = () => resolve();
      src.start();
      opts.onStart?.(buf.duration);
    });
    this.noiseSrc?.stop();
    this.noiseSrc = null;
    this.current = null;
  }

  stop() {
    this.stopped = true;
    try {
      this.current?.stop();
      this.noiseSrc?.stop();
    } catch {
      /* already stopped */
    }
    this.ctx.close().catch(() => undefined);
  }
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const TTS_LANG: Record<string, string> = { hi: 'hi-IN', gu: 'gu-IN', en: 'en-IN', mix: 'hi-IN' };

/** Speaks a demo line with the browser voice when no recording exists. Never blocks longer than the caption time + 6 s. */
export function speakWithBrowser(line: { speak?: string; text: string; lang: string; speaker: string }, captionSec: number): Promise<void> {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return wait(captionSec * 1000).then(() => undefined);
  const text = (line.speak || line.text).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return wait(captionSec * 1000).then(() => undefined);
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const u = new SpeechSynthesisUtterance(text);
    u.lang = TTS_LANG[line.lang] ?? 'hi-IN';
    u.rate = line.speaker === 'caller' ? 1.08 : 0.98;
    u.pitch = line.speaker === 'caller' ? 1.1 : 0.95;
    u.onend = done;
    u.onerror = done;
    window.setTimeout(done, (captionSec + 6) * 1000);
    synth.speak(u);
  });
}
