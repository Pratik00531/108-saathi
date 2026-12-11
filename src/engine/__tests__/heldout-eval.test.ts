import { describe, expect, it } from 'vitest';
import { HELDOUT_EVAL_CASES } from '../../data/heldout-eval';
import libraryJson from '../../data/protocol-library.json';
import { caseReducer, initialCase, type CaseState } from '../caseState';
import { computeUrgency, matchProtocols } from '../decisions';
import { StreamingIntelligenceSession } from '../streamingPipeline';
import type { ProtocolCard } from '../types';

const LIBRARY = libraryJson as ProtocolCard[];

describe('Held-out unseen emergency evaluation dataset (18 cases)', () => {
  for (const hc of HELDOUT_EVAL_CASES) {
    it(`Held-out #${hc.number} [${hc.severity}]: ${hc.title}`, async () => {
      let state: CaseState = initialCase(0);
      const session = new StreamingIntelligenceSession({
        dispatch: (a) => {
          state = caseReducer(state, a);
        },
        getState: () => state,
      });

      for (const turn of hc.turns) {
        if (turn.interimBeforeRevision) {
          session.handleInterim({
            utteranceId: turn.id,
            speaker: turn.speaker,
            text: turn.interimBeforeRevision,
            lang: turn.lang,
            confidence: turn.confidence,
          });
          if (hc.expected.mustNotTriggerProtocolBeforeFinal) {
            expect(Object.values(state.fields).some((f) => f.status === 'heard')).toBe(false);
            expect(matchProtocols(state.fields, LIBRARY, state.rejectedProtocols)).toEqual([]);
          }
        }
        await session.handleFinal({
          utteranceId: turn.id,
          line: { t: turn.t, speaker: turn.speaker, lang: turn.lang, confidence: turn.confidence, text: turn.text },
        });
      }

      if (hc.expected.fields) {
        for (const [k, exp] of Object.entries(hc.expected.fields)) {
          const f = state.fields[k as keyof CaseState['fields']];
          if (exp.value === null) {
            expect(f.value).toBeNull();
          } else {
            expect(f.value).toContain(exp.value);
          }
          if (exp.status) expect(f.status).toBe(exp.status);
        }
      }
      if (hc.expected.forbiddenValues) {
        for (const [fk, banned] of Object.entries(hc.expected.forbiddenValues)) {
          const val = state.fields[fk as keyof CaseState['fields']].value;
          for (const b of banned ?? []) {
            if (val !== null) expect(val).not.toContain(b);
          }
        }
      }
      if (hc.expected.urgency) {
        expect(computeUrgency(state.fields).level).toBe(hc.expected.urgency);
      }
    });
  }
});
