// Production server: serves the built app, a config endpoint and an optional
// speech-to-text proxy. No secret keys are required to start. With
// ELEVENLABS_API_KEY set, /api/transcribe uses ElevenLabs Scribe; the key
// stays on the server and never reaches the browser.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

// Load .env for local `npm start` (Docker passes variables directly).
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]] && m[2] && !m[2].startsWith('your-')) process.env[m[1]] = m[2];
  }
}

const PORT = Number(process.env.PORT || 3000);
const DIST = join(process.cwd(), 'dist');
const rawKey = (process.env.ELEVENLABS_API_KEY || '').trim();
const STT_KEY = rawKey.startsWith('your-') ? '' : rawKey; // a copied placeholder means no key
const STT_MODEL = process.env.STT_MODEL || 'scribe_v2';
const STT_URL = process.env.STT_URL || 'https://api.elevenlabs.io/v1/speech-to-text'; // override only for testing
const MAX_AUDIO = 4 * 1024 * 1024; // 4 MB per utterance
const DAILY_LIMIT = Number(process.env.STT_DAILY_LIMIT || 500); // protects the key on a public live link
let day = new Date().toDateString();
let usedToday = 0;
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

// Words that help the engine with emergency and Ahmedabad vocabulary.
const KEYTERMS = ['108', 'Naroda', 'Bapunagar', 'Nikol', 'Satellite', 'Shivranjani', 'char rasta', 'petrol pump', 'behosh', 'saans', 'khoon'];

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

// Simple per-IP limit so a public live link can't burn through the key.
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(ip, list);
  return list.length > 40;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_AUDIO) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function transcribe(req, res, url) {
  if (!STT_KEY) return json(res, 503, { error: 'Speech engine key not set. Using the browser engine.' });
  if (limited(req.socket.remoteAddress || 'x')) return json(res, 429, { error: 'Too many requests, wait a minute.' });
  if (new Date().toDateString() !== day) {
    day = new Date().toDateString();
    usedToday = 0;
  }
  if (usedToday >= DAILY_LIMIT) return json(res, 429, { error: 'Daily speech engine limit reached. Using the browser engine is still possible.' });
  usedToday++;
  let audio;
  try {
    audio = await readBody(req);
  } catch {
    return json(res, 413, { error: 'Audio too large.' });
  }
  if (audio.length < 1000) return json(res, 400, { error: 'Audio too short.' });

  const prior = url.searchParams.get('prior');
  const call = async (language) => {
    const form = new FormData();
    form.append('model_id', STT_MODEL);
    form.append('file', new Blob([audio], { type: req.headers['content-type'] || 'audio/webm' }), 'utterance');
    form.append('tag_audio_events', 'false');
    form.append('timestamps_granularity', 'word');
    if (language) form.append('language_code', language);
    for (const k of KEYTERMS) form.append('keyterms', k);
    const r = await fetch(STT_URL, { method: 'POST', headers: { 'xi-api-key': STT_KEY }, body: form });
    if (!r.ok) {
      const detail = await r.json().catch(() => ({}));
      const msg = detail?.detail?.status === 'missing_permissions'
        ? 'The ElevenLabs key needs the Speech to Text permission.'
        : r.status === 401 ? 'The ElevenLabs key was rejected.' : `Speech engine error ${r.status}`;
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
    let result = await call(null); // automatic language detection
    // Short utterances can fool detection ("લોહી નથી" heard as Marathi). Like a person on the
    // phone, fall back on the language the caller has been speaking, once, when unsure.
    if (prior && /^(hi|gu|en)$/.test(prior) && result.languageConfidence < 0.6 && !result.language.startsWith(prior)) {
      const retry = await call(prior);
      if (retry.text) result = { ...retry, languageConfidence: result.languageConfidence, retriedWith: prior };
    }
    return json(res, 200, { ...result, engine: `ElevenLabs ${STT_MODEL}` });
  } catch (e) {
    return json(res, 502, { error: e instanceof Error ? e.message : 'Could not reach the speech engine.' });
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');

  if (url.pathname === '/api/health') return json(res, 200, { ok: true });
  if (url.pathname === '/api/config') {
    return json(res, 200, {
      stt: STT_KEY ? `ElevenLabs ${STT_MODEL}` : null,
      message: STT_KEY ? `Speech engine: ElevenLabs ${STT_MODEL}. Facts: built-in language rules.` : 'Speech engine: browser. Facts: built-in language rules. No keys set.',
    });
  }
  if (url.pathname === '/api/transcribe' && req.method === 'POST') return transcribe(req, res, url);

  const safePath = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, safePath);
  if (!file.startsWith(DIST)) return json(res, 403, { error: 'forbidden' });
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    file = join(DIST, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES['.html'] });
    res.end(data);
  }
}).listen(PORT, () => console.log(`108 Saathi running on http://localhost:${PORT}${STT_KEY ? ' (speech engine: ElevenLabs)' : ''}`));
