// Minimal production server: serves the built app and a config endpoint.
// No secret keys are required. Optional keys only switch on extra features.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.env.PORT || 3000);
const DIST = join(process.cwd(), 'dist');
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
};

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');

  if (url.pathname === '/api/health') return json(res, 200, { ok: true });
  if (url.pathname === '/api/config') {
    return json(res, 200, {
      llmExtractor: Boolean(process.env.LLM_API_KEY),
      message: process.env.LLM_API_KEY ? 'LLM key set' : 'LLM key not set – using rule-based extractor',
    });
  }

  const safePath = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, safePath);
  if (!file.startsWith(DIST)) return json(res, 403, { error: 'forbidden' });
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    // SPA fallback
    file = join(DIST, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES['.html'] });
    res.end(data);
  }
}).listen(PORT, () => console.log(`108 Saathi running on http://localhost:${PORT}`));
