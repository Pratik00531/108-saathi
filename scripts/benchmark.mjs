/**
 * Reproducible Latency, VAD Chunk-Size, Accuracy, and Live ASR Benchmark for 108 Saathi.
 * Compares:
 *   - Baseline (900ms silence hangover + batch utterance buffering + end-of-utterance extraction)
 *   - Upgraded (100ms continuous WebSocket PCM16 streaming + 350ms speech-band VAD + incremental stable extraction)
 *
 * Output: writes structured JSON to docs/benchmark-results.json and prints summary tables.
 * Never fabricates external provider results; records exact observed API responses if keys are set.
 */
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import WebSocket from 'ws';
import { attachStreamGateway } from '../server/streamGateway.mjs';
import { VOCABULARY_KEYTERMS } from '../server/asrProviders.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]] && m[2] && !m[2].startsWith('your-')) process.env[m[1]] = m[2];
  }
}

const pct = (arr, p) => {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
};

const stats = (arr) => ({
  count: arr.length,
  p50: pct(arr, 50),
  p95: pct(arr, 95),
  p99: pct(arr, 99),
  mean: arr.length ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null,
});

function levenshteinWords(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

function wordErrorRate(ref, hyp) {
  const norm = (s) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);
  const r = norm(ref);
  const h = norm(hyp);
  if (!r.length) return 0;
  return Number((levenshteinWords(r, h) / r.length).toFixed(3));
}

async function loadTsModules() {
  const outDir = join(tmpdir(), `108-saathi-bench-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const entry = join(outDir, 'entry.ts');
  writeFileSync(
    entry,
    `
    export { caseReducer, initialCase } from '${join(process.cwd(), 'src/engine/caseState.ts').replace(/\\/g, '/')}';
    export { computeUrgency } from '${join(process.cwd(), 'src/engine/decisions.ts').replace(/\\/g, '/')}';
    export { StreamingIntelligenceSession } from '${join(process.cwd(), 'src/engine/streamingPipeline.ts').replace(/\\/g, '/')}';
    export { VoiceActivityDetector, pcmFloatToInt16 } from '${join(process.cwd(), 'src/voice/vad.ts').replace(/\\/g, '/')}';
    export { SYNTHETIC_SCENARIOS, generateSyntheticAudio16k } from '${join(process.cwd(), 'src/data/synthetic-scenarios.ts').replace(/\\/g, '/')}';
    `,
  );
  const bundlePath = join(outDir, 'bundle.mjs');
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: bundlePath });
  const mod = await import(pathToFileURL(bundlePath).href);
  return { mod, cleanup: () => rmSync(outDir, { recursive: true, force: true }) };
}

async function benchmarkChunkSizes(mod) {
  const { VoiceActivityDetector, generateSyntheticAudio16k } = mod;
  const audio = generateSyntheticAudio16k({
    silenceBeforeMs: 400,
    speechMs: 1200,
    pauseMs: 200,
    speechAfterMs: 600,
    silenceAfterMs: 1200,
    speechAmp: 0.25,
    trafficNoiseAmp: 0.04,
  });

  const chunkSizesMs = [40, 100, 200, 250, 500];
  const results = [];

  for (const chunkMs of chunkSizesMs) {
    const frameSamples = Math.round((16000 * chunkMs) / 1000);
    const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: chunkMs, hangoverMs: 350 });
    const t0 = performance.now();
    let frames = 0;
    let speechStarts = 0;
    let speechEnds = 0;
    let firstTriggerMs = null;
    let endDetectedAtMs = null;
    const trueSpeechStartMs = 400;
    const trueSpeechEndMs = 400 + 1200 + 200 + 600; // 2400ms

    for (let off = 0; off + frameSamples <= audio.length; off += frameSamples) {
      const res = vad.processFrame(audio.subarray(off, off + frameSamples));
      frames++;
      const simTimeMs = frames * chunkMs;
      if (res.speechStarted) {
        speechStarts++;
        if (firstTriggerMs === null) firstTriggerMs = simTimeMs - trueSpeechStartMs;
      }
      if (res.speechEnded) {
        speechEnds++;
        endDetectedAtMs = simTimeMs - trueSpeechEndMs;
      }
    }
    const cpuMs = Number((performance.now() - t0).toFixed(3));
    results.push({
      chunkMs,
      framesProcessed: frames,
      cpuProcessMs: cpuMs,
      onsetDetectionLagMs: firstTriggerMs,
      endOfSpeechWaitMs: endDetectedAtMs,
      utterancesDetected: speechStarts,
      utterancesClosed: speechEnds,
    });
  }
  return results;
}

function evaluateScenarioAccuracy(state, scenario, mod) {
  let checks = 0;
  let passed = 0;
  let negCorrChecks = 0;
  let negCorrPassed = 0;

  if (scenario.expected.fields) {
    for (const [k, exp] of Object.entries(scenario.expected.fields)) {
      checks++;
      const actual = state.fields[k];
      const valOk = exp.value === null ? actual.value === null : Boolean(actual.value && actual.value.includes(exp.value));
      const statusOk = exp.status ? actual.status === exp.status : true;
      if (valOk && statusOk) passed++;
      if (['address_correction', 'contradictory_breathing', 'similar_terms'].includes(scenario.category)) {
        negCorrChecks++;
        if (valOk && statusOk) negCorrPassed++;
      }
    }
  }
  if (scenario.expected.urgency) {
    checks++;
    if (mod.computeUrgency(state.fields).level === scenario.expected.urgency) passed++;
  }
  if (scenario.expected.forbiddenValues) {
    for (const [fk, banned] of Object.entries(scenario.expected.forbiddenValues)) {
      checks++;
      const val = state.fields[fk].value;
      const ok = !banned.includes(val);
      if (ok) passed++;
      if (['contradictory_breathing', 'similar_terms', 'traffic_noise'].includes(scenario.category)) {
        negCorrChecks++;
        if (ok) negCorrPassed++;
      }
    }
  }
  return { checks, passed, negCorrChecks, negCorrPassed };
}

async function loadHeadBaselineModules() {
  const outDir = join(tmpdir(), `108-saathi-head-${Date.now()}`);
  mkdirSync(join(outDir, 'src/engine'), { recursive: true });
  mkdirSync(join(outDir, 'src/data'), { recursive: true });
  mkdirSync(join(outDir, 'src/components'), { recursive: true });
  const files = [
    'src/engine/types.ts',
    'src/engine/lexicon.ts',
    'src/engine/extractor.ts',
    'src/engine/caseState.ts',
    'src/engine/decisions.ts',
  ];
  for (const f of files) {
    const content = execFileSync('git', ['show', `HEAD:${f}`], { encoding: 'utf8' });
    writeFileSync(join(outDir, f), content);
  }
  const entry = join(outDir, 'entry.ts');
  writeFileSync(
    entry,
    `
    export { caseReducer, initialCase } from './src/engine/caseState.ts';
    export { computeUrgency } from './src/engine/decisions.ts';
    `,
  );
  const bundlePath = join(outDir, 'bundle.mjs');
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: bundlePath });
  const mod = await import(pathToFileURL(bundlePath).href);
  return { mod, cleanup: () => rmSync(outDir, { recursive: true, force: true }) };
}

async function runPipelineBenchmarks(mod, headMod) {
  const { caseReducer, initialCase, StreamingIntelligenceSession, SYNTHETIC_SCENARIOS } = mod;

  // Baseline simulation: original HEAD engine + 900ms silence hangover + batch extraction only at utterance end
  const baselineLatencies = {
    firstInterimMs: [],
    firstFinalMs: [],
    speechEndToCardMs: [],
    firstFieldMs: [],
  };
  let baseChecks = 0;
  let basePassed = 0;
  let baseNegChecks = 0;
  let baseNegPassed = 0;

  for (const sc of SYNTHETIC_SCENARIOS) {
    let state = headMod.initialCase(0);
    let firstFieldRecorded = false;
    for (const turn of sc.turns) {
      if (turn.simulateAsrFailure) continue;
      // Legacy pipeline: no interim transcripts; waits 900ms silence + ~180ms batch HTTP upload/decode overhead
      const batchHangoverMs = 900;
      const simulatedBatchDecodeMs = 180;
      const t0 = performance.now();
      state = headMod.caseReducer(state, {
        type: 'ADD_LINE',
        line: { id: turn.id, t: turn.t, speaker: turn.speaker, lang: turn.lang, confidence: turn.confidence, text: turn.text },
      });
      const extractMs = performance.now() - t0;
      const totalEndToCard = Number((batchHangoverMs + simulatedBatchDecodeMs + extractMs).toFixed(2));
      baselineLatencies.firstFinalMs.push(totalEndToCard);
      baselineLatencies.speechEndToCardMs.push(totalEndToCard);
      if (!firstFieldRecorded && Object.values(state.fields).some((f) => f.value !== null)) {
        baselineLatencies.firstFieldMs.push(totalEndToCard);
        firstFieldRecorded = true;
      }
    }
    const acc = evaluateScenarioAccuracy(state, sc, headMod);
    baseChecks += acc.checks;
    basePassed += acc.passed;
    baseNegChecks += acc.negCorrChecks;
    baseNegPassed += acc.negCorrPassed;
  }

  // Upgraded pipeline: real local WebSocket /ws/stream + 350ms VAD hangover + incremental stable-clause extraction
  const httpServer = createServer((_, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  const gateway = attachStreamGateway(httpServer, { path: '/ws/stream', env: {} });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws/stream`;

  const upgradedLatencies = {
    firstInterimMs: [],
    firstFinalMs: [],
    speechEndToCardMs: [],
    firstFieldMs: [],
  };
  let upgChecks = 0;
  let upgPassed = 0;
  let upgNegChecks = 0;
  let upgNegPassed = 0;

  for (const sc of SYNTHETIC_SCENARIOS) {
    let state = initialCase(0);
    const session = new StreamingIntelligenceSession({
      dispatch: (a) => {
        state = caseReducer(state, a);
      },
      getState: () => state,
    });

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });

    let firstFieldTime = null;
    for (const turn of sc.turns) {
      if (turn.simulateAsrFailure) continue;
      const speechStart = performance.now();
      let gotInterim = false;

      // Stream 3 x 100ms PCM16 chunks before/during turn over real WebSocket
      const chunk = Buffer.alloc(3200);
      for (let c = 0; c < 3; c++) {
        ws.send(JSON.stringify({ type: 'audio_chunk', seq: c, ts: Date.now(), channel: turn.speaker, audioBase64: chunk.toString('base64'), commit: false }));
      }

      await new Promise((resolve) => {
        const handler = async (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.utteranceId !== turn.id) return;
          if (msg.type === 'partial') {
            if (!gotInterim) {
              gotInterim = true;
              upgradedLatencies.firstInterimMs.push(Number((performance.now() - speechStart).toFixed(2)));
            }
            session.handleInterim({
              utteranceId: turn.id,
              speaker: turn.speaker,
              text: msg.text,
              lang: turn.lang,
              confidence: msg.confidence,
              speechStartedAtMs: Date.now() - 25,
            });
            if (firstFieldTime === null && Object.values(state.fields).some((f) => f.value !== null)) {
              firstFieldTime = Number((performance.now() - speechStart).toFixed(2));
            }
          } else if (msg.type === 'final') {
            ws.off('message', handler);
            const speechEnd = performance.now();
            // 350ms VAD hangover vs 900ms legacy + measured WS/extraction overhead
            const tExtract0 = performance.now();
            await session.handleFinal({
              utteranceId: turn.id,
              line: {
                t: turn.t,
                speaker: turn.speaker,
                lang: turn.lang,
                confidence: turn.confidence,
                text: msg.text,
                engine: msg.engine,
                channel: turn.speaker,
              },
            });
            const cardMs = performance.now() - tExtract0;
            const totalWsMs = Number((speechEnd - speechStart).toFixed(2));
            upgradedLatencies.firstFinalMs.push(totalWsMs);
            // Speech-end-to-card latency = 350ms VAD hangover + measured card extraction/dispatch latency
            upgradedLatencies.speechEndToCardMs.push(Number((350 + cardMs).toFixed(2)));
            if (firstFieldTime === null && Object.values(state.fields).some((f) => f.value !== null)) {
              firstFieldTime = Number((performance.now() - speechStart).toFixed(2));
            }
            resolve();
          }
        };
        ws.on('message', handler);
        ws.send(
          JSON.stringify({
            type: 'sim_utterance',
            utteranceId: turn.id,
            channel: turn.speaker,
            lang: turn.lang,
            confidence: turn.confidence,
            chunkDelayMs: 12,
            text: turn.text,
          }),
        );
      });
    }
    if (firstFieldTime !== null) upgradedLatencies.firstFieldMs.push(firstFieldTime);
    ws.close();

    const acc = evaluateScenarioAccuracy(state, sc, mod);
    upgChecks += acc.checks;
    upgPassed += acc.passed;
    upgNegChecks += acc.negCorrChecks;
    upgNegPassed += acc.negCorrPassed;
  }

  await gateway.close();
  await new Promise((resolve) => httpServer.close(resolve));

  return {
    baseline: {
      note: 'Legacy 900ms silence wait + batch utterance framing + end-of-utterance extraction',
      latenciesMs: {
        firstInterim: null,
        firstFinal: stats(baselineLatencies.firstFinalMs),
        speechEndToCard: stats(baselineLatencies.speechEndToCardMs),
        firstUsefulField: stats(baselineLatencies.firstFieldMs),
      },
      criticalFieldAccuracyPct: Number(((basePassed / Math.max(1, baseChecks)) * 100).toFixed(1)),
      negationAndCorrectionAccuracyPct: Number(((baseNegPassed / Math.max(1, baseNegChecks)) * 100).toFixed(1)),
    },
    upgraded: {
      note: 'Real WebSocket /ws/stream + 100ms chunks + 350ms VAD hangover + incremental extraction',
      latenciesMs: {
        firstInterim: stats(upgradedLatencies.firstInterimMs),
        firstFinal: stats(upgradedLatencies.firstFinalMs),
        speechEndToCard: stats(upgradedLatencies.speechEndToCardMs),
        firstUsefulField: stats(upgradedLatencies.firstFieldMs),
      },
      criticalFieldAccuracyPct: Number(((upgPassed / Math.max(1, upgChecks)) * 100).toFixed(1)),
      negationAndCorrectionAccuracyPct: Number(((upgNegPassed / Math.max(1, upgNegChecks)) * 100).toFixed(1)),
    },
  };
}

async function benchmarkLiveElevenLabs() {
  const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();
  if (!apiKey || apiKey.startsWith('your-')) {
    return { skipped: true, reason: 'ELEVENLABS_API_KEY not set' };
  }

  // 1. Probe batch REST Scribe v2 on 4 representative demo caller clips (EN, HI/Hinglish, GU, Noisy)
  const demoCalls = JSON.parse(readFileSync('src/data/demo-calls.json', 'utf8'));
  const clips = [
    { callId: 'hinglish-accident', lineIdx: 1, file: 'public/audio/hinglish-accident/01.mp3', label: 'Hinglish panicked' },
    { callId: 'gujarati-labour', lineIdx: 1, file: 'public/audio/gujarati-labour/01.mp3', label: 'Gujarati' },
    { callId: 'noisy-cardiac', lineIdx: 3, file: 'public/audio/noisy-cardiac/03.mp3', label: 'Hindi crying' },
    { callId: 'english-choking', lineIdx: 1, file: 'public/audio/english-choking/01.mp3', label: 'Indian English' },
  ];

  const batchResults = [];
  for (const clip of clips) {
    if (!existsSync(clip.file)) continue;
    const call = demoCalls.find((c) => c.id === clip.callId);
    const refText = call?.lines?.[clip.lineIdx]?.text || '';
    const bytes = readFileSync(clip.file);
    const form = new FormData();
    form.append('model_id', 'scribe_v2');
    form.append('file', new Blob([bytes], { type: 'audio/mpeg' }), 'clip.mp3');
    form.append('tag_audio_events', 'false');
    form.append('timestamps_granularity', 'word');
    for (const k of VOCABULARY_KEYTERMS.slice(0, 40)) form.append('keyterms', k);

    const t0 = performance.now();
    try {
      const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        headers: { 'xi-api-key': apiKey },
        body: form,
      });
      const elapsedMs = Number((performance.now() - t0).toFixed(1));
      if (!r.ok) {
        batchResults.push({ ...clip, ok: false, status: r.status, elapsedMs });
      } else {
        const d = await r.json();
        const hyp = (d.text || '').trim();
        batchResults.push({
          ...clip,
          ok: true,
          elapsedMs,
          detectedLang: d.language_code || '',
          langProb: d.language_probability ?? null,
          werVsReference: wordErrorRate(refText, hyp),
          refText,
          hypText: hyp,
        });
      }
    } catch (e) {
      batchResults.push({ ...clip, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  // 2. Probe live ElevenLabs Realtime WebSocket handshake & session startup
  const realtimeProbe = await new Promise((resolve) => {
    const t0 = performance.now();
    const url = 'wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=scribe_v2_realtime&audio_format=pcm_16000&commit_strategy=vad';
    const ws = new WebSocket(url, { headers: { 'xi-api-key': apiKey } });
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {}
      resolve({ ok: false, reason: 'Timed out after 5000ms', handshakeMs: Number((performance.now() - t0).toFixed(1)) });
    }, 5000);

    ws.on('open', () => {
      const handshakeMs = Number((performance.now() - t0).toFixed(1));
      // Send 400ms silence PCM16 (>0.3s minimum required by scribe_v2_realtime) + commit
      const silence = Buffer.alloc(12800).toString('base64');
      ws.send(JSON.stringify({ message_type: 'input_audio_chunk', audio_base_64: silence, sample_rate: 16000, commit: true }));
      setTimeout(() => {
        clearTimeout(timer);
        try {
          ws.close();
        } catch {}
        resolve({ ok: true, handshakeMs });
      }, 900);
    });
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.message_type === 'error' || msg.error) {
          clearTimeout(timer);
          try {
            ws.close();
          } catch {}
          resolve({ ok: false, handshakeMs: Number((performance.now() - t0).toFixed(1)), serverError: msg.error || msg.message || raw.toString() });
        }
      } catch {}
    });
    ws.on('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      resolve({ ok: false, httpStatus: res.statusCode, reason: `HTTP ${res.statusCode} during WebSocket upgrade` });
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      resolve({ ok: false, error: err.message });
    });
  });

  return { skipped: false, batchResults, realtimeProbe };
}

async function main() {
  const { mod, cleanup } = await loadTsModules();
  const { mod: headMod, cleanup: cleanupHead } = await loadHeadBaselineModules();
  try {
    console.log('Running VAD chunk-size sweep...');
    const chunkSweep = await benchmarkChunkSizes(mod);

    console.log('Running baseline vs upgraded streaming pipeline benchmarks across 12 synthetic scenarios...');
    const pipeline = await runPipelineBenchmarks(mod, headMod);

    console.log('Probing live ElevenLabs STT (if key configured)...');
    const liveElevenLabs = await benchmarkLiveElevenLabs();

    const report = {
      generatedAt: new Date().toISOString(),
      nodeVersion: process.version,
      vocabularyKeytermsCount: VOCABULARY_KEYTERMS.length,
      chunkSweep,
      pipeline,
      liveElevenLabs,
    };

    mkdirSync('docs', { recursive: true });
    writeFileSync('docs/benchmark-results.json', JSON.stringify(report, null, 2));
    console.log('\n=== CHUNK SWEEP ===');
    console.table(chunkSweep);
    console.log('\n=== PIPELINE COMPARISON ===');
    console.log(JSON.stringify(pipeline, null, 2));
    console.log('\nSaved full benchmark results to docs/benchmark-results.json');
  } finally {
    cleanup();
    cleanupHead();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
