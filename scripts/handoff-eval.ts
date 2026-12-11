/**
 * 4-case evaluation of the location model + simulated crew handoff.
 * Run: npx vite-node scripts/handoff-eval.ts   (writes docs/handoff-eval-results.json)
 *
 * HONESTY RULES
 *  - All cases are SYNTHETIC transcripts. No real calls, no real ambulances.
 *  - Human reaction times (dispatcher approve, crew tap, reconnect) are SCRIPTED INPUTS, not results.
 *  - "Manual relay" is a STRUCTURAL MODEL with stated assumptions, not a measurement of real 108 staff.
 *  - What is measured: correctness of the location picture, whether a wrong place could be auto-pinned,
 *    how many cases end with the crew on an old pin, how many moments the crew held an old pin while the
 *    dispatcher screen said everything was fine ("silent stale"), and code latency.
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { deriveLocations } from '../src/engine/locationModel';
import { handoffReducer, handoffStatus, initialHandoff, latestVersion, type HandoffAction, type HandoffState } from '../src/engine/handoff';
import { geoFor } from '../src/data/areaGeo';
import type { TranscriptLine } from '../src/engine/types';

let n = 0;
const C = (t: number, text: string, confidence = 0.9): TranscriptLine => ({ id: `e${++n}`, t, speaker: 'caller', text, lang: 'mix', confidence });
const D = (t: number, text: string): TranscriptLine => ({ id: `e${++n}`, t, speaker: 'dispatcher', text, lang: 'hi', confidence: 1 });

type Ev = { t: number; line?: TranscriptLine; do?: 'dispatch' | 'approve' | 'crew_offline' | 'crew_online' | 'crew_ack' };
interface Case {
  id: string;
  title: string;
  events: Ev[];
  expect: { caller?: string[] | null; incident?: string[] | null; mustNotAutoPin?: boolean; finalIncident?: string[] };
}

const CASES: Case[] = [
  {
    id: 'A-caller-not-incident',
    title: 'Caller is in Maninagar, accident is in Isanpur',
    events: [
      { t: 0, line: D(0, '108, aapki kya emergency hai?') },
      { t: 3, line: C(3, 'Main Maninagar mein hoon, mere bhai ka accident Isanpur mein hua hai') },
      { t: 12, line: C(12, 'Isanpur BRTS bus stand ke paas, wo road pe pada hai') },
      { t: 17, do: 'dispatch' },
      { t: 40, do: 'crew_ack' },
    ],
    expect: { caller: ['Maninagar'], incident: ['Isanpur'], finalIncident: ['Isanpur'] },
  },
  {
    id: 'B-ambiguous-landmark',
    title: 'Landmark without area, then two areas — must not auto-pin',
    events: [
      { t: 0, line: C(0, 'Papa gir gaye, Shiv mandir ke paas') },
      { t: 6, do: 'dispatch' },
      { t: 8, line: C(8, 'accident Isanpur ya Iscon pe hua, shayad') },
      { t: 12, do: 'dispatch' },
    ],
    expect: { incident: ['Isanpur', 'Iscon'], mustNotAutoPin: true },
  },
  {
    id: 'C-correction-after-dispatch',
    title: 'Correction after dispatch, crew online',
    events: [
      { t: 0, line: C(0, 'Accident Isanpur mein hua, BRTS bus stand ke paas') },
      { t: 5, do: 'dispatch' },
      { t: 20, do: 'crew_ack' },
      { t: 30, line: C(30, 'Sorry, galti se bola. Accident Vatva mein hua, GIDC gate number 2 ke saamne') },
      { t: 38, do: 'approve' },
      { t: 50, do: 'crew_ack' },
    ],
    expect: { finalIncident: ['Vatva'] },
  },
  {
    id: 'D-crew-offline-reconnect',
    title: 'Correction while crew tablet is offline, then reconnect',
    events: [
      { t: 0, line: C(0, 'Accident Isanpur mein hua, BRTS bus stand ke paas') },
      { t: 5, do: 'dispatch' },
      { t: 20, do: 'crew_ack' },
      { t: 25, do: 'crew_offline' },
      { t: 30, line: C(30, 'Sorry, galti se bola. Accident Vatva mein hua, GIDC gate number 2 ke saamne') },
      { t: 38, do: 'approve' },
      { t: 70, do: 'crew_online' },
      { t: 80, do: 'crew_ack' },
    ],
    expect: { finalIncident: ['Vatva'] },
  },
];

interface Result {
  id: string;
  title: string;
  locationCorrect: boolean;
  wrongAutoPin: boolean;
  saathi: { endsWithCrewOnOldPin: boolean; silentStaleSteps: number; correctionToAckSec: number | null; staleVisibleToDispatcher: boolean };
  manualRelayModel: { endsWithCrewOnOldPin: boolean; silentStaleSteps: number };
  codeLatencyMs: number;
}

function runSaathi(c: Case) {
  let s: HandoffState = initialHandoff();
  const lines: TranscriptLine[] = [];
  let wrongAutoPin = false;
  let silent = 0;
  let staleVisible = false;
  let correctionAt: number | null = null;
  let ackAt: number | null = null;
  let latency = 0;
  const truth = c.expect.finalIncident;

  for (const ev of c.events) {
    const t0 = performance.now();
    if (ev.line) lines.push(ev.line);
    const pic = deriveLocations(lines);
    const inc = pic.incident;
    const acts: HandoffAction[] = [];
    if (ev.do === 'dispatch' && !latestVersion(s)) {
      const areas = inc?.areas.filter((a) => geoFor(a)) ?? [];
      // same rule as the UI: only one known area and not ambiguous
      if (inc && areas.length === 1 && inc.precision !== 'ambiguous') {
        acts.push({ type: 'DISPATCH', at: ev.t, pin: { areas, landmark: inc.landmark, lat: null, lng: null, sourceLineId: inc.lineId, sourceSnippet: inc.snippet } });
      }
    }
    if (ev.line && latestVersion(s) && inc && inc.areas.length) {
      acts.push({ type: 'PROPOSE', proposal: { areas: inc.areas, landmark: inc.landmark, lineId: inc.lineId, snippet: inc.snippet, proposedAt: ev.t } });
    }
    if (ev.do === 'approve' && s.proposal) acts.push({ type: 'APPROVE', at: ev.t, lat: null, lng: null });
    if (ev.do === 'crew_offline') acts.push({ type: 'CREW_OFFLINE', at: ev.t });
    if (ev.do === 'crew_online') acts.push({ type: 'CREW_ONLINE', at: ev.t });
    if (ev.do === 'crew_ack' && s.crewHasVersion !== null) acts.push({ type: 'CREW_ACK', version: s.crewHasVersion, at: ev.t });
    for (const a of acts) {
      const before = latestVersion(s);
      s = handoffReducer(s, a);
      if (a.type === 'PROPOSE' && s.proposal && correctionAt === null) correctionAt = a.proposal.proposedAt;
      if (a.type === 'CREW_ACK' && before && s.crewAckedVersion === before.version && correctionAt !== null) ackAt = a.at;
    }
    latency += performance.now() - t0;

    const latest = latestVersion(s);
    if (c.expect.mustNotAutoPin && latest) wrongAutoPin = true;
    if (latest) {
      const crewStale = s.crewHasVersion !== latest.version || s.proposal !== null;
      const st = handoffStatus(s);
      if (crewStale && st === 'acked' && !s.proposal) silent++;
      if (st === 'crew_offline_stale') staleVisible = true;
    }
  }
  const latest = latestVersion(s);
  const crewPin = s.versions.find((v) => v.version === s.crewHasVersion);
  const endsOld = Boolean(truth && latest && (!crewPin || crewPin.areas.join('|') !== truth.join('|')));
  return { s, lines, wrongAutoPin, silent, staleVisible, endsOld, corrToAck: correctionAt !== null && ackAt !== null ? ackAt - correctionAt : null, latency };
}

/**
 * MANUAL RELAY — structural model, ASSUMPTIONS:
 *  (1) dispatcher relays every correction by voice/radio once, at the same time Saathi's dispatcher approves;
 *  (2) a relay sent while the crew is unreachable is lost (no retry, no delivery tracking);
 *  (3) there is no acknowledgement signal, so the dispatcher screen never shows "stale".
 * Change these and the numbers change — they are NOT measurements of real 108 staff.
 */
function runManual(c: Case) {
  let crewPin: string[] | null = null;
  let truthNow: string[] | null = null;
  let online = true;
  let silent = 0;
  const lines: TranscriptLine[] = [];
  for (const ev of c.events) {
    if (ev.line) lines.push(ev.line);
    const inc = deriveLocations(lines).incident;
    if (ev.do === 'dispatch' && !crewPin && inc && inc.areas.length === 1 && inc.precision !== 'ambiguous') {
      crewPin = inc.areas;
      truthNow = inc.areas;
    }
    if (ev.do === 'approve' && inc) {
      truthNow = inc.areas;
      if (online) crewPin = inc.areas;
    }
    if (ev.do === 'crew_offline') online = false;
    if (ev.do === 'crew_online') online = true;
    if (crewPin && truthNow && crewPin.join('|') !== truthNow.join('|')) silent++; // no ack signal => always silent
  }
  const truth = c.expect.finalIncident;
  return { endsOld: Boolean(truth && crewPin && crewPin.join('|') !== truth.join('|')), silent };
}

const results: Result[] = CASES.map((c) => {
  const r = runSaathi(c);
  const m = runManual(c);
  const pic = deriveLocations(r.lines);
  const callerOk = c.expect.caller === undefined || JSON.stringify(pic.caller?.areas ?? null) === JSON.stringify(c.expect.caller);
  const incOk = c.expect.incident === undefined || JSON.stringify(pic.incident?.areas ?? null) === JSON.stringify(c.expect.incident);
  return {
    id: c.id,
    title: c.title,
    locationCorrect: callerOk && incOk,
    wrongAutoPin: r.wrongAutoPin,
    saathi: { endsWithCrewOnOldPin: r.endsOld, silentStaleSteps: r.silent, correctionToAckSec: r.corrToAck, staleVisibleToDispatcher: r.staleVisible },
    manualRelayModel: { endsWithCrewOnOldPin: m.endsOld, silentStaleSteps: m.silent },
    codeLatencyMs: Number(r.latency.toFixed(2)),
  };
});

const summary = {
  generatedAt: new Date().toISOString(),
  dataType: 'synthetic transcripts + scripted human actions (NOT real calls)',
  cases: results.length,
  locationPictureCorrect: results.filter((r) => r.locationCorrect).length,
  wrongAutoPins: results.filter((r) => r.wrongAutoPin).length,
  saathi_casesEndingWithCrewOnOldPin: results.filter((r) => r.saathi.endsWithCrewOnOldPin).length,
  manualRelayModel_casesEndingWithCrewOnOldPin: results.filter((r) => r.manualRelayModel.endsWithCrewOnOldPin).length,
  saathi_silentStaleSteps: results.reduce((a, r) => a + r.saathi.silentStaleSteps, 0),
  manualRelayModel_silentStaleSteps: results.reduce((a, r) => a + r.manualRelayModel.silentStaleSteps, 0),
  note: 'correctionToAckSec depends on scripted reconnect/tap times and is reported for transparency only, not as a performance claim.',
};

writeFileSync('docs/handoff-eval-results.json', JSON.stringify({ summary, results }, null, 2) + '\n');
console.table(results.map((r) => ({ case: r.id, location_ok: r.locationCorrect, wrong_auto_pin: r.wrongAutoPin, saathi_old_pin_at_end: r.saathi.endsWithCrewOnOldPin, manual_old_pin_at_end: r.manualRelayModel.endsWithCrewOnOldPin, saathi_silent: r.saathi.silentStaleSteps, manual_silent: r.manualRelayModel.silentStaleSteps, stale_shown: r.saathi.staleVisibleToDispatcher, code_ms: r.codeLatencyMs })));
console.log(summary);
