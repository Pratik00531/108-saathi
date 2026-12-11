import { describe, expect, it, vi } from 'vitest';
import libraryJson from '../../data/protocol-library.json';
import { caseReducer, initialCase, usable, type CaseState } from '../caseState';
import { computeUrgency, matchProtocols } from '../decisions';
import { StreamingIntelligenceSession } from '../streamingPipeline';
import type { ProtocolCard } from '../types';

const LIBRARY = libraryJson as ProtocolCard[];

describe('Audit safety invariants (AUD-01, AUD-05, AUD-06)', () => {
  it('AUD-01: interim hypotheses never become usable, never drive urgency, and never trigger protocols', () => {
    let state = initialCase(0);
    const session = new StreamingIntelligenceSession({
      dispatch: (a) => {
        state = caseReducer(state, a);
      },
      getState: () => state,
    });

    session.handleInterim({
      utteranceId: 'utt-interim-1',
      speaker: 'caller',
      text: 'Mere papa behosh hain, bahut khoon nikal raha hai,',
      lang: 'hi',
      confidence: 0.95,
      sourceType: 'live_microphone',
    });

    // Provisional values may appear on the card as 'guess' for situational awareness,
    // but must NEVER be marked 'heard' or usable() before final ASR commit.
    expect(state.fields.conscious.value).toBe('no');
    expect(state.fields.conscious.status).toBe('guess');
    expect(usable(state.fields.conscious)).toBeNull();
    expect(usable(state.fields.bleeding)).toBeNull();
    expect(computeUrgency(state.fields).level).toBe('ASSESSING');
    expect(matchProtocols(state.fields, LIBRARY, state.rejectedProtocols)).toEqual([]);
  });

  it('AUD-01: interim-to-final ASR revision reconciles cleanly without false conflict', async () => {
    let state = initialCase(0);
    const session = new StreamingIntelligenceSession({
      dispatch: (a) => {
        state = caseReducer(state, a);
      },
      getState: () => state,
    });

    session.handleInterim({
      utteranceId: 'utt-rev-1',
      speaker: 'caller',
      text: 'Mere papa behosh hain, saans le rahe hain,',
      lang: 'hi',
      confidence: 0.9,
    });
    expect(state.fields.breathing.value).toBe('yes');
    expect(state.fields.breathing.status).toBe('guess');

    // Final ASR revises positive breathing to negative breathing
    await session.handleFinal({
      utteranceId: 'utt-rev-1',
      line: {
        t: 2,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.92,
        text: 'Mere papa behosh hain, saans nahi le rahe hain',
      },
    });

    expect(state.fields.breathing.value).toBe('no');
    expect(state.fields.breathing.status).toBe('heard');
    expect(state.fields.breathing.candidates).toEqual([]);
    expect(computeUrgency(state.fields).level).toBe('CRITICAL');
    expect(matchProtocols(state.fields, LIBRARY, state.rejectedProtocols)[0]?.id).toBe('not-breathing-cpr');
  });

  it('AUD-05: deduplicates replayed final events and ignores stale async LLM patch after RESET', async () => {
    let state: CaseState = initialCase(0);
    let resolveFetch!: (v: unknown) => void;
    const fetchSpy = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchSpy);

    const session = new StreamingIntelligenceSession({
      dispatch: (a) => {
        state = caseReducer(state, a);
      },
      getState: () => state,
      enableLlmDelta: true,
    });

    const first = await session.handleFinal({
      utteranceId: 'utt-dup-1',
      line: { t: 1, speaker: 'caller', lang: 'hi', confidence: 0.9, text: 'Kuch ajeeb si emergency ho gayi hai jaldi aao please help us' },
    });
    const dupBySig = await session.handleFinal({
      utteranceId: 'utt-dup-2-replayed',
      line: { t: 1, speaker: 'caller', lang: 'hi', confidence: 0.9, text: 'Kuch ajeeb si emergency ho gayi hai jaldi aao please help us' },
    });
    expect(first).not.toBeNull();
    expect(dupBySig).toBeNull();
    expect(state.lines.length).toBe(1);

    // Reset session (new call) BEFORE slow LLM patch resolves
    session.reset('local');
    state = caseReducer(state, { type: 'RESET' });

    resolveFetch({
      ok: true,
      json: async () => ({
        enabled: true,
        items: [{ field: 'incident', value: 'cardiac', certainty: 'heard', lineId: 'line-0', snippet: 'old call' }],
      }),
    });
    await new Promise((r) => setTimeout(r, 10));

    expect(state.fields.incident.value).toBeNull();
    vi.unstubAllGlobals();
  });

  it('AUD-06: dispatcher-confirmed field is never overwritten or downgraded by later caller statements', () => {
    let state = initialCase(0);
    state = caseReducer(state, { type: 'SET_FIELD', field: 'bleeding', value: 'no' });
    expect(state.fields.bleeding.confirmedByDispatcher).toBe(true);

    state = caseReducer(state, {
      type: 'ADD_LINE',
      line: {
        id: 'l-later',
        t: 15,
        speaker: 'caller',
        lang: 'hi',
        confidence: 0.92,
        text: 'Arre nahi, bahut khoon nikal raha hai',
      },
    });

    expect(state.fields.bleeding.value).toBe('no');
    expect(state.fields.bleeding.confirmedByDispatcher).toBe(true);
    expect(state.fields.bleeding.candidates).toContain('heavy');
    expect(state.audit.some((a) => a.text.includes('ALERT:') && a.text.includes('preserved'))).toBe(true);
  });
});
