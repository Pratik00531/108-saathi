// Production server: serves the built app, config endpoint, batch STT proxy,
// optional delta LLM extractor, and persistent /ws/stream WebSocket ASR gateway.
// No secret keys are required to start. Keys stay on the server.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getActiveBiasTerms, isOutOfScopeScript, selectStreamingProvider, VOCABULARY_KEYTERMS } from './server/asrProviders.mjs';
import { addServerDictionaryEntry, loadServerDictionary, removeServerDictionaryEntry } from './server/districtDictionary.mjs';
import { attachStreamGateway, isOriginAllowed, resolveAllowedOrigins } from './server/streamGateway.mjs';

// Load .env for local `npm start` (Docker passes variables directly).
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]] && m[2] && !m[2].startsWith('your-')) process.env[m[1]] = m[2];
  }
}

const DIST = join(process.cwd(), 'dist');
const rawKey = (process.env.ELEVENLABS_API_KEY || '').trim();
const STT_KEY = rawKey.startsWith('your-') ? '' : rawKey;
const STT_MODEL = process.env.STT_MODEL || 'scribe_v2';
const STT_URL = process.env.STT_URL || 'https://api.elevenlabs.io/v1/speech-to-text';
const rawLlmKey = (process.env.LLM_API_KEY || '').trim();
const LLM_KEY = rawLlmKey.startsWith('your-') ? '' : rawLlmKey;
const LLM_URL = process.env.LLM_API_URL || 'https://api.openai.com/v1/chat/completions';
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

const MAX_AUDIO = 4 * 1024 * 1024;
const DAILY_LIMIT = Number(process.env.STT_DAILY_LIMIT || 500);
const LLM_DAILY_LIMIT = Number(process.env.LLM_DAILY_LIMIT || 500);
const VALID_FIELDS = new Set(['incident', 'patients', 'conscious', 'breathing', 'bleeding', 'location', 'callback']);
let day = new Date().toDateString();
let usedToday = 0;
let llmUsedToday = 0;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const KEYTERMS = VOCABULARY_KEYTERMS.slice(0, 45);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://server.arcgisonline.com; font-src 'self' data:; media-src 'self' blob:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};
const geocodeCache = new Map();

function json(res, code, body, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(code, { 'Content-Type': 'application/json', ...extraHeaders });
  res.end(JSON.stringify(body));
}

/** Thrown by readBody so the handler can answer 413 (also for chunked uploads with no Content-Length). */
class TooLargeError extends Error {}

function tooLarge(res, req, message) {
  // Answer first, then close: the client sees a clean 413 instead of a reset socket.
  json(res, 413, { error: message }, { Connection: 'close' });
  res.on('finish', () => setTimeout(() => req.destroy(), 50));
}

function resetDailyCountersIfNewDay() {
  const today = new Date().toDateString();
  if (today !== day) {
    day = today;
    usedToday = 0;
    llmUsedToday = 0;
  }
}

export function consumeDailyQuota(cost = 1) {
  resetDailyCountersIfNewDay();
  if (usedToday + cost > DAILY_LIMIT) {
    return { allowed: false, used: usedToday, limit: DAILY_LIMIT };
  }
  usedToday += cost;
  return { allowed: true, used: usedToday, limit: DAILY_LIMIT };
}

export function getClientIp(req, env = process.env) {
  if (env.TRUST_PROXY !== 'false') {
    const xff = req.headers?.['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
      const last = parts[parts.length - 1];
      if (last) return last;
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function normalizeGrounding(s) {
  return String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createRateLimiter(limitPerMin = 60) {
  const hits = new Map();
  let lastSweep = Date.now();
  return (ip, bucket = 'default') => {
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    if (now - lastSweep > 60_000 || hits.size > 5000) {
      for (const [k, list] of hits) if (!list.length || now - list[list.length - 1] >= 60_000) hits.delete(k);
      lastSweep = now;
    }
    const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
    list.push(now);
    hits.set(key, list);
    return list.length > limitPerMin;
  };
}

const isRateLimited = createRateLimiter(60);

function readBody(req, maxBytes = MAX_AUDIO) {
  return new Promise((resolve, reject) => {
    // Declared too large: refuse before reading, so the client gets a clean 413 instead of a reset socket.
    if (Number(req.headers['content-length'] || 0) > maxBytes) {
      reject(new TooLargeError('too large'));
      return;
    }
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        // Chunked upload over the limit: stop buffering, keep draining (bounded by the 413 + close below).
        if (!tooBig) {
          tooBig = true;
          chunks.length = 0;
          req.pause();
          reject(new TooLargeError('too large'));
        }
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function transcribe(req, res, url, rateLimitFn = isRateLimited) {
  if (!STT_KEY) return json(res, 503, { error: 'Speech engine key not set. Using the browser engine.' });
  const ip = getClientIp(req);
  if (rateLimitFn(ip, 'transcribe')) return json(res, 429, { error: 'Too many requests, wait a minute.' });
  let audio;
  try {
    audio = await readBody(req);
  } catch (e) {
    if (e instanceof TooLargeError) return tooLarge(res, req, 'Audio too large.');
    return json(res, 400, { error: 'Upload failed.' });
  }
  if (audio.length < 1000) return json(res, 400, { error: 'Audio too short.' });
  // Quota is spent only on a request that will actually reach the paid engine.
  if (!consumeDailyQuota(1).allowed) {
    return json(res, 429, { error: 'Daily speech engine limit reached. Using the browser engine is still possible.' });
  }

  const prior = url.searchParams.get('prior');
  const call = async (language) => {
    const form = new FormData();
    form.append('model_id', STT_MODEL);
    form.append('file', new Blob([audio], { type: req.headers['content-type'] || 'audio/webm' }), 'utterance');
    form.append('tag_audio_events', 'false');
    form.append('timestamps_granularity', 'word');
    if (language) form.append('language_code', language);
    for (const k of getActiveBiasTerms(45)) form.append('keyterms', k);
    const r = await fetch(STT_URL, { method: 'POST', headers: { 'xi-api-key': STT_KEY }, body: form });
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}));
      const msg =
        detail?.detail?.status === 'missing_permissions'
          ? 'The ElevenLabs key needs the Speech to Text permission.'
          : r.status === 401
            ? 'The ElevenLabs key was rejected.'
            : `Speech engine error ${r.status}`;
      throw new Error(msg);
    }
    const d = await r.json();
    const words = (d.words || []).filter((w) => w.type === 'word');
    const probs = words.map((w) => (typeof w.logprob === 'number' ? Math.exp(w.logprob) : null)).filter((p) => p !== null);
    return {
      text: (d.text || '').trim(),
      language: d.language_code || language || '',
      languageConfidence: typeof d.language_probability === 'number' ? d.language_probability : 1,
      confidence: probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : 0.8,
    };
  };

  try {
    let result = await call(null);
    if (prior && /^(hi|gu|en)$/.test(prior) && result.languageConfidence < 0.6 && !result.language.startsWith(prior)) {
      const retry = await call(prior);
      if (retry.text) result = { ...retry, languageConfidence: result.languageConfidence, retriedWith: prior };
    }
    // Noise transcribed as Russian/Turkish/etc.: retry once in the expected language, else return nothing.
    if (isOutOfScopeScript(result.text)) {
      const lang = prior && /^(hi|gu|en)$/.test(prior) ? prior : 'hi';
      const retry = await call(lang);
      result = isOutOfScopeScript(retry.text) ? { ...retry, text: '', unclear: true } : { ...retry, retriedWith: lang };
    }
    return json(res, 200, { ...result, engine: `ElevenLabs ${STT_MODEL}` });
  } catch (e) {
    return json(res, 502, { error: e instanceof Error ? e.message : 'Could not reach the speech engine.' });
  }
}

/**
 * Type-checks the client line. A value like {"text":{"toString":null}} used to throw inside String() and,
 * being in an async handler, became an unhandled rejection that killed the process.
 */
export function validateExtractLine(l) {
  if (!l || typeof l !== 'object' || Array.isArray(l)) return null;
  if (typeof l.text !== 'string' || !l.text.trim() || l.text.length > 2000) return null;
  if (typeof l.id !== 'string' || !l.id || l.id.length > 80) return null;
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  return {
    id: l.id,
    text: l.text,
    speaker: str(l.speaker, 20),
    channel: str(l.channel, 20),
    lang: str(l.lang, 8),
    t: Number.isFinite(l.t) ? l.t : undefined,
    confidence: Number.isFinite(l.confidence) ? l.confidence : undefined,
  };
}

async function extractDelta(req, res, rateLimitFn = isRateLimited) {
  const ip = getClientIp(req);
  if (rateLimitFn(ip, 'extract')) return json(res, 429, { error: 'Too many extraction requests, wait a minute.' });
  if (!LLM_KEY) return json(res, 200, { enabled: false, items: [] });

  let raw;
  try {
    raw = await readBody(req, 64 * 1024);
  } catch (e) {
    if (e instanceof TooLargeError) return tooLarge(res, req, 'Payload too large.');
    return json(res, 400, { error: 'Upload failed.' });
  }
  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    return json(res, 400, { error: 'Invalid JSON.' });
  }
  const line = validateExtractLine(body?.line);
  if (!line) return json(res, 400, { error: 'Missing or invalid line payload.' });
  body.missingFields = Array.isArray(body.missingFields) ? body.missingFields.filter((f) => typeof f === 'string' && VALID_FIELDS.has(f)) : [];
  body.compactState = body.compactState && typeof body.compactState === 'object' && !Array.isArray(body.compactState) ? body.compactState : {};
  // Never send dispatcher speech, unclear audio or low-confidence text to the LLM (and do not spend quota on it).
  const confidence = typeof line.confidence === 'number' ? line.confidence : 1;
  if (line.speaker === 'dispatcher' || line.channel === 'dispatcher' || confidence < 0.6 || /\[unclear\]/i.test(String(line.text))) {
    return json(res, 200, { enabled: true, items: [], skipped: 'not a clear caller line' });
  }
  resetDailyCountersIfNewDay();
  if (llmUsedToday >= LLM_DAILY_LIMIT) {
    return json(res, 429, { enabled: true, fallback: true, items: [], error: 'Daily LLM extractor limit reached.' });
  }
  llmUsedToday += 1;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 750);
  try {
    const prompt = {
      line,
      missingFields: body.missingFields || [],
      compactState: body.compactState || {},
      rules:
        'Extract ONLY explicitly stated emergency dispatch facts as JSON {"items":[{"field":"incident|patients|conscious|breathing|bleeding|location|callback","value":"...","certainty":"heard|guess","snippet":"...","lineId":"..."}]}. Never invent details, never diagnose, never output medical instructions. If uncertain, return [].',
    };
    const r = await fetch(LLM_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LLM_KEY}` },
      body: JSON.stringify({
        model: LLM_MODEL,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You are a strict schema-constrained 108 emergency dispatch extractor. Output JSON only.' },
          { role: 'user', content: JSON.stringify(prompt) },
        ],
      }),
      signal: controller.signal,
    });
    if (!r.ok) return json(res, 200, { enabled: true, fallback: true, items: [] });
    const data = await r.json();
    const content = data?.choices?.[0]?.message?.content;
    const parsed = content ? JSON.parse(content) : { items: [] };
    const normLine = normalizeGrounding(line.text);
    const items = (Array.isArray(parsed.items) ? parsed.items : []).filter((it) => {
      if (!it || !VALID_FIELDS.has(it.field) || !it.snippet) return false;
      const normSnippet = normalizeGrounding(it.snippet);
      return normSnippet.length >= 2 && normLine.includes(normSnippet);
    });
    return json(res, 200, { enabled: true, items });
  } catch {
    return json(res, 200, { enabled: true, fallback: true, items: [] });
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeIndia(req, res, url, rateLimitFn = isRateLimited) {
  const ip = getClientIp(req);
  if (rateLimitFn(ip, 'geocode')) return json(res, 429, { found: false, error: 'Too many requests.' });
  const q = (url.searchParams.get('q') || '').trim();
  if (q.length < 2 || q.length > 120) return json(res, 400, { found: false });
  const cacheKey = q.toLowerCase();
  if (geocodeCache.has(cacheKey)) return json(res, 200, geocodeCache.get(cacheKey));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=1&q=${encodeURIComponent(q)}`,
      {
        headers: { 'User-Agent': '108-Saathi/1.0 (emergency-dispatch-demo)', Accept: 'application/json' },
        signal: controller.signal,
      },
    );
    if (!r.ok) return json(res, 200, { found: false });
    const rows = await r.json();
    const top = Array.isArray(rows) ? rows[0] : null;
    const lat = Number(top?.lat);
    const lng = Number(top?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 6.5 || lat > 37.5 || lng < 68.0 || lng > 97.5) {
      return json(res, 200, { found: false });
    }
    const result = { found: true, lat, lng, radiusKm: 2.5, label: String(top.display_name || q).slice(0, 120) };
    if (geocodeCache.size >= 500) geocodeCache.delete(geocodeCache.keys().next().value);
    geocodeCache.set(cacheKey, result);
    return json(res, 200, result);
  } catch {
    return json(res, 200, { found: false });
  } finally {
    clearTimeout(timer);
  }
}

export function createAppServer(options = {}) {
  const streamingProvider = selectStreamingProvider(options.env || process.env);
  const rateLimitFn = options.rateLimiter || createRateLimiter(options.rateLimitPerMin ?? 60);
  const env = options.env || process.env;
  const requirePostOrigin =
    options.requireOrigin !== undefined ? Boolean(options.requireOrigin) : env.NODE_ENV === 'production' && env.ALLOW_NON_BROWSER_API !== 'true';
  const allowedOrigins = resolveAllowedOrigins(env, options.allowedOrigins);
  const server = createServer((req, res) => {
    // Any bug in one request answers 500 for that request only; it can never take the process down.
    handleRequest(req, res).catch((e) => {
      console.error('[http] handler error:', e instanceof Error ? e.message : e);
      json(res, 500, { error: 'Internal error.' });
    });
  });
  const handleRequest = async (req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      return json(res, 400, { error: 'Bad request URL.' }); // "GET http://[bad" used to crash the process
    }
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (url.pathname.startsWith('/api/') && req.method === 'POST' && !isOriginAllowed(req, allowedOrigins, requirePostOrigin)) {
      return json(res, 403, { error: 'Cross-origin request blocked.' });
    }

    if (url.pathname === '/api/health') return json(res, 200, { ok: true, streamingProvider });
    if (url.pathname === '/api/config') {
      return json(res, 200, {
        stt: STT_KEY ? `ElevenLabs ${STT_MODEL}` : null,
        // Any configured streaming engine (Sarvam / Deepgram / ElevenLabs realtime) enables the live mic over /ws/stream.
        streamingStt: streamingProvider !== 'local-stream-sim' ? streamingProvider : null,
        streamingProvider,
        // Set by `npm run phone` (the https tunnel link) so the QR code works on the caller's phone.
        phoneUrl: process.env.PUBLIC_PHONE_URL || null,
        wsPath: '/ws/stream',
        llmExtractor: Boolean(LLM_KEY),
        vocabularyCount: VOCABULARY_KEYTERMS.length,
        customDictionaryCount: loadServerDictionary().length,
        message: STT_KEY
          ? `Speech engine: ${streamingProvider} / ElevenLabs ${STT_MODEL}. Facts: streaming hybrid rules (${VOCABULARY_KEYTERMS.length} contextual terms).`
          : `Speech engine: browser + WebSocket stream (${streamingProvider}). Facts: streaming rules (${VOCABULARY_KEYTERMS.length} contextual terms). No external keys set.`,
      });
    }
    if (url.pathname === '/api/geocode' && req.method === 'GET') return geocodeIndia(req, res, url, rateLimitFn);
    if (url.pathname === '/api/dictionary' && req.method === 'GET') {
      const entries = loadServerDictionary();
      return json(res, 200, { entries, biasTermsCount: getActiveBiasTerms(45).length });
    }
    if (url.pathname === '/api/dictionary' && req.method === 'POST') {
      if (rateLimitFn(getClientIp(req), 'dictionary')) return json(res, 429, { error: 'Too many requests, wait a minute.' });
      let raw;
      try {
        raw = await readBody(req, 16 * 1024);
      } catch (e) {
        if (e instanceof TooLargeError) return tooLarge(res, req, 'Payload too large.');
        return json(res, 400, { error: 'Upload failed.' });
      }
      let body;
      try {
        body = JSON.parse(raw.toString('utf8'));
      } catch {
        return json(res, 400, { error: 'Invalid JSON.' });
      }
      const saved = addServerDictionaryEntry(body);
      if (!saved.ok) return json(res, 400, { error: saved.error });
      return json(res, 201, { entry: saved.entry, entries: saved.entries, biasTermsCount: getActiveBiasTerms(45).length });
    }
    if (url.pathname.startsWith('/api/dictionary/') && req.method === 'DELETE') {
      if (!isOriginAllowed(req, allowedOrigins, requirePostOrigin)) {
        return json(res, 403, { error: 'Cross-origin request blocked.' });
      }
      if (rateLimitFn(getClientIp(req), 'dictionary')) return json(res, 429, { error: 'Too many requests, wait a minute.' });
      let id;
      try {
        id = decodeURIComponent(url.pathname.slice('/api/dictionary/'.length));
      } catch {
        return json(res, 400, { error: 'Invalid entry ID.' });
      }
      const removed = removeServerDictionaryEntry(id);
      return json(res, 200, { ok: true, entries: removed.entries, biasTermsCount: getActiveBiasTerms(45).length });
    }
    if (url.pathname === '/api/transcribe' && req.method === 'POST') return transcribe(req, res, url, rateLimitFn);
    if (url.pathname === '/api/extract' && req.method === 'POST') return extractDelta(req, res, rateLimitFn);

    const safePath = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
    let file = join(DIST, safePath);
    if (!file.startsWith(DIST)) return json(res, 403, { error: 'forbidden' });
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      try {
        const data = await readFile(join(DIST, 'index.html'));
        res.writeHead(200, { 'Content-Type': TYPES['.html'] });
        res.end(data);
      } catch {
        json(res, 503, { error: 'App not built. Run npm run build.' });
      }
    }
  };

  const gateway = attachStreamGateway(server, {
    path: '/ws/stream',
    getClientIp,
    consumeDailyQuota,
    ...options,
  });
  return { server, gateway };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  // Last line of defence: log, never die, on a stray rejected promise (Node >= 15 exits on these by default).
  process.on('unhandledRejection', (e) => console.error('[process] unhandled rejection:', e instanceof Error ? e.message : e));
  const PORT = Number(process.env.PORT || 3000);
  const { server } = createAppServer();
  server.listen(PORT, () =>
    console.log(
      `108 Saathi running on http://localhost:${PORT} (stream: ${selectStreamingProvider(process.env)}${STT_KEY ? ', ElevenLabs enabled' : ''})`,
    ),
  );
}
