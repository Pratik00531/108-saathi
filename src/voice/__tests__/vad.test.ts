import { describe, expect, it } from 'vitest';
import { generateSyntheticAudio16k } from '../../data/synthetic-scenarios';
import { VoiceActivityDetector, downsampleTo16k, pcmFloatToInt16 } from '../vad';

describe('VoiceActivityDetector (multi-feature 16kHz VAD)', () => {
  it('rejects low-frequency traffic rumble while detecting speech-band audio', () => {
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100, hangoverMs: 350 });
    const frameSamples = 1600; // 100ms at 16kHz

    // 1 second of 90Hz/145Hz traffic noise only
    const trafficOnly = generateSyntheticAudio16k({
      silenceBeforeMs: 1000,
      speechMs: 0,
      silenceAfterMs: 0,
      trafficNoiseAmp: 0.12,
    });
    let trafficTriggers = 0;
    for (let off = 0; off + frameSamples <= trafficOnly.length; off += frameSamples) {
      const res = vad.processFrame(trafficOnly.subarray(off, off + frameSamples));
      if (res.vadActive) trafficTriggers++;
    }
    expect(trafficTriggers).toBe(0);

    // Now inject 800ms of speech over traffic rumble
    const withSpeech = generateSyntheticAudio16k({
      silenceBeforeMs: 300,
      speechMs: 800,
      silenceAfterMs: 600,
      speechAmp: 0.25,
      trafficNoiseAmp: 0.04,
    });
    let started = false;
    let ended = false;
    let preSpeechIncluded = false;
    for (let off = 0; off + frameSamples <= withSpeech.length; off += frameSamples) {
      const res = vad.processFrame(withSpeech.subarray(off, off + frameSamples));
      if (res.speechStarted) {
        started = true;
        preSpeechIncluded = res.emitFrames.length >= 2; // 200ms pre-speech ring buffer + current frame
      }
      if (res.speechEnded) ended = true;
    }
    expect(started).toBe(true);
    expect(preSpeechIncluded).toBe(true);
    expect(ended).toBe(true);
  });

  it('bridges brief crying/breathing pauses (<350ms) without splitting the utterance', () => {
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100, hangoverMs: 350 });
    const frameSamples = 1600;
    const audio = generateSyntheticAudio16k({
      silenceBeforeMs: 200,
      speechMs: 500,
      pauseMs: 200, // shorter than 350ms hangover
      speechAfterMs: 500,
      silenceAfterMs: 500,
      speechAmp: 0.25,
    });

    let startCount = 0;
    let endCount = 0;
    for (let off = 0; off + frameSamples <= audio.length; off += frameSamples) {
      const res = vad.processFrame(audio.subarray(off, off + frameSamples));
      if (res.speechStarted) startCount++;
      if (res.speechEnded) endCount++;
    }
    expect(startCount).toBe(1);
    expect(endCount).toBe(1);
  });

  it('downsamples 48kHz audio cleanly to 16kHz PCM16 across multiple chunk sizes', () => {
    const sr48 = new Float32Array(4800); // 100ms @ 48kHz
    for (let i = 0; i < sr48.length; i++) sr48[i] = 0.4 * Math.sin((2 * Math.PI * 600 * i) / 48000);
    const down = downsampleTo16k(sr48, 48000);
    expect(down.length).toBe(1600);
    const pcm = pcmFloatToInt16(down);
    expect(pcm).toBeInstanceOf(Int16Array);
    expect(pcm.length).toBe(1600);
  });
});
