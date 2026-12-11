/**
 * Independent Three-Tier Audit Benchmark for 108 Saathi.
 * Strictly separates:
 *   Tier 1: Simulated Local WebSocket / DSP / Extractor overhead (explicitly synthetic)
 *   Tier 2: Prerecorded Real Audio (identical MP3->16kHz PCM16 clips streamed via /ws/stream to real cloud ASR & Batch REST)
 *   Tier 3: Live Microphone (marked not executed in headless CLI environment)
 * Plus:
 *   - Multi-profile VAD acoustic audit
 *   - Held-out 18-case unseen evaluation dataset with P0-P3 severity classification
 *
 * Output: docs/audit-results.json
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
import { pcmChunksToWav, VOCABULARY_KEYTERMS } from '../server/asrProviders.mjs';
import { auditVadProfiles, evaluateHeldout } from './audit-preflight.mjs';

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
  const outDir = join(tmpdir(), `108-saathi-audit-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const entry = join(outDir, 'entry.ts');
  writeFileSync(
    entry,
    `
    export { caseReducer, initialCase, usable } from '${join(process.cwd(), 'src/engine/caseState.ts').replace(/\\/g, '/')}';
    export { computeUrgency, matchProtocols } from '${join(process.cwd(), 'src/engine/decisions.ts').replace(/\\/g, '/')}';
    export { extractLine } from '${join(process.cwd(), 'src/engine/extractor.ts').replace(/\\/g, '/')}';
    export { StreamingIntelligenceSession } from '${join(process.cwd(), 'src/engine/streamingPipeline.ts').replace(/\\/g, '/')}';
    export { VoiceActivityDetector } from '${join(process.cwd(), 'src/voice/vad.ts').replace(/\\/g, '/')}';
    export { toLang } from '${join(process.cwd(), 'src/voice/transcribe.ts').replace(/\\/g, '/')}';
    export { HELDOUT_EVAL_CASES } from '${join(process.cwd(), 'src/data/heldout-eval.ts').replace(/\\/g, '/')}';
    export { SYNTHETIC_SCENARIOS } from '${join(process.cwd(), 'src/data/synthetic-scenarios.ts').replace(/\\/g, '/')}';
    import libraryJson from '${join(process.cwd(), 'src/data/protocol-library.json').replace(/\\/g, '/')}';
    export const LIBRARY = libraryJson;
    `,
  );
  const bundlePath = join(outDir, 'bundle.mjs');
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: bundlePath });
  const mod = await import(pathToFileURL(bundlePath).href);
  return { mod, cleanup: () => rmSync(outDir, { recursive: true, force: true }) };
}

function decodeMp3ToPcm16k(mp3Path) {
  return execFileSync('ffmpeg', ['-v', 'quiet', '-i', mp3Path, '-f', 's16le', '-acodec', 'pcm_s16le', '-ac', '1', '-ar', '16000', 'pipe:1'], {
    maxBuffer: 16 * 1024 * 1024,
  });
}

async function runTier1Simulated(mod) {
  const { caseReducer, initialCase, StreamingIntelligenceSession, SYNTHETIC_SCENARIOS } = mod;
  const httpServer = createServer((_, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  const gateway = attachStreamGateway(httpServer, { path: '/ws/stream', env: {} });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws/stream?provider=local-stream-sim`;

  const wsFirstInterimMs = [];
  const wsSpeechEndToCardLocalMs = [];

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
    for (const turn of sc.turns) {
      if (turn.simulateAsrFailure) continue;
      const startMs = Date.now();
      let gotInterim = false;
      await new Promise((resolve) => {
        const onMsg = async (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.utteranceId !== turn.id) return;
          if (msg.type === 'partial') {
            if (!gotInterim) {
              gotInterim = true;
              wsFirstInterimMs.push(Date.now() - startMs);
            }
            session.handleInterim({
              utteranceId: turn.id,
              speaker: turn.speaker,
              text: msg.text,
              lang: turn.lang,
              confidence: msg.confidence,
              sourceType: 'simulated_text',
              t_serverReceivedMs: msg.serverReceivedAtMs,
              t_asrSentMs: msg.asrSentAtMs,
            });
          } else if (msg.type === 'final') {
            ws.off('message', onMsg);
            const tEnd = performance.now();
            await session.handleFinal({
              utteranceId: turn.id,
              sourceType: 'simulated_text',
              t_serverReceivedMs: msg.serverReceivedAtMs,
              t_asrSentMs: msg.asrSentAtMs,
              line: { t: turn.t, speaker: turn.speaker, lang: turn.lang, confidence: turn.confidence, text: msg.text },
            });
            wsSpeechEndToCardLocalMs.push(Number((performance.now() - tEnd).toFixed(3)));
            resolve();
          }
        };
        ws.on('message', onMsg);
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
    ws.close();
  }

  await gateway.close();
  await new Promise((resolve) => httpServer.close(resolve));

  return {
    label: 'SIMULATED_LOCAL_WS_AND_EXTRACTOR_ONLY (NO REAL AUDIO OR CLOUD ASR)',
    wsLocalFirstInterimMs: stats(wsFirstInterimMs),
    localCardExtractAndValidateMs: stats(wsSpeechEndToCardLocalMs),
  };
}

async function runTier2PrerecordedRealAudio(mod) {
  const demoCalls = JSON.parse(readFileSync('src/data/demo-calls.json', 'utf8'));
  const clips = [
    { callId: 'hinglish-accident', lineIdx: 1, file: 'public/audio/hinglish-accident/01.mp3', label: 'Hinglish panicked crash' },
    { callId: 'hinglish-accident', lineIdx: 2, file: 'public/audio/hinglish-accident/02.mp3', label: 'Hindi heavy bleeding' },
    { callId: 'hinglish-accident', lineIdx: 4, file: 'public/audio/hinglish-accident/04.mp3', label: 'Naroda landmark breathing heavy' },
    { callId: 'gujarati-labour', lineIdx: 1, file: 'public/audio/gujarati-labour/01.mp3', label: 'Gujarati labour pain' },
    { callId: 'noisy-cardiac', lineIdx: 3, file: 'public/audio/noisy-cardiac/03.mp3', label: 'Hindi crying unconscious' },
    { callId: 'english-choking', lineIdx: 1, file: 'public/audio/english-choking/01.mp3', label: 'Indian English choking' },
  ];

  const providers = {
    elevenlabs_realtime_ws: { tested: false, reason: 'ELEVENLABS_API_KEY missing', clips: [] },
    elevenlabs_batch_rest: { tested: false, reason: 'ELEVENLABS_API_KEY missing', clips: [] },
    sarvam_ai: { tested: false, status: 'untested_no_credentials', reason: 'SARVAM_API_KEY not configured in environment' },
    deepgram_nova3: { tested: false, status: 'untested_no_credentials', reason: 'DEEPGRAM_API_KEY not configured in environment' },
    google_stt_v2: { tested: false, status: 'untested_no_credentials', reason: 'GOOGLE_APPLICATION_CREDENTIALS not configured' },
    azure_speech: { tested: false, status: 'untested_no_credentials', reason: 'AZURE_SPEECH_KEY not configured' },
  };

  const elKey = (process.env.ELEVENLABS_API_KEY || '').trim();
  if (!elKey || elKey.startsWith('your-')) {
    return providers;
  }

  // Decode all 6 clips once via ffmpeg to 16kHz mono PCM16 so BOTH realtime WS & batch REST get identical audio
  const decoded = clips.map((c) => {
    const call = demoCalls.find((x) => x.id === c.callId);
    const refLine = call.lines[c.lineIdx];
    const pcm = decodeMp3ToPcm16k(c.file);
    const wav = pcmChunksToWav([pcm], 16000);
    const durationMs = Math.round((pcm.length / 2 / 16000) * 1000);
    return { ...c, refText: refLine.text, expectedFacts: mod.extractLine({ ...refLine, id: 'ref' }), pcm, wav, durationMs };
  });

  // 2A: Live ElevenLabs Batch REST (identical WAV audio)
  providers.elevenlabs_batch_rest = { tested: true, clips: [], summary: {} };
  const batchLatencies = [];
  for (const clip of decoded) {
    const form = new FormData();
    form.append('model_id', 'scribe_v2');
    form.append('file', new Blob([clip.wav], { type: 'audio/wav' }), 'clip.wav');
    form.append('tag_audio_events', 'false');
    form.append('timestamps_granularity', 'word');
    for (const k of VOCABULARY_KEYTERMS.slice(0, 40)) form.append('keyterms', k);

    const tUploadStart = Date.now();
    try {
      const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST',
        headers: { 'xi-api-key': elKey },
        body: form,
      });
      const tAsrResp = Date.now();
      if (!r.ok) {
        providers.elevenlabs_batch_rest.clips.push({ file: clip.file, ok: false, status: r.status });
        continue;
      }
      const d = await r.json();
      const hyp = (d.text || '').trim();
      const lang = mod.toLang(d.language_code || '', hyp);
      const tExtract0 = performance.now();
      const extracted = mod.extractLine({ id: 'b', t: 1, speaker: 'caller', text: hyp, lang, confidence: 0.9 });
      const extractMs = Number((performance.now() - tExtract0).toFixed(2));
      const restLatencyMs = tAsrResp - tUploadStart;
      batchLatencies.push(restLatencyMs);

      const expectedFields = clip.expectedFacts.map((f) => `${f.field}=${f.value}`);
      const gotFields = extracted.map((f) => `${f.field}=${f.value}`);
      const matched = expectedFields.filter((ef) => gotFields.includes(ef)).length;

      providers.elevenlabs_batch_rest.clips.push({
        file: clip.file,
        label: clip.label,
        audioDurationMs: clip.durationMs,
        ok: true,
        restInferenceLatencyMs: restLatencyMs,
        legacyTotalWith900msWaitMs: 900 + restLatencyMs + extractMs,
        extractMs,
        detectedLang: d.language_code || '',
        werVsRef: wordErrorRate(clip.refText, hyp),
        expectedFields,
        extractedFields: gotFields,
        fieldRecallPct: expectedFields.length ? Number(((matched / expectedFields.length) * 100).toFixed(1)) : 100,
        hypText: hyp,
      });
    } catch (e) {
      providers.elevenlabs_batch_rest.clips.push({ file: clip.file, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  providers.elevenlabs_batch_rest.summary = {
    restInferenceMs: stats(batchLatencies),
    legacyWith900msVadWaitMs: stats(batchLatencies.map((x) => x + 900)),
  };

  // 2B: Live ElevenLabs Realtime WebSocket streamed through our /ws/stream gateway (100ms real-time paced chunks)
  const httpServer = createServer((_, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  const gateway = attachStreamGateway(httpServer, {
    path: '/ws/stream',
    env: { ...process.env, ASR_PROVIDER: 'elevenlabs-realtime', ELEVENLABS_API_KEY: elKey },
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws/stream?provider=elevenlabs-realtime`;

  providers.elevenlabs_realtime_ws = { tested: true, clips: [], summary: {} };
  const rtFirstInterimFromStart = [];
  const rtSpeechEndToFinal = [];
  const rtSpeechEndToCard = [];

  for (const clip of decoded) {
    let state = mod.initialCase(0);
    const session = new mod.StreamingIntelligenceSession({
      dispatch: (a) => {
        state = mod.caseReducer(state, a);
      },
      getState: () => state,
    });

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
    // Wait briefly for upstream WS open
    await new Promise((r) => setTimeout(r, 450));

    const uttId = `rt-${clip.callId}-${clip.lineIdx}`;
    const chunkBytes = 3200; // 100ms at 16kHz 16-bit mono
    let tFirstChunkSent = null;
    let tLastChunkSent = null;
    let tFirstInterim = null;
    let tFinal = null;
    let tExtracted = null;
    let finalText = '';
    let finalEngine = '';
    let serverRx = null;
    let asrSent = null;
    let notice = null;

    const resultPromise = new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ timedOut: true }), 12000);
      ws.on('message', async (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'provider_notice') {
          notice = msg.detail;
        } else if (msg.type === 'partial' && msg.text) {
          if (tFirstInterim === null) tFirstInterim = Date.now();
          serverRx = serverRx ?? msg.serverReceivedAtMs ?? null;
          asrSent = asrSent ?? msg.asrSentAtMs ?? null;
          session.handleInterim({
            utteranceId: uttId,
            speaker: 'caller',
            text: msg.text,
            lang: mod.toLang(msg.language || '', msg.text),
            confidence: msg.confidence ?? 0.85,
            sourceType: 'prerecorded_audio',
          });
        } else if (msg.type === 'final' && msg.text) {
          clearTimeout(timer);
          tFinal = Date.now();
          finalText = msg.text;
          finalEngine = msg.engine || 'elevenlabs-realtime';
          serverRx = serverRx ?? msg.serverReceivedAtMs ?? null;
          asrSent = asrSent ?? msg.asrSentAtMs ?? null;
          await session.handleFinal({
            utteranceId: uttId,
            sourceType: 'prerecorded_audio',
            line: { t: 1, speaker: 'caller', text: finalText, lang: mod.toLang(msg.language || '', finalText), confidence: msg.confidence ?? 0.9, engine: finalEngine },
          });
          tExtracted = Date.now();
          resolve({ timedOut: false });
        } else if (msg.type === 'error') {
          clearTimeout(timer);
          resolve({ timedOut: false, error: msg.error });
        }
      });
    });

    // Stream 100ms chunks paced at real time (100ms/chunk)
    const totalChunks = Math.ceil(clip.pcm.length / chunkBytes);
    for (let i = 0; i < totalChunks; i++) {
      const slice = clip.pcm.subarray(i * chunkBytes, Math.min(clip.pcm.length, (i + 1) * chunkBytes));
      const now = Date.now();
      if (tFirstChunkSent === null) tFirstChunkSent = now;
      tLastChunkSent = now;
      ws.send(
        JSON.stringify({
          type: 'audio_chunk',
          seq: i,
          ts: now,
          utteranceId: uttId,
          channel: 'caller',
          audioBase64: slice.toString('base64'),
          commit: i === totalChunks - 1,
        }),
      );
      await new Promise((r) => setTimeout(r, 100));
    }

    const res = await resultPromise;
    ws.close();

    if (res.timedOut || res.error || !finalText) {
      providers.elevenlabs_realtime_ws.clips.push({
        file: clip.file,
        label: clip.label,
        ok: false,
        notice,
        error: res.error || (res.timedOut ? 'Timed out waiting for committed_transcript' : 'Empty transcript'),
      });
      continue;
    }

    const firstInterimLatency = tFirstInterim && tFirstChunkSent ? tFirstInterim - tFirstChunkSent : null;
    const speechEndToFinalMs = tFinal && tLastChunkSent ? Math.max(0, tFinal - tLastChunkSent) : null;
    const speechEndToCardMs = tExtracted && tLastChunkSent ? Math.max(0, tExtracted - tLastChunkSent) : null;
    if (firstInterimLatency !== null) rtFirstInterimFromStart.push(firstInterimLatency);
    if (speechEndToFinalMs !== null) rtSpeechEndToFinal.push(speechEndToFinalMs);
    if (speechEndToCardMs !== null) rtSpeechEndToCard.push(speechEndToCardMs);

    const expectedFields = clip.expectedFacts.map((f) => `${f.field}=${f.value}`);
    const gotFields = Object.entries(state.fields)
      .filter(([, f]) => f.value !== null)
      .map(([k, f]) => `${k}=${f.value}`);
    const matched = expectedFields.filter((ef) => gotFields.includes(ef)).length;

    providers.elevenlabs_realtime_ws.clips.push({
      file: clip.file,
      label: clip.label,
      audioDurationMs: clip.durationMs,
      ok: true,
      engine: finalEngine,
      notice,
      stageTimestamps: {
        t_wsFirstChunkSentMs: tFirstChunkSent,
        t_serverReceivedMs: serverRx,
        t_asrSentMs: asrSent,
        t_firstInterimMs: tFirstInterim,
        t_wsLastChunkSentMs: tLastChunkSent,
        t_finalTranscriptMs: tFinal,
        t_extractedValidatedMs: tExtracted,
      },
      firstInterimFromAudioStartMs: firstInterimLatency,
      speechEndToFinalMs,
      speechEndToCardMs,
      werVsRef: wordErrorRate(clip.refText, finalText),
      expectedFields,
      extractedFields: gotFields,
      fieldRecallPct: expectedFields.length ? Number(((matched / expectedFields.length) * 100).toFixed(1)) : 100,
      hypText: finalText,
    });
  }

  await gateway.close();
  await new Promise((resolve) => httpServer.close(resolve));

  providers.elevenlabs_realtime_ws.summary = {
    firstInterimFromAudioStartMs: stats(rtFirstInterimFromStart),
    speechEndToFinalMs: stats(rtSpeechEndToFinal),
    speechEndToCardMs: stats(rtSpeechEndToCard),
  };

  return providers;
}

async function main() {
  const { mod, cleanup } = await loadTsModules();
  try {
    console.log('1/4 Running Tier 1 (SIMULATED local WS + extractor overhead)...');
    const tier1_simulated_pipeline = await runTier1Simulated(mod);

    console.log('2/4 Running Tier 2 (PRERECORDED REAL AUDIO via ffmpeg -> ElevenLabs Realtime WS + Batch REST)...');
    const tier2_prerecorded_real_audio = await runTier2PrerecordedRealAudio(mod);

    console.log('3/4 Running VAD multi-profile acoustic audit...');
    const vad_acoustic_audit = auditVadProfiles(mod.VoiceActivityDetector);

    console.log('4/4 Running Held-Out 18-case evaluation dataset (post-fix)...');
    const heldout_evaluation = evaluateHeldout(mod);

    const report = {
      generatedAt: new Date().toISOString(),
      nodeVersion: process.version,
      tier1_simulated_pipeline,
      tier2_prerecorded_real_audio,
      tier3_live_microphone: {
        status: 'not_executed_headless_environment',
        note: 'Cannot capture live physical microphone audio in headless CLI automation; live browser instrumentation is active in StreamCallClient + StreamingIntelligenceSession via PipelineStageTrace.',
      },
      vad_acoustic_audit,
      heldout_evaluation,
    };

    mkdirSync('docs', { recursive: true });
    writeFileSync('docs/audit-results.json', JSON.stringify(report, null, 2));
    console.log('\nSaved independent audit report JSON to docs/audit-results.json');
    console.log('Tier 2 Realtime WS Summary:', JSON.stringify(tier2_prerecorded_real_audio.elevenlabs_realtime_ws?.summary, null, 2));
    console.log('Tier 2 Batch REST Summary:', JSON.stringify(tier2_prerecorded_real_audio.elevenlabs_batch_rest?.summary, null, 2));
    console.log('VAD Profiles Passed:', vad_acoustic_audit.filter((v) => v.passed).length, '/', vad_acoustic_audit.length);
    console.log('Held-Out Cases Passed:', heldout_evaluation.passedCases, '/', heldout_evaluation.totalCases);
  } finally {
    cleanup();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
