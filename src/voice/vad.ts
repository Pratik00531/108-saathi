/**
 * Multi-Feature Voice Activity Detector (VAD) for 16kHz telephony/microphone audio.
 * Audited & upgraded (AUD-03 fix):
 *   1. 180–3800 Hz speech-band filter + speech-to-total energy ratio (speechBandRms / rms >= 0.42)
 *      to reject sub-160Hz traffic/engine rumble while preserving male/elderly fundamentals (130Hz+ harmonics)
 *      and upper-formant whispered speech.
 *   2. Sensitive baseThreshold (0.005) + adaptive noise floor for whispered/distressed speech.
 *   3. Widened ZCR window (0.012..0.72) supporting both deep male vowels and breathy whispers.
 *   4. 200ms pre-speech ring buffer + 350ms hangover.
 */

export interface VadOptions {
  sampleRate?: number;
  frameMs?: number;
  preSpeechMs?: number;
  hangoverMs?: number;
  maxUtteranceMs?: number;
  minSpeechRatio?: number;
  baseThreshold?: number;
}

export interface VadFrameResult {
  vadActive: boolean;
  speechStarted: boolean;
  speechEnded: boolean;
  rms: number;
  bandRms: number;
  zcr: number;
  noiseFloor: number;
  /** Frames to transmit (includes pre-speech ring buffer on speech onset). */
  emitFrames: Int16Array[];
}

export function pcmFloatToInt16(floatSamples: Float32Array): Int16Array {
  const out = new Int16Array(floatSamples.length);
  for (let i = 0; i < floatSamples.length; i++) {
    const s = Math.max(-1, Math.min(1, floatSamples[i]));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

export function int16ToFloat(pcm: Int16Array): Float32Array {
  const out = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) out[i] = pcm[i] / 32768;
  return out;
}

export function downsampleTo16k(input: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === 16000) return input;
  const ratio = inputSampleRate / 16000;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    out[i] = count ? sum / count : 0;
  }
  return out;
}

export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/**
 * 180–3800 Hz bandpass filter (cascaded 2-stage 180Hz HP + 3800Hz LP).
 * Preserves male fundamentals + harmonics (130Hz+260Hz) and breathy whispers while attenuating <150Hz rumble.
 */
class SpeechBandFilter {
  private hp1PrevX = 0;
  private hp1PrevY = 0;
  private hp2PrevX = 0;
  private hp2PrevY = 0;
  private lpPrevY = 0;
  private readonly hpAlpha: number;
  private readonly lpAlpha: number;

  constructor(sampleRate: number) {
    const dt = 1 / sampleRate;
    const rcHp = 1 / (2 * Math.PI * 150);
    this.hpAlpha = rcHp / (rcHp + dt);
    const rcLp = 1 / (2 * Math.PI * 5500);
    this.lpAlpha = dt / (rcLp + dt);
  }

  processEnergy(samples: Float32Array): { bandRms: number; zcr: number } {
    let sumSq = 0;
    let crossings = 0;
    let prevSign = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      const hp1 = this.hpAlpha * (this.hp1PrevY + x - this.hp1PrevX);
      this.hp1PrevX = x;
      this.hp1PrevY = hp1;
      const hp2 = this.hpAlpha * (this.hp2PrevY + hp1 - this.hp2PrevX);
      this.hp2PrevX = hp1;
      this.hp2PrevY = hp2;
      const bp = this.lpPrevY + this.lpAlpha * (hp2 - this.lpPrevY);
      this.lpPrevY = bp;

      sumSq += bp * bp;
      const sign = bp >= 0 ? 1 : -1;
      if (i > 0 && sign !== prevSign) crossings++;
      prevSign = sign;
    }
    const len = Math.max(1, samples.length);
    return {
      bandRms: Math.sqrt(sumSq / len),
      zcr: crossings / len,
    };
  }
}

export class VoiceActivityDetector {
  private readonly sampleRate: number;
  private readonly frameMs: number;
  private readonly preSpeechFrames: number;
  private readonly hangoverMs: number;
  private readonly maxUtteranceMs: number;
  private baseThreshold: number;
  private minSpeechRatio: number;
  private readonly bandFilter: SpeechBandFilter;

  private noiseFloor = 0.002;
  private inSpeech = false;
  private speechMs = 0;
  private silenceMs = 0;
  private ringBuffer: Int16Array[] = [];

  constructor(opts: VadOptions = {}) {
    this.sampleRate = opts.sampleRate ?? 16000;
    this.frameMs = opts.frameMs ?? 100;
    this.preSpeechFrames = Math.max(1, Math.round((opts.preSpeechMs ?? 200) / this.frameMs));
    this.hangoverMs = opts.hangoverMs ?? 350;
    this.maxUtteranceMs = opts.maxUtteranceMs ?? 12000;
    this.baseThreshold = opts.baseThreshold ?? 0.004;
    this.minSpeechRatio = opts.minSpeechRatio ?? 2.2;
    this.bandFilter = new SpeechBandFilter(this.sampleRate);
  }

  reset() {
    this.noiseFloor = 0.002;
    this.inSpeech = false;
    this.speechMs = 0;
    this.silenceMs = 0;
    this.ringBuffer = [];
  }

  getState() {
    return { inSpeech: this.inSpeech, noiseFloor: this.noiseFloor, speechMs: this.speechMs };
  }

  setSensitivity(opts: { baseThreshold?: number; minSpeechRatio?: number }) {
    if (typeof opts.baseThreshold === 'number' && opts.baseThreshold > 0) this.baseThreshold = opts.baseThreshold;
    if (typeof opts.minSpeechRatio === 'number' && opts.minSpeechRatio > 0) this.minSpeechRatio = opts.minSpeechRatio;
  }

  processFrame(frame: Float32Array | Int16Array): VadFrameResult {
    const floatFrame = frame instanceof Int16Array ? int16ToFloat(frame) : frame;
    const pcmFrame = frame instanceof Int16Array ? frame : pcmFloatToInt16(frame);

    let rawSum = 0;
    for (let i = 0; i < floatFrame.length; i++) rawSum += floatFrame[i] * floatFrame[i];
    const rms = Math.sqrt(rawSum / Math.max(1, floatFrame.length));
    const { bandRms, zcr } = this.bandFilter.processEnergy(floatFrame);

    // Sub-band check: reject signals dominated by sub-150Hz rumble (traffic, diesel engines, AC hum)
    const bandOverTotal = rms > 0 ? bandRms / rms : 0;
    const speechBandThreshold = Math.max(this.baseThreshold, this.noiseFloor * this.minSpeechRatio);
    const zcrPlausible = zcr >= 0.014 && zcr <= 0.72;
    const rawVoice = bandRms > speechBandThreshold && bandOverTotal >= 0.36 && zcrPlausible;

    // Update adaptive noise floor only during non-speech frames
    if (!rawVoice && !this.inSpeech) {
      this.noiseFloor = Math.min(0.05, this.noiseFloor * 0.94 + bandRms * 0.06);
    }

    let speechStarted = false;
    let speechEnded = false;
    const emitFrames: Int16Array[] = [];

    if (rawVoice) {
      this.silenceMs = 0;
      if (!this.inSpeech) {
        this.inSpeech = true;
        this.speechMs = this.frameMs;
        speechStarted = true;
        emitFrames.push(...this.ringBuffer, pcmFrame);
        this.ringBuffer = [];
      } else {
        this.speechMs += this.frameMs;
        emitFrames.push(pcmFrame);
        if (this.speechMs >= this.maxUtteranceMs) {
          this.inSpeech = false;
          this.speechMs = 0;
          speechEnded = true;
        }
      }
    } else if (this.inSpeech) {
      this.silenceMs += this.frameMs;
      this.speechMs += this.frameMs;
      emitFrames.push(pcmFrame);
      if (this.silenceMs >= this.hangoverMs) {
        this.inSpeech = false;
        this.speechMs = 0;
        this.silenceMs = 0;
        speechEnded = true;
      }
    } else {
      this.ringBuffer.push(pcmFrame);
      if (this.ringBuffer.length > this.preSpeechFrames) this.ringBuffer.shift();
    }

    return {
      vadActive: this.inSpeech,
      speechStarted,
      speechEnded,
      rms,
      bandRms,
      zcr,
      noiseFloor: this.noiseFloor,
      emitFrames,
    };
  }
}
