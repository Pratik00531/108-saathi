import { deriveLocations } from '../locationModel';
import { geoFor } from '../../data/areaGeo';
import { handoffReducer, handoffStatus, initialHandoff, type HandoffState } from '../handoff';
import type { TranscriptLine } from '../types';

let id = 0;
const caller = (text: string, t = 0, confidence = 0.92): TranscriptLine => ({ id: `l${++id}`, t, speaker: 'caller', text, lang: 'mix', confidence });
const disp = (text: string, t = 0): TranscriptLine => ({ id: `l${++id}`, t, speaker: 'dispatcher', text, lang: 'hi', confidence: 1 });

describe('location model — no guessing', () => {
  test('caller location and incident location are kept apart', () => {
    const p = deriveLocations([caller('Main Maninagar mein hoon, accident Isanpur mein hua hai')]);
    expect(p.caller?.areas).toEqual(['Maninagar']);
    expect(p.incident?.areas).toEqual(['Isanpur']);
  });

  test('caller-only location does not become the incident', () => {
    const p = deriveLocations([caller('Main Maninagar mein hoon')]);
    expect(p.caller?.areas).toEqual(['Maninagar']);
    expect(p.incident).toBeNull();
    expect(p.asks.join(' ')).toMatch(/with the patient/i);
  });

  test('landmark without an area is ambiguous, never pinned', () => {
    const p = deriveLocations([caller('Papa gir gaye, Shiv mandir ke paas')]);
    expect(p.incident?.precision).toBe('ambiguous');
    expect(p.incident?.reasons).toContain('Landmark without an area');
  });

  test('two areas named => ambiguous', () => {
    const p = deriveLocations([caller('accident Isanpur ya Iscon pe hua, shayad')]);
    expect(p.incident?.precision).toBe('ambiguous');
  });

  test('self-correction supersedes the earlier incident area', () => {
    const p = deriveLocations([caller('Accident Maninagar mein hua'), caller('sorry, Maninagar nahi, accident Isanpur mein hua')]);
    expect(p.incident?.areas).toEqual(['Isanpur']);
    expect(p.history.filter((h) => h.role === 'incident' && h.supersededBy).length).toBe(1);
  });

  test('dispatcher question gives the role to a cue-less answer', () => {
    const p = deriveLocations([disp('Patient kahan hai?'), caller('Vatva GIDC, gate number 2')]);
    expect(p.incident?.areas).toEqual(['Vatva']);
  });

  test('unclear audio location is ambiguous', () => {
    const p = deriveLocations([caller('accident Naroda mein hua', 0, 0.4)]);
    expect(p.incident?.precision).toBe('ambiguous');
  });
});

describe('handoff — versions and acknowledgement', () => {
  const pin = { areas: ['Isanpur'], landmark: null, lat: 22.979, lng: 72.599, sourceLineId: 'l1', sourceSnippet: 'Isanpur' };
  const run = (acts: Parameters<typeof handoffReducer>[1][]) => acts.reduce<HandoffState>(handoffReducer, initialHandoff());

  test('dispatch then ack => green', () => {
    const s = run([{ type: 'DISPATCH', pin, at: 1 }, { type: 'CREW_ACK', version: 1, at: 2 }]);
    expect(handoffStatus(s)).toBe('acked');
  });

  test('correction needs approval before reaching crew', () => {
    const s = run([
      { type: 'DISPATCH', pin, at: 1 },
      { type: 'CREW_ACK', version: 1, at: 2 },
      { type: 'PROPOSE', proposal: { areas: ['Vatva'], landmark: 'GIDC gate 2', lineId: 'l9', snippet: 'Vatva GIDC gate 2', proposedAt: 3 } },
    ]);
    expect(s.versions.length).toBe(1);
    expect(s.crewHasVersion).toBe(1);
    expect(handoffStatus(s)).toBe('acked');
  });

  test('crew offline keeps old pin and dispatcher sees it; reconnect + ack turns green', () => {
    let s = run([
      { type: 'DISPATCH', pin, at: 1 },
      { type: 'CREW_ACK', version: 1, at: 2 },
      { type: 'CREW_OFFLINE', at: 3 },
      { type: 'PROPOSE', proposal: { areas: ['Vatva'], landmark: 'GIDC gate 2', lineId: 'l9', snippet: 'x', proposedAt: 4 } },
      { type: 'APPROVE', lat: null, lng: null, at: 5 },
    ]);
    expect(handoffStatus(s)).toBe('crew_offline_stale');
    expect(s.crewHasVersion).toBe(1);
    s = handoffReducer(s, { type: 'CREW_ACK', version: 1, at: 6 }); // offline: ignored
    expect(handoffStatus(s)).toBe('crew_offline_stale');
    s = handoffReducer(s, { type: 'CREW_ONLINE', at: 7 });
    expect(s.crewHasVersion).toBe(2);
    expect(handoffStatus(s)).toBe('awaiting_ack');
    s = handoffReducer(s, { type: 'CREW_ACK', version: 2, at: 8 });
    expect(handoffStatus(s)).toBe('acked');
  });

  test('acking an old version never turns green', () => {
    let s = run([{ type: 'DISPATCH', pin, at: 1 }]);
    s = handoffReducer(s, { type: 'PROPOSE', proposal: { areas: ['Vatva'], landmark: null, lineId: 'l9', snippet: 'x', proposedAt: 2 } });
    s = handoffReducer(s, { type: 'APPROVE', lat: null, lng: null, at: 3 });
    s = handoffReducer(s, { type: 'CREW_ACK', version: 1, at: 4 });
    expect(handoffStatus(s)).toBe('awaiting_ack');
  });
});

describe('location model — Hindi & Gujarati script', () => {
  test('Devanagari caller vs incident', () => {
    const p = deriveLocations([caller('हम मणिनगर में हैं, पापा इसनपुर में गिर गए')]);
    expect(p.caller?.areas).toEqual(['Maninagar']);
    expect(p.incident?.areas).toEqual(['Isanpur']);
  });
  test('Gujarati caller vs incident', () => {
    const p = deriveLocations([caller('હું મણિનગરમાં છું, અકસ્માત ઇસનપુરમાં થયો')]);
    expect(p.caller?.areas).toEqual(['Maninagar']);
    expect(p.incident?.areas).toEqual(['Isanpur']);
  });
});

describe('location model — caller at scene', () => {
  test('"Aap kahan par hain?" answer stays the caller location until scene is confirmed', () => {
    const lines = [disp('Aap kahan par hain?'), caller('Narodaa mein, petrol pump ke peeche')];
    expect(deriveLocations(lines).incident).toBeNull();
    const p = deriveLocations(lines, { callerAtScene: true });
    expect(p.incident?.areas).toEqual(['Naroda']);
    expect(p.incident?.derivedFrom).toBe('caller_at_scene');
  });
  test('caller answering yes to "patient ke saath hain?" puts the incident at the caller', () => {
    const p = deriveLocations([caller('Main Nikol mein hoon'), disp('Kya aap patient ke saath hain?'), caller('Haan, saath mein hoon')]);
    expect(p.incident?.areas).toEqual(['Nikol']);
  });
  test('self-correction then landmark keeps the corrected area', () => {
    const p = deriveLocations([caller('Hum Maninagar mein hain... sorry, actually Isanpur mein hain, BRTS bus stand ke paas')]);
    expect(p.caller?.areas).toEqual(['Isanpur']);
    expect(p.caller?.landmark).toMatch(/BRTS/);
  });
});

import { detectEscalation } from '../decisions';
import { caseReducer, initialCase } from '../caseState';
import library from '../../data/protocol-library.json';
import type { ProtocolCard } from '../types';

describe('care first — escalation watch', () => {
  test('dispatcher confirmed "breathing", caller then says not breathing => CPR re-check alert', () => {
    let s = initialCase(0);
    s = caseReducer(s, { type: 'ADD_LINE', line: caller('Ab woh behosh ho gaye hain', 1) } as any);
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'conscious', value: 'no' });
    s = caseReducer(s, { type: 'CONFIRM_FIELD', field: 'breathing', value: 'yes' });
    expect(detectEscalation(s, library as ProtocolCard[])).toBeNull();
    s = caseReducer(s, { type: 'ADD_LINE', line: caller('Nahi nahi, ab saans nahi le rahe!', 5) } as any);
    const e = detectEscalation(s, library as ProtocolCard[]);
    expect(e?.card.id).toBe('not-breathing-cpr');
    expect(e?.field).toBe('breathing');
  });
  test('scene: cue-less place + caller at scene becomes the incident', () => {
    const p = deriveLocations([caller('Bapunagar, char rasta ke paas, Shiv society')], { callerAtScene: true });
    expect(p.incident?.areas).toEqual(['Bapunagar']);
  });
});

describe('audit fixes', () => {
  const pin = { areas: ['Isanpur'], landmark: null, lat: null, lng: null, sourceLineId: 'l1', sourceSnippet: 'Isanpur' };
  test('rejected correction is never proposed again (no loop)', () => {
    let s = handoffReducer(initialHandoff(), { type: 'DISPATCH', pin, at: 1 });
    const proposal = { areas: ['Vatva'], landmark: null, lineId: 'l9', snippet: 'Vatva', proposedAt: 2 };
    s = handoffReducer(s, { type: 'PROPOSE', proposal });
    s = handoffReducer(s, { type: 'REJECT', at: 3 });
    const logLen = s.log.length;
    s = handoffReducer(s, { type: 'PROPOSE', proposal: { ...proposal, proposedAt: 4 } });
    expect(s.proposal).toBeNull();
    expect(s.log.length).toBe(logLen);
  });
  test('unclear audio never replaces a clear incident location', () => {
    const p = deriveLocations([caller('Accident Isanpur mein hua', 1), caller('[unclear] … accident Naroda …', 5, 0.3)]);
    expect(p.incident?.areas).toEqual(['Isanpur']);
    expect(p.uncertainChange?.areas).toEqual(['Naroda']);
  });
  test('dispatcher-confirmed location wins until the caller clearly gives a newer place', () => {
    const lines = [caller('Accident Isanpur mein hua', 1)];
    const d = { areas: ['Maninagar'], landmark: 'LG Hospital', text: 'Maninagar · LG Hospital', afterT: 2 };
    expect(deriveLocations(lines, { dispatcherLocation: d }).incident?.areas).toEqual(['Maninagar']);
    const later = [...lines, caller('Sorry, accident Vatva mein hua', 5)];
    expect(deriveLocations(later, { dispatcherLocation: d }).incident?.areas).toEqual(['Vatva']);
  });
});

describe('pan-India offline gazetteer & map zoom', () => {
  test('matches Bengaluru and deduplicates Koramangala + Bengaluru without false ambiguity', () => {
    const p1 = deriveLocations([caller('Road accident in Bengaluru', 1)]);
    expect(p1.incident?.areas).toEqual(['Bengaluru']);
    expect(geoFor('Bengaluru')).not.toBeNull();

    const p2 = deriveLocations([caller('Accident in Koramangala, Bengaluru', 2)]);
    expect(p2.incident?.areas).toEqual(['Koramangala']);
    expect(p2.incident?.precision).not.toBe('ambiguous');
    expect(geoFor('Koramangala')).not.toBeNull();
  });

  test('matches Mumbai, Delhi, Hyderabad and keeps cross-city caller vs incident separate', () => {
    const m = deriveLocations([caller('Andheri West, Mumbai mein accident', 1)]);
    expect(m.incident?.areas).toEqual(['Andheri']);
    expect(geoFor('Andheri')).not.toBeNull();

    const d = deriveLocations([caller('Patient collapsed in Connaught Place Delhi', 1)]);
    expect(d.incident?.areas).toEqual(['Connaught Place']);
    expect(geoFor('Connaught Place')).not.toBeNull();

    const h = deriveLocations([caller('Main Mumbai mein hoon, mere bhai ka accident Bengaluru mein hua', 1)]);
    expect(h.caller?.areas).toEqual(['Mumbai']);
    expect(h.incident?.areas).toEqual(['Bengaluru']);
  });
});
