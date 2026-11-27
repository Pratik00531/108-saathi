import { caseReducer, initialCase, type CaseState } from '../caseState';
import { computeAskNext, computeUrgency, matchProtocols } from '../decisions';
import { extractLine } from '../extractor';
import type { ProtocolCard, TranscriptLine } from '../types';
import { DEMO_CALLS } from '../../data/demoCalls';
import library from '../../data/protocol-library.json';

const LIB = library as ProtocolCard[];
let n = 0;
const line = (text: string, confidence = 0.9, lang: TranscriptLine['lang'] = 'hi'): TranscriptLine => ({
  id: `l${n++}`,
  t: n,
  speaker: 'caller',
  text,
  lang,
  confidence,
});
const feed = (...texts: string[]): CaseState =>
  texts.reduce((s, t) => caseReducer(s, { type: 'ADD_LINE', line: line(t) }), initialCase());
const get = (s: CaseState, k: keyof CaseState['fields']) => s.fields[k];

describe('extraction', () => {
  it('reads Hinglish, Hindi and Gujarati facts', () => {
    const s = feed('Sar se bahut khoon nikal raha hai', 'वो बेहोश हैं', 'શ્વાસ લે છે');
    expect(get(s, 'bleeding').value).toBe('heavy');
    expect(get(s, 'conscious').value).toBe('no');
    expect(get(s, 'breathing').value).toBe('yes');
  });

  it('handles negation', () => {
    expect(feed('khoon nahi nikal raha').fields.bleeding.value).toBe('no');
    expect(feed('લોહી નથી').fields.bleeding.value).toBe('no');
  });

  it('SAFETY: unclear audio never fills any field', () => {
    expect(extractLine(line('behosh hai, khoon bahut', 0.4))).toEqual([]);
    expect(extractLine(line('[unclear] behosh', 0.95))).toEqual([]);
  });

  it('hedged statements are only guesses', () => {
    const s = feed('shayad saans nahi le rahe');
    expect(get(s, 'breathing').status).toBe('guess');
    expect(computeUrgency(s.fields).level).toBe('ASSESSING');
  });

  it('location is never auto-confirmed and fuzzy-matches areas', () => {
    const s = feed('Narodaa mein, petrol pump ke peeche');
    expect(get(s, 'location').status).toBe('guess');
    expect(get(s, 'location').value).toContain('Naroda');
  });
});

describe('conflicts', () => {
  it('SAFETY: never silently overwrites a different clear statement', () => {
    const s = feed('saans le rahe hain', 'ab saans nahi le rahe');
    expect(get(s, 'breathing').status).toBe('conflict');
    expect(get(s, 'breathing').candidates).toEqual(['yes', 'no']);
  });

  it('dispatcher resolves the conflict', () => {
    let s = feed('do log ghayal hain', 'teen log hain');
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'patients', value: '3' });
    expect(get(s, 'patients')).toMatchObject({ value: '3', confirmedByDispatcher: true, status: 'heard' });
  });
});

describe('urgency', () => {
  it('SAFETY: an empty call is ASSESSING, never STABLE', () => {
    expect(computeUrgency(initialCase().fields).level).toBe('ASSESSING');
  });

  it('SAFETY: partial good news is still not STABLE', () => {
    expect(computeUrgency(feed('hosh mein hai', 'saans le rahe hain').fields).level).toBe('ASSESSING');
  });

  it('gives CRITICAL with reasons', () => {
    const u = computeUrgency(feed('bahut khoon').fields);
    expect(u.level).toBe('CRITICAL');
    expect(u.reasons.join()).toContain('heavy bleeding');
  });

  it('STABLE only when all core facts are confirmed fine', () => {
    expect(computeUrgency(feed('hosh mein hai', 'saans le rahe hain', 'khoon nahi hai').fields).level).toBe('STABLE');
  });
});

describe('protocols', () => {
  it('SAFETY: guesses never trigger a protocol', () => {
    expect(matchProtocols(feed('shayad bahut khoon').fields, LIB)).toEqual([]);
  });

  it('missing location does not block a relevant card', () => {
    const ids = matchProtocols(feed('bahut khoon nikal raha hai').fields, LIB).map((c) => c.id);
    expect(ids).toEqual(['severe-bleeding']);
  });

  it('conflicting breathing blocks breathing cards until dispatcher confirms', () => {
    let s = feed('behosh hai', 'saans le rahe hain', 'ab saans nahi le rahe');
    expect(matchProtocols(s.fields, LIB).map((c) => c.id)).toEqual([]);
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(matchProtocols(s.fields, LIB)[0].id).toBe('not-breathing-cpr');
  });

  it('every card is tagged and sourced, in all three languages', () => {
    for (const c of LIB) {
      expect(c.tag).toBe('reference – not clinically validated');
      expect(c.source.length).toBeGreaterThan(10);
      for (const l of ['en', 'hi', 'gu'] as const) {
        expect(c.steps[l].length).toBe(c.steps.en.length);
        expect(c.doNot[l].length).toBe(c.doNot.en.length);
      }
    }
  });
});

describe('ask next', () => {
  it('asks conflicts first, in the caller language', () => {
    const s = feed('saans le rahe hain', 'saans nahi le rahe');
    expect(computeAskNext(s)?.field).toBe('breathing');
  });
});

describe('demo calls end-to-end', () => {
  const run = (id: string) =>
    DEMO_CALLS.find((c) => c.id === id)!.lines.reduce(
      (s, l, i) => caseReducer(s, { type: 'ADD_LINE', line: { ...l, id: `${id}-${i}` } }),
      initialCase(),
    );

  it('Hinglish accident → CRITICAL + severe bleeding card', () => {
    const s = run('hinglish-accident');
    expect(computeUrgency(s.fields).level).toBe('CRITICAL');
    expect(matchProtocols(s.fields, LIB)[0].id).toBe('severe-bleeding');
    expect(s.fields.callback.value).toBe('9876543210');
  });

  it('Gujarati labour → SERIOUS + labour card', () => {
    const s = run('gujarati-labour');
    expect(s.fields.bleeding.value).toBe('no');
    expect(computeUrgency(s.fields).level).toBe('SERIOUS');
    expect(matchProtocols(s.fields, LIB).map((c) => c.id)).toContain('labour');
  });

  it('Noisy cardiac → breathing conflict flagged, no breathing card yet', () => {
    const s = run('noisy-cardiac');
    expect(s.fields.breathing.status).toBe('conflict');
    expect(computeUrgency(s.fields).level).toBe('CRITICAL');
  });
});
