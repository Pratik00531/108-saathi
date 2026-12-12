import { WebSocketServer } from 'ws';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAsrAdapter, pcmChunksToWav, selectStreamingProvider, VOCABULARY_KEYTERMS } from './asrProviders.mjs';

/**
 * Live-mic diagnostics (off by default). With DEBUG_AUDIO_DIR=debug-audio set, every live call saves exactly the
 * audio the server received (16 kHz WAV) and a timeline of chunks, commits, partials and finals. This is how we
 * test the real path: real mic, real room, browser processing, VAD, network, speech engine. Never enable in production.
 */
function createDebugRecorder(dir) {
  if (!dir) return null;
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return null;
  }
  const id = new Date().toISOString().replace(/[:.]/g, '-');
  const t0 = Date.now();
  const chunks = [];
  let bytes = 0;
  const log = (ev) => {
    try {
      appendFileSync(join(dir, `${id}.jsonl`), JSON.stringify({ t: Date.now() - t0, audioMs: Math.round(bytes / 32), ...ev }) + '\n');
    } catch {
      /* ignore */
    }
  };
  const flush = () => {
    try {
      if (chunks.length) writeFileSync(join(dir, `${id}.wav`), pcmChunksToWav(chunks, 16000));
    } catch {
      /* ignore */
    }
  };
  return {
    audio(buf, meta) {
      if (bytes > 60 * 60 * 32000) return; // cap: 1 hour
      chunks.push(buf);
      bytes += buf.length;
      if (meta.commit) log({ ev: 'commit_flag', utt: meta.utteranceId });
      if (chunks.length % 50 === 0) flush();
    },
    event(e) {
      if (e.type === 'ack' || e.type === 'pong') return;
      log({ ev: e.type, utt: e.utteranceId, text: e.text, detail: e.detail || e.error, engine: e.engine, conf: e.confidence });
    },
    note(ev, extra = {}) {
      log({ ev, ...extra });
    },
    close() {
      flush();
      log({ ev: 'closed' });
    },
  };
}


const DEFAULT_MAX_PENDING_FRAMES = 64;
const MAX_FRAME_BYTES = 128 * 1024;

export function isOriginAllowed(req, allowedOrigins, requireOrigin = false) {
  const rawOrigin = req.headers?.origin;
  if (!rawOrigin) return !requireOrigin;
  let originUrl;
  try {
    originUrl = new URL(rawOrigin);
  } catch {
    return false;
  }
  if (allowedOrigins && allowedOrigins.size > 0) {
    // With an allowlist, the Host header is never trusted: a script can send Host and Origin both = evil.example.
    return allowedOrigins.has(originUrl.origin) || allowedOrigins.has(originUrl.hostname);
  }
  const host = req.headers?.host;
  if (!host) return false;
  return originUrl.host.toLowerCase() === String(host).toLowerCase();
}

/**
 * Allowed browser origins: explicit option / ALLOWED_WS_ORIGINS, plus the public URL the host platform
 * tells us about (Render sets RENDER_EXTERNAL_URL / RENDER_EXTERNAL_HOSTNAME automatically), plus PUBLIC_ORIGIN.
 */
export function resolveAllowedOrigins(env = process.env, explicit) {
  const raw = explicit ?? env.ALLOWED_WS_ORIGINS ?? '';
  const list = (Array.isArray(raw) ? raw : String(raw).split(',')).map((s) => s.trim()).filter(Boolean);
  if (explicit === undefined) {
    for (const v of [env.RENDER_EXTERNAL_URL, env.PUBLIC_ORIGIN]) if (v && String(v).trim()) list.push(String(v).trim().replace(/\/+$/, ''));
    if (env.RENDER_EXTERNAL_HOSTNAME) list.push(`https://${String(env.RENDER_EXTERNAL_HOSTNAME).trim()}`);
  }
  return new Set(list);
}

/** Accepts only a plain object with a known `type`; coerces the fields the gateway reads to safe types. */
export function sanitizeControl(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.type !== 'string') return null;
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  return {
    ...m,
    type: m.type.slice(0, 40),
    seq: Number.isFinite(m.seq) ? m.seq : undefined,
    ts: Number.isFinite(m.ts) ? m.ts : undefined,
    channel: m.channel === 'dispatcher' ? 'dispatcher' : 'caller',
    utteranceId: str(m.utteranceId, 80) || null,
    audioBase64: str(m.audioBase64, 200_000),
    commit: m.commit === true,
    text: str(m.text, 2000),
    lang: str(m.lang, 8),
    detail: str(m.detail, 200),
    confidence: Number.isFinite(m.confidence) ? m.confidence : undefined,
  };
}

function rejectUpgrade(socket, statusLine) {
  try {
    socket.write(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\n\r\n`);
  } catch {
    /* ignore */
  }
  socket.destroy();
}

/**
 * Attaches a hardened, origin-checked, rate/quota-guarded, async backpressure WebSocket
 * streaming gateway on `/ws/stream`.
 */
export function attachStreamGateway(httpServer, options = {}) {
  const path = options.path || '/ws/stream';
  const env = options.env || process.env;
  const maxPendingFrames = options.maxPendingFrames ?? Number(env.WS_MAX_PENDING_FRAMES || DEFAULT_MAX_PENDING_FRAMES);
  const maxConnectionsPerIp = options.maxConnectionsPerIp ?? Number(env.WS_MAX_CONN_PER_IP || 5);
  const maxTotalConnections = options.maxTotalConnections ?? Number(env.WS_MAX_TOTAL_CONN || 25);
  const getClientIp = options.getClientIp || ((req) => req.socket?.remoteAddress || 'unknown');
  const consumeDailyQuota = options.consumeDailyQuota || null;
  const requireOrigin =
    options.requireOrigin !== undefined
      ? Boolean(options.requireOrigin)
      : env.NODE_ENV === 'production' && env.ALLOW_NON_BROWSER_WS !== 'true';
  const allowDebugCommands =
    options.allowDebugCommands !== undefined
      ? Boolean(options.allowDebugCommands)
      : env.ALLOW_SIM_COMMANDS === 'true'
        ? true
        : env.ALLOW_SIM_COMMANDS === 'false'
          ? false
          : env.NODE_ENV !== 'production';

  const allowedOrigins = resolveAllowedOrigins(env, options.allowedOrigins);
  if (requireOrigin && allowedOrigins.size === 0) {
    console.warn('[security] No ALLOWED_WS_ORIGINS / RENDER_EXTERNAL_URL / PUBLIC_ORIGIN set: falling back to Origin == Host, which a script can spoof.');
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const ipCounts = new Map();
  // Idle sockets must not hold connection slots forever.
  const idleTimeoutMs = options.idleTimeoutMs ?? Number(env.WS_IDLE_TIMEOUT_MS || 60_000);
  const heartbeatMs = options.heartbeatMs ?? Number(env.WS_HEARTBEAT_MS || 15_000);
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const client of wss.clients) {
      if (client._awaitingPong) {
        client.terminate(); // missed a whole heartbeat: dead connection
        continue;
      }
      if (now - (client._lastActivity || now) > idleTimeoutMs) {
        try {
          client.close(4000, 'idle timeout');
        } catch {
          client.terminate();
        }
        continue;
      }
      client._awaitingPong = true;
      try {
        client.ping();
      } catch {
        client.terminate();
      }
      client._sweep?.(now);
    }
  }, heartbeatMs);
  heartbeat.unref?.();

  const upgradeHandler = (req, socket, head) => {
    socket.on('error', () => undefined); // a client resetting mid-handshake must not become an unhandled error
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      // "GET http://[bad" used to throw here synchronously and kill the process.
      rejectUpgrade(socket, '400 Bad Request');
      return;
    }
    if (url.pathname !== path) {
      // Nobody else serves WebSocket upgrades here: refuse instead of leaving the socket hanging open.
      if (httpServer.listenerCount('upgrade') <= 1) rejectUpgrade(socket, '404 Not Found');
      return;
    }

    if (!isOriginAllowed(req, allowedOrigins, requireOrigin)) {
      rejectUpgrade(socket, '403 Forbidden');
      return;
    }

    const clientIp = getClientIp(req);
    const ipCurrent = ipCounts.get(clientIp) || 0;
    if (wss.clients.size >= maxTotalConnections || ipCurrent >= maxConnectionsPerIp) {
      rejectUpgrade(socket, '429 Too Many Requests');
      return;
    }

    const defaultProvider = selectStreamingProvider(env);
    const paramProvider = (url.searchParams.get('provider') || '').trim().toLowerCase();
    const requestedProvider =
      paramProvider === 'local-stream-sim' || paramProvider === defaultProvider ? paramProvider : defaultProvider;

    if (requestedProvider !== 'local-stream-sim' && typeof consumeDailyQuota === 'function') {
      const quota = consumeDailyQuota(1);
      if (!quota.allowed) {
        rejectUpgrade(socket, '429 Too Many Requests');
        return;
      }
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      ws._clientIp = clientIp;
      ws._requestedProvider = requestedProvider;
      ipCounts.set(clientIp, (ipCounts.get(clientIp) || 0) + 1);
      wss.emit('connection', ws, req);
    });
  };
  httpServer.on('upgrade', upgradeHandler);

  wss.on('connection', (ws) => {
    // Without this, a protocol error on ONE socket (e.g. a frame over maxPayload) is an unhandled 'error'
    // event that kills the whole server process (found by the stress test). ws closes the socket itself.
    ws.on('error', (e) => console.error('[ws] socket error:', e instanceof Error ? e.message : e));
    ws._lastActivity = Date.now();
    ws._awaitingPong = false;
    ws.on('pong', () => {
      ws._awaitingPong = false;
    });
    const clientIp = ws._clientIp || 'unknown';
    const requestedProvider = ws._requestedProvider || selectStreamingProvider(env);
    const adapters = new Map();
    const utteranceServerRxTs = new Map();
    const frameQueue = [];
    let drainScheduled = false;
    let droppedFrames = 0;
    let closed = false;

    const dbg = createDebugRecorder(env.DEBUG_AUDIO_DIR);
    const send = (obj) => {
      dbg?.event(obj);
      if (closed || ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > 1024 * 1024) return; // slow client: drop telemetry instead of growing memory
      ws.send(JSON.stringify(obj));
    };
    // Forget utterance timestamps that never got a final (bounded memory).
    ws._sweep = (now) => {
      for (const [id, t] of utteranceServerRxTs) if (now - t > 60_000) utteranceServerRxTs.delete(id);
      while (utteranceServerRxTs.size > 200) utteranceServerRxTs.delete(utteranceServerRxTs.keys().next().value);
    };

    const getAdapter = (channel) => {
      const ch = channel === 'dispatcher' ? 'dispatcher' : 'caller';
      if (!adapters.has(ch)) {
        const adapter = createAsrAdapter({
          provider: requestedProvider,
          channel: ch,
          env,
          onEvent: (ev) => {
            const serverReceivedAtMs = ev.utteranceId ? utteranceServerRxTs.get(ev.utteranceId) ?? null : null;
            send({
              ...ev,
              serverReceivedAtMs,
              serverTs: Date.now(),
            });
            if (ev.type === 'final' && ev.utteranceId) {
              utteranceServerRxTs.delete(ev.utteranceId);
            }
          },
        });
        adapters.set(ch, adapter);
      }
      return adapters.get(ch);
    };

    const scheduleDrain = () => {
      if (drainScheduled || closed || !frameQueue.length) return;
      drainScheduled = true;
      setImmediate(() => {
        drainScheduled = false;
        if (closed) return;
        const batch = frameQueue.splice(0, 4);
        for (const fn of batch) {
          try {
            fn();
          } catch (e) {
            console.error('[ws] queued frame error:', e instanceof Error ? e.message : e);
          }
        }
        if (frameQueue.length) scheduleDrain();
      });
    };

    const enqueueFrame = (seq, rxAt, fn) => {
      if (frameQueue.length >= maxPendingFrames) {
        droppedFrames += 1;
        send({ type: 'backpressure', droppedFrames, pendingFrames: frameQueue.length, seq, serverTs: rxAt });
        return false;
      }
      frameQueue.push(fn);
      scheduleDrain();
      return true;
    };

    send({
      type: 'session_ready',
      provider: requestedProvider,
      vocabularyCount: VOCABULARY_KEYTERMS.length,
      maxPendingFrames,
      allowDebugCommands,
      serverTs: Date.now(),
    });

    const handleMessage = (raw, isBinary) => {
      if (closed) return;
      const rxAt = Date.now();
      ws._lastActivity = rxAt;
      if (isBinary) {
        if (raw.length > MAX_FRAME_BYTES) return;
        const copy = Buffer.from(raw);
        enqueueFrame(undefined, rxAt, () => {
          getAdapter('caller').pushAudio(copy, { commit: false });
        });
        return;
      }

      let msg;
      try {
        msg = sanitizeControl(JSON.parse(raw.toString()));
      } catch {
        msg = null;
      }
      if (!msg) {
        // One bad client must never take the server down for everyone (stress test: JSON `null` crashed it).
        send({ type: 'error', error: 'Invalid control frame', serverTs: rxAt });
        return;
      }

      if (msg.type === 'ping') {
        send({ type: 'pong', seq: msg.seq, clientTs: msg.ts, serverTs: rxAt });
        return;
      }

      if (msg.type === 'warmup') {
        if (requestedProvider !== 'local-stream-sim') {
          getAdapter(msg.channel);
        }
        send({ type: 'warmup_ack', channel: msg.channel || 'caller', provider: requestedProvider, serverTs: rxAt });
        return;
      }

      if (msg.type === 'audio_chunk') {
        if (msg.utteranceId && !utteranceServerRxTs.has(msg.utteranceId)) {
          utteranceServerRxTs.set(msg.utteranceId, rxAt);
        }
        enqueueFrame(msg.seq, rxAt, () => {
          const buf = msg.audioBase64 ? Buffer.from(msg.audioBase64, 'base64') : Buffer.alloc(0);
          if (buf.length <= MAX_FRAME_BYTES) {
            dbg?.audio(buf, { commit: Boolean(msg.commit), utteranceId: msg.utteranceId });
            getAdapter(msg.channel).pushAudio(buf, { commit: Boolean(msg.commit), utteranceId: msg.utteranceId || null });
          }
          send({ type: 'ack', seq: msg.seq, channel: msg.channel || 'caller', serverReceivedAtMs: rxAt, serverTs: Date.now() });
        });
        return;
      }

      if (msg.type === 'commit') {
        dbg?.note('commit_msg', { utt: msg.utteranceId });
        const doCommit = () => {
          if (requestedProvider !== 'local-stream-sim' && typeof consumeDailyQuota === 'function') {
            const quota = consumeDailyQuota(1);
            if (!quota.allowed) {
              send({ type: 'error', error: 'Daily speech engine limit reached.', serverTs: Date.now() });
              return;
            }
          }
          getAdapter(msg.channel).commit(msg.utteranceId || null);
        };
        if (frameQueue.length > 0) {
          // Ensure prior queued audio frames flush into the adapter before commit executes (bounded like audio).
          enqueueFrame(msg.seq, rxAt, doCommit);
        } else {
          doCommit();
        }
        return;
      }

      if (msg.type === 'sim_utterance') {
        if (!allowDebugCommands) {
          send({
            type: 'error',
            code: 'debug_disabled',
            error: 'Simulation commands are disabled in production.',
            serverTs: rxAt,
          });
          return;
        }
        if (msg.utteranceId && !utteranceServerRxTs.has(msg.utteranceId)) {
          utteranceServerRxTs.set(msg.utteranceId, rxAt);
        }
        const adapter = getAdapter(msg.channel);
        if (typeof adapter.simulateUtterance === 'function') {
          adapter.simulateUtterance(msg);
        } else {
          send({
            type: 'final',
            utteranceId: msg.utteranceId,
            channel: msg.channel || 'caller',
            text: msg.text,
            language: msg.lang || 'mix',
            confidence: msg.confidence ?? 0.9,
            engine: 'Simulated stream',
            serverReceivedAtMs: rxAt,
            asrSentAtMs: rxAt,
            asrReceivedAtMs: Date.now(),
            serverTs: Date.now(),
          });
        }
        return;
      }

      if (msg.type === 'simulate_asr_failure') {
        if (!allowDebugCommands) {
          send({
            type: 'error',
            code: 'debug_disabled',
            error: 'Simulation commands are disabled in production.',
            serverTs: rxAt,
          });
          return;
        }
        send({
          type: 'error',
          channel: msg.channel || 'caller',
          error: msg.detail || 'Simulated upstream ASR failure',
          serverTs: rxAt,
        });
      }
    };
    ws.on('message', (raw, isBinary) => {
      try {
        handleMessage(raw, isBinary);
      } catch (e) {
        // Defense in depth: a handler bug drops this frame, never the process.
        console.error('[ws] frame handler error:', e instanceof Error ? e.message : e);
        send({ type: 'error', error: 'Frame could not be processed', serverTs: Date.now() });
      }
    });

    ws.on('close', () => {
      dbg?.close();
      closed = true;
      frameQueue.length = 0;
      utteranceServerRxTs.clear();
      const nextCount = Math.max(0, (ipCounts.get(clientIp) || 1) - 1);
      if (nextCount === 0) ipCounts.delete(clientIp);
      else ipCounts.set(clientIp, nextCount);
      for (const adapter of adapters.values()) adapter.close();
      adapters.clear();
    });
  });

  return {
    wss,
    close: () =>
      new Promise((resolve) => {
        httpServer.off('upgrade', upgradeHandler);
        clearInterval(heartbeat);
        for (const client of wss.clients) {
          try {
            client.close();
          } catch {
            /* ignore */
          }
        }
        wss.close(() => resolve());
      }),
  };
}
