import { describe, expect, it } from 'vitest';
import { FALSE_FRIENDS } from './falseFriends';
import { extractLine } from '../engine/extractor';
import { caseReducer, initialCase, type CaseAction } from '../engine/caseState';
import { matchProtocols } from '../engine/decisions';
import library from '../data/protocol-library.json';
import type { ProtocolCard } from '../engine/types';

const MEDICAL = new Set(['incident', 'breathing', 'conscious', 'bleeding']);

describe('false friends: everyday words never create an emergency fact', () => {
  for (const text of FALSE_FRIENDS) {
    it(text, () => {
      const facts = extractLine({ id: 'x', t: 1, speaker: 'caller', text, lang: 'mix', confidence: 0.95 }).filter((e) => MEDICAL.has(e.field));
      expect(facts.map((f) => `${f.field}=${f.value}`)).toEqual([]);
      const s = caseReducer(initialCase(0), { type: 'ADD_LINE', line: { id: 'l', t: 1, speaker: 'caller', text, lang: 'mix', confidence: 0.95 } } as CaseAction);
      expect(matchProtocols(s.fields, library as ProtocolCard[], [])).toEqual([]);
    });
  }
});

describe('performance budget: no single line can freeze the UI', () => {
  it('a 20 KB repeated line extracts in < 50 ms', () => {
    for (const text of ['accident '.repeat(2500), 'Maninagar Isanpur Vatva '.repeat(850), 'आग '.repeat(5000)]) {
      const t = performance.now();
      extractLine({ id: 'x', t: 1, speaker: 'caller', text, lang: 'mix', confidence: 0.9 });
      expect(performance.now() - t).toBeLessThan(50);
    }
  });
});

import { parseCommand } from '../voice/commands';
import { parseHandoffCommand } from '../voice/handoffCommands';

describe('off-script coverage added after the Dec 12 jury-style audit', () => {
  const get = (text: string, field: string) =>
    extractLine({ id: 'x', t: 1, speaker: 'caller', text, lang: 'mix', confidence: 0.95 }).find((e) => e.field === field)?.value ?? null;
  const cases: [string, string, string | null][] = [
    ['Muh se jhaag aa raha hai, mirgi ka daura', 'incident', 'seizure'],
    ['Driver bhaag gaya, accident ho gaya', 'incident', 'accident'],
    ['Woh jaag rahe hain, baat kar rahe hain', 'incident', null],
    ['lakwa maar gaya, muh tedha ho gaya', 'incident', 'stroke'],
    ['current lag gaya, bijli ka jhatka', 'incident', 'electrocution'],
    ['bachcha paani mein doob gaya', 'incident', 'drowning'],
    ['he is drowning', 'incident', 'drowning'],
    ['घर में आग लग गई', 'incident', 'burn'],
    ['bleeding heavily', 'bleeding', 'heavy'],
    ['Bhaiya GIDC gate number do ke saamne truck ne bike walon ko maar diya', 'incident', 'accident'],
    ['Bhaiya GIDC gate number do ke saamne truck ne bike walon ko maar diya', 'location', 'GIDC gate number do ke saamne'],
    ['Koramangala 4th block near Sony Signal', 'location', 'Koramangala 4th block near Sony Signal'],
    ['Andheri West Mumbai', 'location', 'Andheri West Mumbai'],
  ];
  for (const [text, field, want] of cases) it(`${text} → ${field}=${want}`, () => expect(get(text, field)).toBe(want));
  it('Connaught Place Delhi gives a location', () => expect(get('Connaught Place Delhi, near metro gate 2', 'location')).toContain('Delhi'));

  const ctx = { suggestedProtocolId: 'not-breathing-cpr', activeProtocolId: null, nextStepIndex: null, fieldValues: {} as never };
  it('natural English commands', () => {
    expect(parseCommand('Mark critical.', ctx).action).toEqual({ type: 'OVERRIDE_URGENCY', level: 'CRITICAL' });
    expect(parseCommand('Confirm CPR.', ctx).action).toEqual({ type: 'CONFIRM_PROTOCOL', id: 'not-breathing-cpr' });
    expect(parseHandoffCommand('Caller is at the scene.')).toBe('caller_at_scene');
  });
  it('naming a different card never opens the suggested one', () => {
    const bleedCtx = { ...ctx, suggestedProtocolId: 'severe-bleeding' };
    expect(parseCommand('Confirm CPR', bleedCtx).action).toBeNull();
  });
});
