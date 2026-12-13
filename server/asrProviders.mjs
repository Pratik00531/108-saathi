import WebSocket from 'ws';
import { getDynamicBiasTerms } from './districtDictionary.mjs';

/**
 * Shared Gujarat & 108 EMS contextual biasing vocabulary for streaming ASR providers.
 * Synchronized with src/engine/vocabulary.ts.
 */
export const VOCABULARY_KEYTERMS = [
  '108',
  'behosh',
  'bebhan',
  'saans',
  'shwaas',
  'khoon',
  'lohi',
  'seene mein dard',
  'chhati mein dard',
  'gale mein atak',
  'char rasta',
  'chokdi',
  'petrol pump',
  'mandir',
  'GIDC',
  'BRTS',
  'Naroda',
  'Naranpura',
  'Nikol',
  'Bapunagar',
  'Odhav',
  'Vastral',
  'Maninagar',
  'Isanpur',
  'Iscon',
  'Khanpur',
  'Vatva',
  'Satellite',
  'Shivranjani',
  'Bopal',
  'Gota',
  'Chandkheda',
  'Sabarmati',
  'Ranip',
  'Vastrapur',
  'Navrangpura',
  'Paldi',
  'Juhapura',
  'Sarkhej',
  'Thaltej',
  'Ghatlodia',
  'Kalupur',
  'Dariyapur',
  'Asarwa',
  'Sanand',
  'Bavla',
  'Civil Hospital Asarwa',
  'SVP Hospital',
  'LG Hospital',
  'VS Hospital',
  'Shardaben Hospital',
  'UN Mehta Hospital',
  'Zydus Hospital',
  'GMERS Sola',
];

const MIN_ELEVENLABS_COMMIT_BYTES = 9600; // 0.3s at 16kHz 16-bit mono PCM
const MAX_RECONNECT_ATTEMPTS = 3;

export function getActiveBiasTerms(limit = 45, dictPath = process.env.DISTRICT_DICT_PATH) {
  return getDynamicBiasTerms(VOCABULARY_KEYTERMS, limit, dictPath);
}

/**
 * FIFO per-utterance ID tracker so overlapping utterances (u2 starting before u1's final returns)
 * never steal u1's final transcript tag.
 */
export function createUtteranceTracker() {
  const queue = [];
  return {
    onAudio(utteranceId) {
      if (!utteranceId) return;
      if (!queue.length || queue[queue.length - 1] !== utteranceId) {
        queue.push(utteranceId);
        if (queue.length > 32) queue.shift();
      }
    },
    peek() {
      return queue.length ? queue[0] : null;
    },
    consumeFinal() {
      return queue.length ? queue.shift() : null;
    },
  };
}

export function pcmChunksToWav(chunks, sampleRate = 16000) {
  const pcm = Buffer.concat(chunks);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function selectStreamingProvider(env = process.env) {
  const forced = (env.ASR_PROVIDER || '').trim().toLowerCase();
  if (forced) return forced;
  if ((env.SARVAM_API_KEY || '').trim()) return 'sarvam-streaming';
  if ((env.DEEPGRAM_API_KEY || '').trim()) return 'deepgram-streaming';
  const el = (env.ELEVENLABS_API_KEY || '').trim();
  if (el && !el.startsWith('your-')) return 'elevenlabs-realtime';
  return 'local-stream-sim';
}

export function createAsrAdapter({ provider, channel = 'caller', onEvent, env = process.env }) {
  if (provider === 'sarvam-streaming' && env.SARVAM_API_KEY) {
    return createSarvamAdapter({ apiKey: env.SARVAM_API_KEY.trim(), channel, onEvent, env });
  }
  if (provider === 'deepgram-streaming' && env.DEEPGRAM_API_KEY) {
    return createDeepgramAdapter({ apiKey: env.DEEPGRAM_API_KEY.trim(), channel, onEvent });
  }
  if (provider === 'elevenlabs-realtime' && env.ELEVENLABS_API_KEY && !env.ELEVENLABS_API_KEY.startsWith('your-')) {
    return createElevenLabsAdapter({
      apiKey: env.ELEVENLABS_API_KEY.trim(),
      modelId: env.STT_REALTIME_MODEL || 'scribe_v2_realtime',
      batchModelId: env.STT_MODEL || 'scribe_v2',
      batchUrl: env.STT_URL || 'https://api.elevenlabs.io/v1/speech-to-text',
      channel,
      onEvent,
    });
  }
  return createLocalSimAdapter({ channel, onEvent });
}

/**
 * 108 callers speak Hindi, Gujarati, English or a mix. On noisy lines (a bus, AC, people talking nearby) a
 * speech engine with open language detection can "hear" Russian or Turkish in the noise ("Соедините", "Kapat").
 * We (1) tell the engine which languages to expect and (2) never pass on text written mostly in another script.
 */
export const EXPECTED_LANGS = (process.env.STT_LANGUAGES || 'en,hi,gu')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export function isOutOfScopeScript(text) {
  const letters = [...String(text || '')].filter((ch) => /\p{L}/u.test(ch));
  if (letters.length < 2) return false;
  // Allowed: plain Latin (English / romanised Hindi & Gujarati), Devanagari, Gujarati.
  const ok = letters.filter((ch) => /[A-Za-z]/.test(ch) || /[\u0900-\u097F\u0A80-\u0AFF]/.test(ch)).length;
  // Accented Latin (ğ ş ı ü é …) never appears in English or romanised Hindi/Gujarati from the engine:
  // two such letters already mean another language (Turkish "lütfen kapatın").
  return ok / letters.length < 0.8 || letters.length - ok >= 2;
}

function createElevenLabsAdapter({ apiKey, modelId, batchModelId, batchUrl, channel, onEvent }) {
  let ws = null;
  let wsReady = false;
  let wsFailed = false;
  // A slow or refused realtime connect used to switch the WHOLE call to slow batch mode. Now it is retried
  // for the next sentence after a short cool-down, so one hiccup costs one sentence, not the call.
  let failedAt = 0;
  const RETRY_REALTIME_AFTER_MS = 4000;
  const recoverIfCooled = () => {
    if (wsFailed && !closed && Date.now() - failedAt > RETRY_REALTIME_AFTER_MS) {
      wsFailed = false;
      ws = null;
      wsReady = false;
    }
  };
  // An idle realtime session still counts against the account's concurrent-session limit (two open tabs
  // can block a third). Close it after 45 s without audio; the next audio reopens it.
  let idleTimer = null;
  const IDLE_CLOSE_MS = 45000;
  const touchIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    }, IDLE_CLOSE_MS);
    idleTimer.unref?.();
  };
  let closed = false;
  let pcmBuffer = [];
  // Audio of each committed sentence, in order, waiting for its realtime transcript.
  const utterQueue = [];
  const snapshotUtterance = () => {
    utterQueue.push(pcmBuffer);
    if (utterQueue.length > 8) utterQueue.shift();
    pcmBuffer = [];
  };
  /**
   * Accurate finals. Realtime ("scribe_v2_realtime") gives fast live words but is weaker on noisy, short
   * sentences: on a real bus recording it wrote "My name Oliver" for "Am I audible?", while the batch model
   * ("scribe_v2") got every word of the same audio. So the live words stay realtime, and the sentence that
   * fills the incident tag is re-read once by the batch model (≈0.5–1 s). Set STT_FINAL_MODE=realtime to skip.
   */
  const FINAL_MODE = process.env.STT_FINAL_MODE || 'batch';
  let finalChain = Promise.resolve();
  const accurateText = async (chunks) => {
    if (FINAL_MODE !== 'batch' || !chunks?.length) return null;
    const bytes = chunks.reduce((n, c) => n + c.length, 0);
    if (bytes < 0.4 * 32000) return null;
    const form = new FormData();
    form.append('model_id', batchModelId);
    form.append('file', new Blob([pcmChunksToWav(chunks, 16000)], { type: 'audio/wav' }), 'utterance.wav');
    form.append('tag_audio_events', 'false');
    for (const k of getActiveBiasTerms(40)) form.append('keyterms', k);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Number(process.env.STT_FINAL_TIMEOUT_MS || 2500));
    try {
      const r = await fetch(batchUrl, { method: 'POST', headers: { 'xi-api-key': apiKey }, body: form, signal: ctl.signal });
      if (!r.ok) return null;
      const d = await r.json();
      const text = (d.text || '').trim();
      if (!text || isOutOfScopeScript(text)) return null;
      return { text, language: d.language_code || '' };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  let uncommittedBytes = 0;
  let asrSentAtMs = null;
  let connectTimer = null;
  let pendingBatchCommitUid = null;
  const tracker = createUtteranceTracker();
  const emittedFinalIds = new Set();
  const pendingSend = [];

  const emitFinalOnce = (ev) => {
    if (ev.utteranceId && emittedFinalIds.has(ev.utteranceId)) return;
    if (ev.utteranceId) emittedFinalIds.add(ev.utteranceId);
    onEvent(ev);
  };

  const sendOrQueue = (payload) => {
    if (wsReady && ws?.readyState === WebSocket.OPEN) {
      if (asrSentAtMs === null) asrSentAtMs = Date.now();
      ws.send(payload);
    } else if (pendingSend.length < 64) {
      pendingSend.push(payload);
    }
  };

  const clearConnectTimer = () => {
    if (connectTimer) {
      clearTimeout(connectTimer);
      connectTimer = null;
    }
  };

  const flushBatchFallback = async (targetUid = null) => {
    if (!pcmBuffer.length) return;
    const uid = targetUid || tracker.consumeFinal();
    if (uid && emittedFinalIds.has(uid)) {
      pcmBuffer = [];
      uncommittedBytes = 0;
      return;
    }
    const wav = pcmChunksToWav(pcmBuffer, 16000);
    pcmBuffer = [];
    uncommittedBytes = 0;
    if (wav.length < 2000) return;
    const form = new FormData();
    form.append('model_id', batchModelId);
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'stream.wav');
    form.append('tag_audio_events', 'false');
    form.append('timestamps_granularity', 'word');
    for (const k of getActiveBiasTerms(40)) form.append('keyterms', k);
    const sentTs = Date.now();
    try {
      const r = await fetch(batchUrl, { method: 'POST', headers: { 'xi-api-key': apiKey }, body: form });
      const asrReceivedAtMs = Date.now();
      if (!r.ok) {
        onEvent({ type: 'error', channel, error: `ElevenLabs STT error ${r.status}` });
        return;
      }
      const d = await r.json();
      const words = (d.words || []).filter((w) => w.type === 'word');
      const probs = words.map((w) => (typeof w.logprob === 'number' ? Math.exp(w.logprob) : null)).filter((p) => p !== null);
      const confidence = probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : 0.85;
      if (d.text?.trim()) {
        const unclear = isOutOfScopeScript(d.text);
        emitFinalOnce({
          type: 'final',
          utteranceId: uid,
          channel,
          text: unclear ? '[unclear]' : d.text.trim(),
          language: d.language_code || '',
          confidence: unclear ? 0.2 : confidence,
          engine: `ElevenLabs ${batchModelId} (stream-fallback)`,
          asrSentAtMs: sentTs,
          asrReceivedAtMs,
        });
      }
    } catch (e) {
      onEvent({ type: 'error', channel, error: e instanceof Error ? e.message : 'STT request failed' });
    }
  };

  const ensureWs = () => {
    if (ws || wsFailed || closed) return;
    const langs = EXPECTED_LANGS.map((l) => `&secondary_languages=${encodeURIComponent(l)}`).join('');
    const url = `wss://api.elevenlabs.io/v1/speech-to-text/realtime?model_id=${encodeURIComponent(modelId)}&audio_format=pcm_16000&commit_strategy=manual${langs}`;
    ws = new WebSocket(url, { headers: { 'xi-api-key': apiKey } });
    connectTimer = setTimeout(() => {
      if (!wsReady && !wsFailed && !closed) {
        wsFailed = true;
        failedAt = Date.now();
        pendingSend.length = 0;
        try {
          ws?.close();
        } catch {
          /* ignore */
        }
        onEvent({ type: 'provider_notice', channel, detail: 'Realtime connect timeout, using batch utterance fallback' });
        if (pendingBatchCommitUid !== null || pcmBuffer.length) {
          const uid = pendingBatchCommitUid || tracker.consumeFinal();
          pendingBatchCommitUid = null;
          void flushBatchFallback(uid);
        }
      }
    }, 4000);

    ws.on('open', () => {
      clearConnectTimer();
      touchIdle();
      wsReady = true;
      pendingBatchCommitUid = null;
      while (pendingSend.length) {
        if (asrSentAtMs === null) asrSentAtMs = Date.now();
        ws.send(pendingSend.shift());
      }
    });
    ws.on('message', (raw) => {
      const asrReceivedAtMs = Date.now();
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.message_type === 'partial_transcript' && msg.text && !isOutOfScopeScript(msg.text)) {
          onEvent({
            type: 'partial',
            utteranceId: tracker.peek(),
            channel,
            text: msg.text,
            confidence: 0.85,
            engine: `ElevenLabs ${modelId}`,
            asrSentAtMs,
            asrReceivedAtMs,
          });
        } else if (msg.message_type === 'committed_transcript') {
          const uid = tracker.consumeFinal();
          const audio = utterQueue.shift() ?? null;
          uncommittedBytes = 0;
          const sentTs = asrSentAtMs;
          asrSentAtMs = null;
          const rtText = (msg.text || '').trim();
          // Speed AND accuracy: show the fast realtime sentence at once (≈0.3 s; it fills the tag as a "guess"),
          // then replace it with the accurate re-read (≈1–1.4 s) that becomes the heard fact.
          if (FINAL_MODE === 'batch' && rtText && !isOutOfScopeScript(rtText)) {
            onEvent({ type: 'partial', utteranceId: uid, channel, text: rtText, language: msg.language_code || '', confidence: 0.85, engine: `ElevenLabs ${modelId}`, asrSentAtMs: sentTs, asrReceivedAtMs });
          }
          finalChain = finalChain.then(async () => {
            const better = await accurateText(audio);
            const rtUsable = rtText && !isOutOfScopeScript(rtText);
            if (!better && rtText && !rtUsable) {
              // Noise heard as another language: show it as unclear, never as caller words.
              onEvent({ type: 'provider_notice', channel, detail: 'Heard speech that is not Hindi, Gujarati or English (noise?). Marked unclear; ask the caller to repeat.' });
              emitFinalOnce({ type: 'final', utteranceId: uid, channel, text: '[unclear]', language: '', confidence: 0.2, engine: `ElevenLabs ${modelId}`, asrSentAtMs: sentTs, asrReceivedAtMs: Date.now() });
              return;
            }
            const text = better?.text ?? (rtUsable ? rtText : '');
            if (!text) return;
            emitFinalOnce({
              type: 'final',
              utteranceId: uid,
              channel,
              text,
              language: better?.language || msg.language_code || '',
              confidence: 0.9,
              engine: better ? `ElevenLabs ${batchModelId} (accurate final)` : `ElevenLabs ${modelId}`,
              asrSentAtMs: sentTs,
              asrReceivedAtMs: Date.now(),
            });
          });
        } else if (msg.message_type === 'error' || msg.error) {
          wsFailed = true;
          failedAt = Date.now();
          clearConnectTimer();
          pendingSend.length = 0;
          onEvent({
            type: 'provider_notice',
            channel,
            detail: msg.error || msg.message || 'Realtime error, using utterance fallback',
          });
          if (pendingBatchCommitUid !== null) {
            const uid = pendingBatchCommitUid;
            pendingBatchCommitUid = null;
            void flushBatchFallback(uid);
          }
        }
      } catch {
        /* ignore malformed upstream frame */
      }
    });
    ws.on('error', (err) => {
      clearConnectTimer();
      wsFailed = true;
      failedAt = Date.now();
      wsReady = false;
      pendingSend.length = 0;
      onEvent({ type: 'provider_notice', channel, detail: `Realtime WS fallback (${err.message})` });
      if (pendingBatchCommitUid !== null) {
        const uid = pendingBatchCommitUid;
        pendingBatchCommitUid = null;
        void flushBatchFallback(uid);
      }
    });
    ws.on('close', () => {
      clearConnectTimer();
      wsReady = false;
      ws = null;
    });
  };

  ensureWs();

  return {
    provider: 'elevenlabs-realtime',
    pushAudio(pcmBuf, { commit = false, utteranceId = null } = {}) {
      if (closed) return;
      recoverIfCooled();
      touchIdle();
      if (utteranceId) tracker.onAudio(utteranceId);
      pcmBuffer.push(pcmBuf);
      uncommittedBytes += pcmBuf.length;
      if (pcmBuffer.length > 250) pcmBuffer.shift();

      if (!wsFailed) {
        ensureWs();
        if (commit && uncommittedBytes > 0 && uncommittedBytes < MIN_ELEVENLABS_COMMIT_BYTES) {
          // Pad silence up to 0.3s minimum required by scribe_v2_realtime before committing
          const pad = Buffer.alloc(MIN_ELEVENLABS_COMMIT_BYTES - uncommittedBytes);
          sendOrQueue(
            JSON.stringify({
              message_type: 'input_audio_chunk',
              audio_base_64: Buffer.concat([pcmBuf, pad]).toString('base64'),
              sample_rate: 16000,
              commit: true,
            }),
          );
          if (!wsReady) pendingBatchCommitUid = utteranceId || tracker.peek();
          else snapshotUtterance();
          uncommittedBytes = 0;
          return;
        }
        const shouldCommit = commit && uncommittedBytes >= MIN_ELEVENLABS_COMMIT_BYTES;
        sendOrQueue(
          JSON.stringify({
            message_type: 'input_audio_chunk',
            audio_base_64: pcmBuf.toString('base64'),
            sample_rate: 16000,
            commit: shouldCommit,
          }),
        );
        if (commit) {
          if (!wsReady) pendingBatchCommitUid = utteranceId || tracker.peek();
          else if (shouldCommit) snapshotUtterance();
          uncommittedBytes = 0;
        }
      } else if (commit) {
        void flushBatchFallback(tracker.consumeFinal());
      }
    },
    commit(utteranceId = null) {
      if (closed) return;
      if (utteranceId) tracker.onAudio(utteranceId);
      if (wsFailed) {
        void flushBatchFallback(tracker.consumeFinal());
        return;
      }
      if (!wsReady) {
        // Queue commit for realtime socket instead of firing duplicate batch fallback concurrently
        if (uncommittedBytes > 0) {
          const padBytes = uncommittedBytes < MIN_ELEVENLABS_COMMIT_BYTES ? MIN_ELEVENLABS_COMMIT_BYTES - uncommittedBytes : 0;
          sendOrQueue(
            JSON.stringify({
              message_type: 'input_audio_chunk',
              audio_base_64: padBytes ? Buffer.alloc(padBytes).toString('base64') : '',
              sample_rate: 16000,
              commit: true,
            }),
          );
          uncommittedBytes = 0;
        }
        pendingBatchCommitUid = utteranceId || tracker.peek();
        return;
      }
      if (uncommittedBytes === 0) return;
      if (uncommittedBytes < MIN_ELEVENLABS_COMMIT_BYTES) {
        const pad = Buffer.alloc(MIN_ELEVENLABS_COMMIT_BYTES - uncommittedBytes);
        sendOrQueue(
          JSON.stringify({
            message_type: 'input_audio_chunk',
            audio_base_64: pad.toString('base64'),
            sample_rate: 16000,
            commit: true,
          }),
        );
      } else {
        sendOrQueue(
          JSON.stringify({
            message_type: 'input_audio_chunk',
            audio_base_64: '',
            sample_rate: 16000,
            commit: true,
          }),
        );
      }
      snapshotUtterance();
      uncommittedBytes = 0;
    },
    close() {
      closed = true;
      clearConnectTimer();
      if (idleTimer) clearTimeout(idleTimer);
      pcmBuffer = [];
      pendingSend.length = 0;
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    },
  };
}

/**
 * Sarvam Saaras (Indian-language speech model: Hindi, Gujarati and 20 more, code-mixed, noisy phone audio).
 * Protocol checked against the official sarvamai SDK (v1.1.23): wss://api.sarvam.ai/speech-to-text/ws,
 * header "Api-Subscription-Key", audio sent as {audio:{data,sample_rate,encoding}}, {type:"flush"} to finish a
 * sentence (needs flush_signal=true), results as {type:"data", data:{transcript, language_code}} and
 * {type:"events", data:{signal_type:"START_SPEECH"|"END_SPEECH"}}.
 */
function createSarvamAdapter({ apiKey, channel, onEvent, env }) {
  const model = env.SARVAM_MODEL || 'saaras:v3';
  const params = new URLSearchParams({
    'language-code': env.SARVAM_LANGUAGE || 'unknown',
    model,
    mode: env.SARVAM_MODE || 'transcribe',
    sample_rate: '16000',
    vad_signals: 'true',
    flush_signal: 'true',
    high_vad_sensitivity: env.SARVAM_HIGH_VAD === 'true' ? 'true' : 'false',
  });
  const url = `wss://api.sarvam.ai/speech-to-text/ws?${params}`;
  let ws = null;
  let ready = false;
  let closed = false;
  let asrSentAtMs = null;
  let keepAliveTimer = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let idleTimer = null;
  const tracker = createUtteranceTracker();
  const queue = [];
  const engine = `Sarvam ${model}`;

  const clearTimers = () => {
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (idleTimer) clearTimeout(idleTimer);
    keepAliveTimer = reconnectTimer = idleTimer = null;
  };
  // Same rule as ElevenLabs: do not hold an idle session open (it counts against concurrency limits).
  const touchIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      try {
        ws?.close(1000);
      } catch {
        /* ignore */
      }
    }, 45000);
    idleTimer.unref?.();
  };

  const sendNow = (payload) => {
    if (ready && ws?.readyState === WebSocket.OPEN) {
      if (asrSentAtMs === null) asrSentAtMs = Date.now();
      ws.send(payload);
    } else {
      if (queue.length < 120) queue.push(payload); // ~12 s of audio while (re)connecting
      connect();
    }
  };

  const connect = () => {
    if (closed || ws) return;
    ws = new WebSocket(url, [`api-subscription-key.${apiKey}`], { headers: { 'Api-Subscription-Key': apiKey } });
    const sock = ws;
    sock.on('open', () => {
      ready = true;
      reconnectAttempts = 0;
      touchIdle();
      keepAliveTimer = setInterval(() => {
        if (sock.readyState === WebSocket.OPEN) {
          try {
            sock.ping();
          } catch {
            /* ignore */
          }
        }
      }, 10000);
      while (queue.length && sock.readyState === WebSocket.OPEN) {
        if (asrSentAtMs === null) asrSentAtMs = Date.now();
        sock.send(queue.shift());
      }
    });
    sock.on('unexpected-response', (_req, res) => {
      if (res.statusCode === 401 || res.statusCode === 403) reconnectAttempts = MAX_RECONNECT_ATTEMPTS;
      onEvent({ type: 'provider_notice', channel, detail: res.statusCode === 403 ? 'Sarvam rejected the API key (403).' : `Sarvam connect failed (HTTP ${res.statusCode}).` });
    });
    sock.on('message', (raw) => {
      const asrReceivedAtMs = Date.now();
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg?.type === 'error') {
        onEvent({ type: 'provider_notice', channel, detail: `Sarvam: ${msg?.data?.message || msg?.data?.error || 'error'}` });
        return;
      }
      if (msg?.type === 'events') {
        if (msg?.data?.signal_type === 'START_SPEECH') onEvent({ type: 'partial', utteranceId: tracker.peek(), channel, text: '…', confidence: 0.5, engine, asrSentAtMs, asrReceivedAtMs });
        return;
      }
      const transcript = (msg?.data?.transcript || '').trim();
      if (msg?.type !== 'data' || !transcript) return;
      const utteranceId = tracker.consumeFinal();
      const unclear = isOutOfScopeScript(transcript);
      onEvent({
        type: 'final',
        utteranceId,
        channel,
        text: unclear ? '[unclear]' : transcript,
        language: String(msg?.data?.language_code || '').slice(0, 2),
        confidence: unclear ? 0.2 : 0.9,
        engine,
        asrSentAtMs,
        asrReceivedAtMs,
      });
      asrSentAtMs = null;
    });
    sock.on('error', (e) => onEvent({ type: 'provider_notice', channel, detail: `Sarvam connection error: ${e.message}` }));
    sock.on('close', (code) => {
      ready = false;
      if (keepAliveTimer) clearInterval(keepAliveTimer);
      keepAliveTimer = null;
      if (ws === sock) ws = null;
      if (closed || code === 1000 || code === 4000) return; // normal / idle close or bad parameter: reopen on next audio
      if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts += 1;
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 400 * 2 ** (reconnectAttempts - 1));
      } else {
        onEvent({ type: 'error', channel, error: 'Sarvam connection closed after several retries.' });
      }
    });
  };

  connect();

  const audioMsg = (pcmBuf) =>
    JSON.stringify({ audio: { data: pcmChunksToWav([pcmBuf], 16000).toString('base64'), sample_rate: 16000, encoding: 'audio/wav' } });

  return {
    provider: 'sarvam-streaming',
    pushAudio(pcmBuf, { commit = false, utteranceId = null } = {}) {
      if (closed) return;
      if (utteranceId) tracker.onAudio(utteranceId);
      touchIdle();
      sendNow(audioMsg(pcmBuf));
      if (commit) sendNow(JSON.stringify({ type: 'flush' }));
    },
    commit(utteranceId = null) {
      if (closed) return;
      if (utteranceId) tracker.onAudio(utteranceId);
      sendNow(JSON.stringify({ type: 'flush' }));
    },
    close() {
      closed = true;
      clearTimers();
      queue.length = 0;
      try {
        ws?.close(1000);
      } catch {
        /* ignore */
      }
    },
  };
}

function createDeepgramAdapter({ apiKey, channel, onEvent }) {
  const params = new URLSearchParams({
    model: 'nova-3',
    language: 'multi',
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    interim_results: 'true',
    endpointing: '300',
    punctuate: 'true',
  });
  for (const kt of getActiveBiasTerms(35)) params.append('keyterm', kt);
  const url = `wss://api.deepgram.com/v1/listen?${params.toString()}`;
  let ws = null;
  let ready = false;
  let closed = false;
  let asrSentAtMs = null;
  let keepAliveTimer = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  const tracker = createUtteranceTracker();
  const queue = [];

  const clearTimers = () => {
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const connect = () => {
    if (closed) return;
    ws = new WebSocket(url, { headers: { Authorization: `Token ${apiKey}` } });
    ws.on('open', () => {
      ready = true;
      reconnectAttempts = 0;
      keepAliveTimer = setInterval(() => {
        if (ws?.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'KeepAlive' }));
          } catch {
            /* ignore */
          }
        }
      }, 8000);
      while (queue.length && ws.readyState === WebSocket.OPEN) {
        if (asrSentAtMs === null) asrSentAtMs = Date.now();
        ws.send(queue.shift());
      }
    });
    ws.on('message', (raw) => {
      const asrReceivedAtMs = Date.now();
      try {
        const msg = JSON.parse(raw.toString());
        const alt = msg?.channel?.alternatives?.[0];
        if (!alt?.transcript) return;
        const isFinal = Boolean(msg.is_final);
        const utteranceId = isFinal ? tracker.consumeFinal() : tracker.peek();
        onEvent({
          type: isFinal ? 'final' : 'partial',
          utteranceId,
          channel,
          text: alt.transcript,
          language: alt.languages?.[0] || '',
          confidence: typeof alt.confidence === 'number' ? alt.confidence : 0.85,
          engine: 'Deepgram Nova-3',
          asrSentAtMs,
          asrReceivedAtMs,
        });
        if (isFinal) asrSentAtMs = null;
      } catch {
        /* ignore */
      }
    });
    ws.on('error', (e) => onEvent({ type: 'error', channel, error: `Deepgram WS error: ${e.message}` }));
    ws.on('close', () => {
      ready = false;
      if (keepAliveTimer) {
        clearInterval(keepAliveTimer);
        keepAliveTimer = null;
      }
      ws = null;
      if (closed) return;
      if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts += 1;
        const delayMs = 500 * 2 ** (reconnectAttempts - 1);
        onEvent({ type: 'provider_notice', channel, detail: `Deepgram WS closed; reconnecting (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})` });
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, delayMs);
      } else {
        onEvent({ type: 'error', channel, error: 'Deepgram WS closed after maximum reconnect attempts.' });
      }
    });
  };

  connect();

  return {
    provider: 'deepgram-streaming',
    pushAudio(pcmBuf, { utteranceId = null } = {}) {
      if (closed) return;
      if (utteranceId) tracker.onAudio(utteranceId);
      if (ready && ws?.readyState === WebSocket.OPEN) {
        if (asrSentAtMs === null) asrSentAtMs = Date.now();
        ws.send(pcmBuf);
      } else if (queue.length < 32) {
        queue.push(pcmBuf);
      }
    },
    commit(utteranceId = null) {
      if (closed) return;
      if (utteranceId) tracker.onAudio(utteranceId);
      if (ready && ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'Finalize' }));
    },
    close() {
      closed = true;
      clearTimers();
      queue.length = 0;
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    },
  };
}

function createLocalSimAdapter({ channel, onEvent }) {
  let activeTimers = [];
  let bufferedBytes = 0;

  return {
    provider: 'local-stream-sim',
    pushAudio(pcmBuf, { commit = false } = {}) {
      bufferedBytes += pcmBuf.length;
      if (commit) bufferedBytes = 0;
    },
    simulateUtterance({ utteranceId, text, lang = 'mix', confidence = 0.9, chunkDelayMs = 35, channel: ch = channel }) {
      const words = String(text || '').trim().split(/\s+/).filter(Boolean);
      if (!words.length) return;
      const stepMs = Math.max(10, chunkDelayMs);
      const asrSentAtMs = Date.now();
      for (let i = 2; i < words.length; i += 2) {
        const prefix = words.slice(0, i).join(' ');
        const timer = setTimeout(() => {
          onEvent({
            type: 'partial',
            utteranceId,
            channel: ch,
            text: prefix,
            language: lang,
            confidence,
            engine: 'Local Stream Sim',
            asrSentAtMs,
            asrReceivedAtMs: Date.now(),
          });
        }, Math.round((i / 2) * stepMs));
        activeTimers.push(timer);
      }
      const finalTimer = setTimeout(() => {
        onEvent({
          type: 'final',
          utteranceId,
          channel: ch,
          text: words.join(' '),
          language: lang,
          confidence,
          engine: 'Local Stream Sim',
          asrSentAtMs,
          asrReceivedAtMs: Date.now(),
        });
      }, Math.round((Math.ceil(words.length / 2) + 1) * stepMs));
      activeTimers.push(finalTimer);
    },
    commit() {
      if (bufferedBytes > 0) bufferedBytes = 0;
    },
    close() {
      activeTimers.forEach(clearTimeout);
      activeTimers = [];
    },
  };
}
