import { describe, expect, it } from 'vitest';
import { SYNTHETIC_SCENARIOS } from '../../data/synthetic-scenarios';
import { caseReducer, initialCase, type CaseState } from '../caseState';
import { computeUrgency } from '../decisions';
import { StreamingIntelligenceSession } from '../streamingPipeline';
import { validateExtractionPatch } from '../validator';
import { getContextualBiasTerms, matchContextualLocations } from '../vocabulary';

function runScenario(scenario: (typeof SYNTHETIC_SCENARIOS)[number]) {
  let state: CaseState = initialCase(1000);
  const dispatch = (action: Parameters<typeof caseReducer>[1]) => {
    state = caseReducer(state, action);
  };
  const session = new StreamingIntelligenceSession({
    dispatch,
    getState: () => state,
  });

  const interimFieldCounts: number[] = [];
  for (const turn of scenario.turns) {
    if (turn.simulateAsrFailure) {
      session.setConnectionState('error', 'test-asr');
      continue;
    }
    if (turn.interimChunks) {
      for (const chunk of turn.interimChunks) {
        session.handleInterim({
          utteranceId: turn.id,
          speaker: turn.speaker,
          text: chunk,
          lang: turn.lang,
          confidence: turn.confidence,
          speechStartedAtMs: Date.now() - 150,
        });
        interimFieldCounts.push(Object.values(state.fields).filter((f) => f.value !== null).length);
      }
    }
    void session.handleFinal({
      utteranceId: turn.id,
      line: {
        t: turn.t,
        speaker: turn.speaker,
        lang: turn.lang,
        confidence: turn.confidence,
        text: turn.text,
        channel: turn.speaker,
      },
      speechStartedAtMs: Date.now() - 300,
      speechEndedAtMs: Date.now() - 20,
    });
  }

  return { state, session, interimFieldCounts };
}

describe('12 synthetic emergency streaming scenarios', () => {
  for (const scenario of SYNTHETIC_SCENARIOS) {
    it(`Scenario ${scenario.number}: ${scenario.title}`, () => {
      const { state } = runScenario(scenario);

      if (scenario.expected.fields) {
        for (const [k, exp] of Object.entries(scenario.expected.fields)) {
          const field = state.fields[k as keyof CaseState['fields']];
          if (exp.value === null) {
            expect(field.value).toBeNull();
          } else {
            expect(field.value).toContain(exp.value);
          }
          if (exp.status) {
            expect(field.status).toBe(exp.status);
          }
        }
      }

      if (scenario.expected.urgency) {
        expect(computeUrgency(state.fields).level).toBe(scenario.expected.urgency);
      }

      if (scenario.expected.correctionCountMin) {
        expect(state.corrections.length).toBeGreaterThanOrEqual(scenario.expected.correctionCountMin);
      }

      if (scenario.expected.requiresDispatcherVerify) {
        for (const fk of scenario.expected.requiresDispatcherVerify) {
          expect(state.fields[fk].confirmedByDispatcher).toBe(false);
        }
      }

      if (scenario.expected.forbiddenValues) {
        for (const [fk, banned] of Object.entries(scenario.expected.forbiddenValues)) {
          const actual = state.fields[fk as keyof CaseState['fields']].value;
          for (const b of banned ?? []) {
            expect(actual).not.toBe(b);
          }
        }
      }

      if (scenario.expected.mustPreserveManualWorkflow) {
        const updated = caseReducer(state, { type: 'SET_FIELD', field: 'location', value: 'Sarkhej Highway' });
        expect(updated.fields.location.confirmedByDispatcher).toBe(true);
        expect(updated.fields.location.value).toBe('Sarkhej Highway');
      }
    });
  }
});

describe('Streaming intelligence invariants & contextual vocabulary', () => {
  it('populates dispatch card incrementally on stable interim clauses before speech ends', () => {
    const s1 = SYNTHETIC_SCENARIOS[0]; // Panicked Hindi caller with interim chunks
    const { interimFieldCounts } = runScenario(s1);
    expect(Math.max(...interimFieldCounts)).toBeGreaterThanOrEqual(1);
  });

  it('never lets caller self-correction overwrite a dispatcher-confirmed location', () => {
    let state = initialCase();
    state = caseReducer(state, { type: 'SET_FIELD', field: 'location', value: 'Maninagar' });
    state = caseReducer(state, {
      type: 'ADD_LINE',
      line: {
        id: 'l-corr',
        t: 12,
        speaker: 'caller',
        lang: 'mix',
        confidence: 0.92,
        text: 'Hum Maninagar mein hain... sorry, actually Isanpur mein hain.',
      },
    });
    expect(state.fields.location.value).toBe('Maninagar');
    expect(state.fields.location.confirmedByDispatcher).toBe(true);
    expect(state.fields.location.candidates).toContain('Isanpur');
    expect(state.corrections.length).toBe(1);
  });

  it('dual-channel guard prevents dispatcher speech from filling caller clinical fields', () => {
    let state = initialCase();
    const session = new StreamingIntelligenceSession({
      dispatch: (a) => {
        state = caseReducer(state, a);
      },
      getState: () => state,
    });
    session.handleInterim({
      utteranceId: 'disp-1',
      speaker: 'dispatcher',
      text: 'Kya woh behosh hain, khoon nikal raha hai?',
      lang: 'hi',
      confidence: 1,
    });
    void session.handleFinal({
      utteranceId: 'disp-1',
      line: { t: 1, speaker: 'dispatcher', text: 'Kya woh behosh hain, khoon nikal raha hai?', lang: 'hi', confidence: 1 },
    });
    expect(state.lines.length).toBe(1);
    expect(state.fields.conscious.value).toBeNull();
    expect(state.fields.bleeding.value).toBeNull();
  });

  it('schema validator rejects fabricated medical advice, bad phone numbers, and un-cited fields', () => {
    const res = validateExtractionPatch([
      { field: 'incident', value: 'diagnose myocardial infarction', certainty: 'heard', lineId: 'l1', snippet: 'chest pain' },
      { field: 'callback', value: '12345', certainty: 'heard', lineId: 'l1', snippet: '12345' },
      { field: 'breathing', value: 'yes', certainty: 'heard', lineId: '', snippet: '' },
      { field: 'location', value: 'Naroda', certainty: 'heard', lineId: 'l1', snippet: 'Naroda' },
    ]);
    expect(res.rejected.length).toBe(3);
    expect(res.accepted.length).toBe(1);
    expect(res.accepted[0].certainty).toBe('guess'); // location never auto-confirmed
  });

  it('contextual vocabulary provides keyterms and preserves ambiguous phonetic matches', () => {
    const terms = getContextualBiasTerms();
    expect(terms).toContain('Naroda');
    expect(terms).toContain('Civil Hospital Asarwa');
    const exact = matchContextualLocations('Naranpura mein SVP Hospital ke paas');
    expect(exact.areas).toContain('Naranpura');
    expect(exact.hospitals).toContain('SVP Hospital');
  });
});
