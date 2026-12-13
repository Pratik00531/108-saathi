import { describe, expect, it } from 'vitest';
import { caseReducer, initialCase } from '../caseState';
import { computeUrgency } from '../decisions';
import { buildDispatchPlan, recommendUnitTier } from '../../data/emsFleet';
import { parseHandoffCommand, parseUnitPreference } from '../../voice/handoffCommands';
import type { TranscriptLine } from '../types';

let seq = 0;
const line = (text: string, confidence = 0.92): TranscriptLine => ({
  id: `ems-${++seq}`,
  t: seq,
  speaker: 'caller',
  text,
  lang: 'mix',
  confidence,
});

describe('ALS vs BLS recommendation & real hospital / 108 base ETA', () => {
  it('recommends ALS for confirmed/heard critical signs (heavy bleeding, not breathing, cardiac)', () => {
    let s = initialCase();
    s = caseReducer(s, { type: 'ADD_LINE', line: line('Naroda mein accident hua hai, bahut khoon beh raha hai') });
    const urg = computeUrgency(s.fields).level;
    const plan = buildDispatchPlan('Naroda', null, s.fields, urg);
    expect(plan.recommendedTier).toBe('ALS');
    expect(plan.reason).toMatch(/bleeding/i);
    expect(plan.alsUnit.code).toMatch(/^GJ01-ALS-/);
    expect(plan.blsUnit.code).toMatch(/^GJ01-BLS-/);
    expect(plan.alsUnit.etaMin).toBeGreaterThanOrEqual(3);
    expect(plan.alsUnit.etaMin).toBeLessThanOrEqual(20);
    expect(plan.hospital.name).toMatch(/Hospital/i);
  });

  it('safety rule: guesses and conflicts never escalate BLS to ALS until confirmed', () => {
    let s = initialCase();
    // Hedged statement ("shayad") produces status === 'guess'
    s = caseReducer(s, { type: 'ADD_LINE', line: line('Shayad saans nahi le rahe') });
    expect(s.fields.breathing.status).toBe('guess');
    expect(recommendUnitTier(s.fields, 'ASSESSING').tier).toBe('BLS');

    // Once dispatcher confirms not breathing, immediately upgrades to ALS
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'breathing', value: 'no' });
    expect(recommendUnitTier(s.fields, 'CRITICAL').tier).toBe('ALS');
  });

  it('recommends BLS for stable maternity / labour and picks nearby maternity-capable hospital', () => {
    let s = initialCase();
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'incident', value: 'labour' });
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'conscious', value: 'yes' });
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'breathing', value: 'yes' });
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'bleeding', value: 'no' });

    const plan = buildDispatchPlan('Maninagar', null, s.fields, 'SERIOUS');
    expect(plan.recommendedTier).toBe('BLS');
    expect(plan.hospital.name).toContain('LG Hospital');
    expect(plan.hospital.distanceKm).toBeLessThan(3);
  });

  it('prioritizes cardiac center (UN Mehta) for cardiac emergencies near Asarwa/Kalupur', () => {
    let s = initialCase();
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'incident', value: 'cardiac' });
    const plan = buildDispatchPlan('Asarwa', null, s.fields, 'CRITICAL');
    expect(plan.recommendedTier).toBe('ALS');
    expect(plan.hospital.name).toContain('UN Mehta');
  });

  it('covers pan-India metros (Bengaluru, Mumbai, Delhi) and falls back cleanly for unmapped towns', () => {
    const blr = buildDispatchPlan('Koramangala');
    expect(blr.blsUnit.code).toBe('KA01-BLS-02');
    expect(blr.hospital.etaMin).toBeLessThan(20);

    const mum = buildDispatchPlan('Mumbai');
    expect(mum.alsUnit.code).toBe('MH01-ALS-01');
    expect(mum.hospital.name).toMatch(/KEM|Sion|JJ|Cooper/);

    const unmapped = buildDispatchPlan('Shimla');
    expect(unmapped.blsUnit.etaMin).toBeLessThan(15);
    expect(unmapped.alsUnit.etaMin).toBeLessThan(20);
  });

  it('parses ALS/BLS voice and text commands cleanly', () => {
    expect(parseHandoffCommand('dispatch ALS')).toBe('dispatch');
    expect(parseUnitPreference('dispatch ALS')).toBe('ALS');
    expect(parseHandoffCommand('ALS bhejo')).toBe('dispatch');
    expect(parseUnitPreference('ALS bhejo')).toBe('ALS');
    expect(parseHandoffCommand('dispatch BLS')).toBe('dispatch');
    expect(parseUnitPreference('dispatch BLS')).toBe('BLS');
    expect(parseHandoffCommand('select ALS')).toBe('select_als');
    expect(parseHandoffCommand('use BLS ambulance')).toBe('select_bls');
  });
});
