import { describe, expect, it } from 'vitest';
import { VoiceActivityDetector } from '../vad';

function synth(opts: { freqs: number[]; amps: number[]; noiseAmp?: number; zcrNoise?: number; ms?: number }): Float32Array {
  const sr = 16000;
  const n = Math.round(((opts.ms ?? 800) * sr) / 1000);
  const out = new Float32Array(n);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (let k = 0; k < opts.freqs.length; k++) s += opts.amps[k] * Math.sin(2 * Math.PI * opts.freqs[k] * t);
    if (opts.noiseAmp) s += opts.noiseAmp * Math.sin(2 * Math.PI * 95 * t);
    if (opts.zcrNoise) s += opts.zcrNoise * rand();
    out[i] = Math.max(-1, Math.min(1, s));
  }
  return out;
}

function runFrames(vad: VoiceActivityDetector, sig: Float32Array): number {
  let active = 0;
  for (let off = 0; off + 1600 <= sig.length; off += 1600) {
    if (vad.processFrame(sig.subarray(off, off + 1600)).vadActive) active++;
  }
  return active;
}

describe('VAD acoustic audit (AUD-03)', () => {
  it('preserves 130Hz male fundamental voice harmonics', () => {
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100 });
    const sig = synth({ freqs: [130, 260], amps: [0.14, 0.05] });
    expect(runFrames(vad, sig)).toBe(8);
  });

  it('detects quiet whispered speech with high ZCR', () => {
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100 });
    const sig = synth({ freqs: [1800, 2800], amps: [0.004, 0.003], zcrNoise: 0.011 });
    expect(runFrames(vad, sig)).toBe(8);
  });

  it('detects distressed crying / soft speech-band gasps', () => {
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100 });
    const sig = synth({ freqs: [520, 950], amps: [0.015, 0.01] });
    expect(runFrames(vad, sig)).toBe(8);
  });

  it('rejects pure low-frequency 95Hz/140Hz traffic rumble', () => {
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100 });
    const sig = synth({ freqs: [95, 140], amps: [0.09, 0.04] });
    expect(runFrames(vad, sig)).toBe(0);
  });
});
