import { describe, expect, it } from 'vitest';
import { isDistinctiveKey, landmarkKey, recallLandmark, rememberLandmark } from '../memory';
import { matchIncident, type IncidentRecord } from '../cluster';

const T0 = Date.UTC(2026, 11, 12, 6, 0);

describe('landmark memory', () => {
  it('normalises spoken numbers and filler', () => {
    expect(landmarkKey('GIDC gate number do ke saamne')).toBe('gidc gate 2');
    expect(landmarkKey('GIDC gate 2')).toBe('gidc gate 2');
  });
  it('never remembers a generic landmark', () => {
    expect(isDistinctiveKey('gate 2')).toBe(false);
    expect(isDistinctiveKey('petrol pump')).toBe(false);
    expect(rememberLandmark([], { landmark: 'petrol pump ke peeche', area: 'Naroda', at: T0 })).toEqual([]);
  });
  it('recalls a confirmed landmark from a later caller who names no area', () => {
    let mem = rememberLandmark([], { landmark: 'GIDC gate number 2 ke saamne', area: 'Vatva', lat: 22.97, lng: 72.63, at: T0 });
    mem = rememberLandmark(mem, { landmark: 'GIDC gate 2', area: 'Vatva', at: T0 + 1 });
    expect(mem).toHaveLength(1);
    expect(mem[0].uses).toBe(2);
    const r = recallLandmark(mem, 'GIDC gate number do ke saamne truck ne bike walon ko maara');
    expect(r?.entry.area).toBe('Vatva');
    expect(recallLandmark(mem, 'gate number do ke saamne')).toBeNull(); // missing the distinctive token
    expect(recallLandmark(mem, 'Naroda GIDC mein')).toBeNull(); // "gate 2" missing
  });
  it('flags the same landmark confirmed in two areas', () => {
    let mem = rememberLandmark([], { landmark: 'Ram mandir wali gali', area: 'Naroda', at: T0 });
    mem = rememberLandmark(mem, { landmark: 'Ram mandir wali gali', area: 'Vatva', at: T0 + 5 });
    const r = recallLandmark(mem, 'ram mandir wali gali mein');
    expect(r?.alsoIn.length).toBe(1);
  });
});

const rec = (o: Partial<IncidentRecord>): IncidentRecord => ({
  id: '87717', desk: 'A', startedAt: T0, updatedAt: T0, incident: 'accident', areas: ['Vatva'], landmark: 'GIDC gate 2', patients: '1', dispatched: true, linkedCalls: [], ...o,
});

describe('multi-call clustering', () => {
  it('matches a second caller at the same place and kind', () => {
    const m = matchIncident([rec({})], { id: '90001', incident: 'accident', areas: ['Vatva'], landmark: null, callerText: 'Vatva mein accident', at: T0 + 3 * 60000 });
    expect(m?.record.id).toBe('87717');
    expect(m?.minutesAgo).toBe(3);
  });
  it('matches by landmark alone when the new caller names no area', () => {
    const m = matchIncident([rec({})], { id: '90001', incident: 'accident', areas: [], landmark: null, callerText: 'GIDC gate number do ke saamne truck palat gaya', at: T0 + 4 * 60000 });
    expect(m?.reasons.join(' ')).toContain('gidc');
  });
  it('does not match a different area, an old incident, or a different kind', () => {
    const r = [rec({})];
    expect(matchIncident(r, { id: 'x', incident: 'accident', areas: ['Naroda'], landmark: null, callerText: '', at: T0 + 60000 })).toBeNull();
    expect(matchIncident(r, { id: 'x', incident: 'accident', areas: ['Vatva'], landmark: null, callerText: '', at: T0 + 90 * 60000 })).toBeNull();
    expect(matchIncident(r, { id: 'x', incident: 'labour', areas: ['Vatva'], landmark: null, callerText: '', at: T0 + 60000 })).toBeNull();
  });
  it('a generic landmark alone ("gate 2") is not enough', () => {
    expect(matchIncident([rec({})], { id: 'x', incident: 'accident', areas: [], landmark: null, callerText: 'gate number 2 ke paas', at: T0 + 60000 })).toBeNull();
  });
  it('never matches itself or an already linked call', () => {
    expect(matchIncident([rec({ id: 'x' })], { id: 'x', incident: 'accident', areas: ['Vatva'], landmark: null, callerText: '', at: T0 })).toBeNull();
    expect(matchIncident([rec({ linkedCalls: ['y'] })], { id: 'y', incident: 'accident', areas: ['Vatva'], landmark: null, callerText: '', at: T0 })).toBeNull();
  });
});
