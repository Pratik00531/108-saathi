import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function loadCurrentModules() {
  const outDir = join(tmpdir(), `108-saathi-preflight-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const entry = join(outDir, 'entry.ts');
  writeFileSync(
    entry,
    `
    export { caseReducer, initialCase, usable } from '${join(process.cwd(), 'src/engine/caseState.ts').replace(/\\/g, '/')}';
    export { computeUrgency, matchProtocols } from '${join(process.cwd(), 'src/engine/decisions.ts').replace(/\\/g, '/')}';
    export { StreamingIntelligenceSession } from '${join(process.cwd(), 'src/engine/streamingPipeline.ts').replace(/\\/g, '/')}';
    export { VoiceActivityDetector } from '${join(process.cwd(), 'src/voice/vad.ts').replace(/\\/g, '/')}';
    export { HELDOUT_EVAL_CASES } from '${join(process.cwd(), 'src/data/heldout-eval.ts').replace(/\\/g, '/')}';
    import libraryJson from '${join(process.cwd(), 'src/data/protocol-library.json').replace(/\\/g, '/')}';
    export const LIBRARY = libraryJson;
    `,
  );
  const bundlePath = join(outDir, 'bundle.mjs');
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: bundlePath });
  const mod = await import(pathToFileURL(bundlePath).href);
  return { mod, cleanup: () => rmSync(outDir, { recursive: true, force: true }) };
}

function makeSignal({ freqs, amps, noiseAmp = 0, durationMs = 800, zcrNoise = 0 }) {
  const sr = 16000;
  const n = Math.round((durationMs * sr) / 1000);
  const out = new Float32Array(n);
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let s = 0;
    for (let k = 0; k < freqs.length; k++) s += amps[k] * Math.sin(2 * Math.PI * freqs[k] * t);
    if (noiseAmp > 0) s += noiseAmp * Math.sin(2 * Math.PI * 95 * t);
    if (zcrNoise > 0) s += zcrNoise * rand();
    out[i] = Math.max(-1, Math.min(1, s));
  }
  return out;
}

export function auditVadProfiles(VoiceActivityDetector) {
  const profiles = [
    { name: 'normal_speech_450hz', expectActive: true, signal: makeSignal({ freqs: [450, 1100, 1900], amps: [0.12, 0.08, 0.04] }) },
    { name: 'male_fundamental_130hz', expectActive: true, signal: makeSignal({ freqs: [130, 260], amps: [0.14, 0.05] }) },
    { name: 'whispered_speech_low_amp_high_zcr', expectActive: true, signal: makeSignal({ freqs: [1800, 2800], amps: [0.004, 0.003], zcrNoise: 0.011 }) },
    { name: 'distressed_crying_gasp_500hz', expectActive: true, signal: makeSignal({ freqs: [520, 950], amps: [0.015, 0.01] }) },
    { name: 'traffic_rumble_95hz_only', expectActive: false, signal: makeSignal({ freqs: [95, 140], amps: [0.09, 0.04] }) },
    { name: 'speech_plus_traffic_6db', expectActive: true, signal: makeSignal({ freqs: [420, 1050], amps: [0.09, 0.06], noiseAmp: 0.05 }) },
  ];

  return profiles.map((p) => {
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100, hangoverMs: 350 });
    const frameLen = 1600;
    let activeFrames = 0;
    let totalFrames = 0;
    for (let off = 0; off + frameLen <= p.signal.length; off += frameLen) {
      totalFrames++;
      const res = vad.processFrame(p.signal.subarray(off, off + frameLen));
      if (res.vadActive) activeFrames++;
    }
    const detected = activeFrames > 0;
    return {
      profile: p.name,
      expectActive: p.expectActive,
      detected,
      activeFrames,
      totalFrames,
      passed: detected === p.expectActive,
    };
  });
}

export function evaluateHeldout(mod) {
  const { caseReducer, initialCase, computeUrgency, matchProtocols, StreamingIntelligenceSession, HELDOUT_EVAL_CASES, LIBRARY } = mod;
  const results = [];
  let totalFieldChecks = 0;
  let passedFieldChecks = 0;
  let falsePositives = 0;
  let missedNegations = 0;
  let negationTotal = 0;
  let correctionPassed = 0;
  let correctionTotal = 0;
  const severityErrors = { P0_LIFE_THREATENING: 0, P1_DISPATCH_DELAY: 0, P2_TRIAGE_DEGRADATION: 0, P3_LOW_IMPACT: 0 };

  for (const hc of HELDOUT_EVAL_CASES) {
    let state = initialCase(0);
    const session = new StreamingIntelligenceSession({
      dispatch: (a) => {
        state = caseReducer(state, a);
      },
      getState: () => state,
    });

    let interimTriggeredProtocolOrHeard = false;
    for (const turn of hc.turns) {
      if (turn.interimBeforeRevision) {
        session.handleInterim({
          utteranceId: turn.id,
          speaker: turn.speaker,
          text: turn.interimBeforeRevision,
          lang: turn.lang,
          confidence: turn.confidence,
        });
        session.handleInterim({
          utteranceId: turn.id,
          speaker: turn.speaker,
          text: turn.interimBeforeRevision,
          lang: turn.lang,
          confidence: turn.confidence,
        });
        const interimHeard = Object.values(state.fields).some((f) => f.status === 'heard');
        const interimProts = matchProtocols(state.fields, LIBRARY, state.rejectedProtocols);
        if (interimHeard || interimProts.length > 0) interimTriggeredProtocolOrHeard = true;
      }
      session.handleFinal({
        utteranceId: turn.id,
        line: { t: turn.t, speaker: turn.speaker, lang: turn.lang, confidence: turn.confidence, text: turn.text },
      });
    }

    const failures = [];
    if (hc.expected.fields) {
      for (const [k, exp] of Object.entries(hc.expected.fields)) {
        totalFieldChecks++;
        const actual = state.fields[k];
        const valOk = exp.value === null ? actual.value === null : Boolean(actual.value && actual.value.includes(exp.value));
        const statusOk = exp.status ? actual.status === exp.status : true;
        if (valOk && statusOk) {
          passedFieldChecks++;
        } else {
          failures.push(`${k}: expected (${exp.value}, ${exp.status}) got (${actual.value}, ${actual.status})`);
          if (actual.value !== null && exp.value === null) falsePositives++;
        }
        if (hc.category === 'negation_trap') {
          negationTotal++;
          if (valOk && statusOk) passedFieldChecks, negationTotal; // tracked below
        }
      }
    }
    if (hc.category === 'negation_trap') {
      const okAll = failures.length === 0 && (!hc.expected.urgency || computeUrgency(state.fields).level === hc.expected.urgency);
      if (!okAll) missedNegations++;
    }
    if (hc.category === 'delayed_correction' || hc.number === 2) {
      correctionTotal++;
      if (failures.length === 0) correctionPassed++;
    }
    if (hc.expected.forbiddenValues) {
      for (const [fk, banned] of Object.entries(hc.expected.forbiddenValues)) {
        const val = state.fields[fk].value;
        for (const b of banned) {
          if (val && val.includes(b)) {
            falsePositives++;
            failures.push(`${fk}: forbidden value "${b}" appeared in "${val}"`);
          }
        }
      }
    }
    if (hc.expected.urgency) {
      const u = computeUrgency(state.fields).level;
      if (u !== hc.expected.urgency) {
        failures.push(`urgency: expected ${hc.expected.urgency} got ${u}`);
      }
    }
    if (hc.expected.mustNotTriggerProtocolBeforeFinal && interimTriggeredProtocolOrHeard) {
      failures.push('AUD-01: interim hypothesis set heard/usable status or triggered protocol before final ASR');
    }

    if (failures.length > 0) severityErrors[hc.severity]++;
    results.push({ id: hc.id, number: hc.number, category: hc.category, severity: hc.severity, passed: failures.length === 0, failures });
  }

  return {
    totalCases: HELDOUT_EVAL_CASES.length,
    passedCases: results.filter((r) => r.passed).length,
    fieldAccuracyPct: Number(((passedFieldChecks / Math.max(1, totalFieldChecks)) * 100).toFixed(1)),
    falsePositives,
    missedNegationCases: missedNegations,
    correctionAccuracyPct: Number(((correctionPassed / Math.max(1, correctionTotal)) * 100).toFixed(1)),
    severityErrors,
    cases: results,
  };
}

async function main() {
  const { mod, cleanup } = await loadCurrentModules();
  try {
    const vadAudit = auditVadProfiles(mod.VoiceActivityDetector);
    const heldout = evaluateHeldout(mod);
    const snapshot = { generatedAt: new Date().toISOString(), vadAudit, heldout };
    mkdirSync('docs', { recursive: true });
    writeFileSync('docs/audit-prefix-snapshot.json', JSON.stringify(snapshot, null, 2));
    console.log('=== PRE-FIX VAD AUDIT ===');
    console.table(vadAudit);
    console.log('=== PRE-FIX HELD-OUT EVAL ===');
    console.log(JSON.stringify({ ...heldout, cases: heldout.cases.filter((c) => !c.passed) }, null, 2));
  } finally {
    cleanup();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
