import { describe, expect, it } from 'vitest';
import { deriveMultiVictim } from '../multiVictim';
import { initialCase } from '../caseState';
import type { TranscriptLine } from '../types';

const line = (text: string, i: number): TranscriptLine =>
  ({ id: `l${i}`, speaker: 'caller', text, lang: 'hinglish', confidence: 0.9, t: i * 10, interim: false }) as unknown as TranscriptLine;
const run = (...texts: string[]) => deriveMultiVictim(texts.map(line), initialCase().fields);

describe('per-patient rows', () => {
  it('splits the live demo call: one not breathing, the other bleeding heavily, caller unhurt', () => {
    const s = run(
      'Hello, am I audible? तो मेरा accident हो चुका है और हम अभी यहां पे',
      'के campus के पीछे वाली गली में और हम अभी दो लोग थे। उसमें से एक',
      'मतलब उसका सांस नहीं लेगा और दूसरा bleeding है उसको बहुत खून बह रहा है',
      'After that दूसरा मेको कुछ नहीं हुआ। मैं fine being saved या चलो',
    );
    expect(s.isMulti).toBe(true);
    expect(s.callerUnhurt).toBe(true);
    expect(s.patients).toHaveLength(2);
    expect(s.patients.some((p) => p.breathing === 'no')).toBe(true);
    expect(s.patients.some((p) => p.bleeding === 'heavy')).toBe(true);
    expect(s.patients.every((p) => p.severity === 'critical')).toBe(true);
  });

  it('father not conscious, caller conscious: two rows, father first', () => {
    const s = run('We got into an accident, my father is not conscious, I am conscious');
    expect(s.patients).toHaveLength(2);
    expect(s.patients[0]).toMatchObject({ who: 'Father', conscious: 'no', severity: 'critical' });
    expect(s.patients[1]).toMatchObject({ who: 'Caller', conscious: 'yes' });
  });

  it('counted groups become rows: "2 log behosh hain, 1 hosh mein hai"', () => {
    const s = run('2 log behosh hain', 'ek hosh mein hai');
    expect(s.patients.filter((p) => p.conscious === 'no')).toHaveLength(2);
    expect(s.patients.length).toBeGreaterThanOrEqual(3);
  });

  it('a single patient gives no table', () => {
    expect(run('papa saans nahi le rahe').patients).toHaveLength(0);
  });
});
