// Real voice round trip, frozen: ElevenLabs v3 actors spoke 41 off-script lines (Hindi, Gujarati, Hinglish,
// English; panicked, crying, shouting), each in 3 conditions (clean, 8 kHz phone + noise, harsh noise).
// `heard` is exactly what ElevenLabs Scribe returned through our /api/transcribe. The engine must read it right.
// "tuned" lines were used to fix rules; "heldout" lines were written after the fixes (first blind run: 72-83% fields).
import { describe, expect, it } from 'vitest';
import cases from './voice-roundtrip.json';
import { caseReducer, initialCase, type CaseAction } from '../engine/caseState';
import { computeAskNext } from '../engine/decisions';
import type { FieldKey } from '../engine/types';

describe('voice round trip (real STT transcripts)', () => {
  for (const c of cases as unknown as { id: string; set: string; heard: string; confidence: number; expect: Record<string, string>; mustNot: Record<string, string> }[]) {
    it(`${c.set} ${c.id}: ${c.heard.slice(0, 50)}`, () => {
      const s = caseReducer(initialCase(0), { type: 'ADD_LINE', line: { id: 'l0', t: 3, speaker: 'caller', text: c.heard, lang: 'mix', confidence: c.confidence } } as CaseAction);
      for (const [k, v] of Object.entries(c.expect) as [FieldKey, string][]) expect(s.fields[k].value, k).toBe(v);
      for (const [k, v] of Object.entries(c.mustNot) as [FieldKey, string][]) {
        if (s.fields[k].value !== v) continue;
        expect(s.fields[k].status).toBe('conflict');
        expect(computeAskNext(s)?.field).toBe(k);
      }
    });
  }
});
