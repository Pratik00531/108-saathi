import { describe, expect, it } from 'vitest';
import { caseReducer, initialCase } from '../caseState';
import { computeUrgency } from '../decisions';
import { deriveLocations } from '../locationModel';
import { deriveMultiVictim } from '../multiVictim';
import { buildDispatchPlan } from '../../data/emsFleet';
import { handoffReducer, initialHandoff } from '../handoff';
import type { TranscriptLine } from '../types';

let seq = 0;
const say = (text: string, confidence = 0.92): TranscriptLine => ({
  id: `mv-${++seq}`,
  t: seq,
  speaker: 'caller',
  text,
  lang: 'en',
  confidence,
});

function feed(...texts: string[]) {
  let s = initialCase();
  for (const t of texts) {
    s = caseReducer(s, { type: 'ADD_LINE', line: say(t) });
  }
  return s;
}

describe('Multi-victim triage & simultaneous Hospital ER Pre-Alert', () => {
  it('handles exact live scenario: "we got into an accident, and my father is not conscious, I am conscious"', () => {
    const s = feed('Hello, this is Pratik, and we got into an accident, and my father is not conscious, I am conscious.');
    expect(s.fields.incident.value).toBe('accident');
    expect(s.fields.patients.value).toBe('2');
    // Worst-victim priority: father being unconscious MUST NOT be overwritten by "I am conscious"
    expect(s.fields.conscious.value).toBe('no');
    expect(s.fields.conscious.status).toBe('heard');

    const mv = deriveMultiVictim(s.lines, s.fields);
    expect(mv.total).toBe(2);
    expect(mv.isMulti).toBe(true);
    expect(mv.conscious).toEqual({ unconscious: 1, conscious: 1, unassessed: 0 });
    expect(mv.tagLine).toContain('1 unconscious, 1 conscious');
    expect(mv.resuscitationBeds).toBe(1);
    expect(mv.traumaOrObsBays).toBe(1);

    const plan = buildDispatchPlan('Naroda', null, s.fields, 'CRITICAL');
    expect(plan.recommendedTier).toBe('ALS');
  });

  it('handles unpunctuated ASR and multi-turn caller self-status without false conflict', () => {
    // Unpunctuated reverse order: caller says "I am conscious" BEFORE "my father is not conscious"
    const s1 = feed('Hello this is Pratik and we got into an accident and I am conscious my father is not conscious');
    expect(s1.fields.conscious.value).toBe('no');
    expect(s1.fields.conscious.status).toBe('heard');
    expect(s1.fields.patients.value).toBe('2');

    // Across two separate utterances (father first, then self)
    const s2 = feed('We got into an accident, my father is not conscious.', 'I am conscious.');
    expect(s2.fields.conscious.value).toBe('no');
    expect(s2.fields.conscious.status).toBe('heard');

    // Across two separate utterances (self first, then father)
    const s3 = feed('We got into an accident, I am conscious.', 'My father is not conscious.');
    expect(s3.fields.conscious.value).toBe('no');
    expect(s3.fields.conscious.status).toBe('heard');
  });

  it('handles "not awake" across 3 and 4 people ("father not awake, mother not awake, he is awake")', () => {
    const s3 = feed('Accident on highway, my father is not awake, my mother is also not awake, he is awake.');
    expect(s3.fields.conscious.value).toBe('no');
    expect(s3.fields.patients.value).toBe('3');
    const mv3 = deriveMultiVictim(s3.lines, s3.fields);
    expect(mv3.total).toBe(3);
    expect(mv3.conscious).toEqual({ unconscious: 2, conscious: 1, unassessed: 0 });
    expect(mv3.backupUnitAdvised).toBe(true);
    expect(mv3.resuscitationBeds).toBe(2);
    expect(mv3.traumaOrObsBays).toBe(1);

    // 4 people with counted sub-groups
    const s4 = feed('4 people in the car crash. Two persons are not awake, one is awake.');
    expect(s4.fields.patients.value).toBe('4');
    expect(s4.fields.conscious.value).toBe('no');
    const mv4 = deriveMultiVictim(s4.lines, s4.fields);
    expect(mv4.total).toBe(4);
    expect(mv4.conscious).toEqual({ unconscious: 2, conscious: 1, unassessed: 1 });
    expect(mv4.tagLine).toContain('2 unconscious, 1 conscious, 1 unassessed');
    expect(mv4.hospitalPrepLine).toContain('2 resuscitation/ICU beds + 2 trauma/observation bays');
  });

  it('tallies multi-person bleeding and sends simultaneous Crew + Hospital ER pre-alert on dispatch', () => {
    const s = feed('Accident in Naroda. Two people are bleeding heavily, one has no bleeding.');
    expect(s.fields.bleeding.value).toBe('heavy');
    expect(s.fields.patients.value).toBe('3');
    const mv = deriveMultiVictim(s.lines, s.fields);
    expect(mv.bleeding.heavy).toBe(2);
    expect(mv.bleeding.none).toBe(1);
    expect(mv.tagLine).toContain('2 heavy bleeding');
    expect(mv.hospitalPrepLine).toContain('O-neg blood prep');

    const h = handoffReducer(initialHandoff(), {
      type: 'DISPATCH',
      at: 1000,
      pin: {
        areas: ['Naroda'],
        landmark: 'GIDC',
        lat: 23.076,
        lng: 72.654,
        sourceLineId: 'mv-1',
        sourceSnippet: 'Naroda',
        unitType: 'ALS',
        unitCode: 'GJ01-ALS-01',
        baseName: 'Asarwa Civil 108 Hub',
        etaMin: 8,
        hospitalName: 'Civil Hospital Asarwa',
        hospitalKm: 5.8,
        hospitalEtaMin: 13,
        patientCount: mv.total,
        victimBreakdown: mv.tagLine,
        hospitalPreAlert: mv.hospitalPrepLine,
        backupUnitAdvised: mv.backupUnitAdvised,
      },
    });
    expect(h.log.some((e) => e.text.includes('Dispatcher sent v1: Naroda'))).toBe(true);
    expect(h.log.some((e) => e.text.includes('ER pre-alert sent to Civil Hospital Asarwa'))).toBe(true);
  });

  it('exact 4-person mixed Hindi+English live call: no 4-vs-2 conflict, severed leg = ALS/CRITICAL, English-only location', () => {
    const s = feed(
      'Hello. So मेरा accident हो गया है और मेरे साथ चार लोग थे',
      'चारों में से दो लोग तो हाँ थोड़े होश में है but थोड़ा bleeding है और एक का पैर कट चुका है।',
      'और बाकी सब। बाकी जो दो लोग हैं वो breathing है उसकी',
      'और हमारा location कुछ ये वाला है कि हम ये Bangalore में, अ, ये electronic city के ये Vip-Wipro',
      'या उसमें scalar का जो नया campus है scalar का उसके पीछे।',
    );

    // 1. No fake conflict between "चार लोग" and subset "दो लोग"
    expect(s.fields.patients.value).toBe('4');
    expect(s.fields.patients.status).toBe('heard');

    // 2. Severed leg ("पैर कट चुका है") -> heavy bleeding -> CRITICAL urgency -> ALS (MPDS Delta)
    expect(s.fields.bleeding.value).toBe('heavy');
    expect(s.fields.breathing.value).toBe('yes');
    const urg = computeUrgency(s.fields).level;
    expect(urg).toBe('CRITICAL');

    const mv = deriveMultiVictim(s.lines, s.fields);
    expect(mv.total).toBe(4);
    expect(mv.patients).toHaveLength(4);
    expect(mv.patients[0].severity).toBe('critical');
    expect(mv.patients[0].bleeding).toBe('heavy');
    expect(mv.patients.filter((p) => p.conscious === 'yes' && p.bleeding === 'yes')).toHaveLength(2);
    expect(mv.patients.filter((p) => p.breathing === 'yes')).toHaveLength(2);

    const plan = buildDispatchPlan('Electronic City', null, s.fields, urg, mv);
    expect(plan.recommendedTier).toBe('ALS');
    expect(plan.determinant).toContain('MPDS');

    // 3. Location on Incident Tag is 100% clean English entities (no Devanagari filler)
    const loc = s.fields.location.value ?? '';
    expect(loc).not.toMatch(/[\u0900-\u097F]/);
    expect(loc).toContain('Electronic City');
    expect(loc).toContain('Bengaluru');
    expect(loc).toContain('Wipro');
    expect(loc).toMatch(/Scaler/i);
    expect(loc).toMatch(/behind/i);

    // 4. Caller was in the accident -> locationModel assigns Electronic City directly to incident scene
    const pic = deriveLocations(s.lines);
    expect(pic.incident?.areas).toContain('Electronic City');
  });

  it('collective all-patient statements ("चारों होश में हैं, सब सांस ले रहे हैं, किसी को खून नहीं") fill all 4 rows and recommend BLS', () => {
    const s = feed('हम चार लोग हैं। चारों होश में हैं, सब सांस ले रहे हैं, किसी को खून नहीं निकल रहा।');
    const mv = deriveMultiVictim(s.lines, s.fields);
    expect(mv.patients).toHaveLength(4);
    expect(mv.patients.every((p) => p.conscious === 'yes' && p.breathing === 'yes' && p.bleeding === 'no')).toBe(true);
    expect(mv.patients.every((p) => p.severity === 'stable')).toBe(true);

    const plan = buildDispatchPlan('Electronic City', null, s.fields, computeUrgency(s.fields).level, mv);
    expect(plan.recommendedTier).toBe('BLS');
  });
});
