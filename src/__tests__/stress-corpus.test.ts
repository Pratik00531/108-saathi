// Off-script stress corpus: 74 messy caller lines (Hinglish, Devanagari, Gujarati, agonal breathing,
// past tense, hypotheticals, spoken numbers, self-corrections). Each case runs through BOTH the
// final-line path and the word-by-word streaming path. A miss, a ghost value or a dangerous value fails.
import { describe, expect, it } from 'vitest';
import { CASES } from './stressCorpus';
import { caseReducer, initialCase, type CaseAction, type CaseState } from '../engine/caseState';
import { StreamingIntelligenceSession } from '../engine/streamingPipeline';
import { computeAskNext } from '../engine/decisions';
import type { FieldKey } from '../engine/types';

async function run(path: 'final' | 'stream', lines: string[], conf = 0.9): Promise<CaseState> {
  let state = initialCase(0);
  const dispatch = (a: CaseAction) => { state = caseReducer(state, a); };
  const session = new StreamingIntelligenceSession({ dispatch, getState: () => state, enableLlmDelta: false });
  let t = 0;
  for (const [i, text] of lines.entries()) {
    t += 4;
    const uid = `u${i}`;
    if (path === 'stream') {
      const words = text.split(/\s+/);
      for (let w = 1; w <= words.length; w++) {
        session.handleInterim({ utteranceId: uid, speaker: 'caller', text: words.slice(0, w).join(' '), lang: 'mix', confidence: conf });
      }
      await session.handleFinal({ utteranceId: uid, line: { t, speaker: 'caller', text, lang: 'mix', confidence: conf, channel: 'caller' } });
    } else {
      dispatch({ type: 'ADD_LINE', line: { id: `l${i}`, t, speaker: 'caller', text, lang: 'mix', confidence: conf, utteranceId: uid } } as CaseAction);
    }
  }
  return state;
}

describe('stress corpus (off-script callers)', () => {
  for (const c of CASES) {
    for (const path of ['final', 'stream'] as const) {
      it(`${c.id} [${path}] ${c.lines.join(' / ').slice(0, 60)}`, async () => {
        const s = await run(path, c.lines, c.conf);
        for (const [k, v] of Object.entries(c.expect ?? {}) as [FieldKey, string | null][]) {
          expect(s.fields[k].value, `${k}`).toBe(v);
        }
        for (const [k, v] of Object.entries(c.mustNot ?? {}) as [FieldKey, string][]) {
          if (s.fields[k].value !== v) continue;
          // A conflict is acceptable only if Saathi is asking the dispatcher to re-check that exact field.
          expect(s.fields[k].status, `${k}=${v} is dangerous`).toBe('conflict');
          expect(computeAskNext(s)?.field).toBe(k);
        }
      });
    }
  }
});
