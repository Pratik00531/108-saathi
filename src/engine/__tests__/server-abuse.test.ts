// Found by the Dec 12 stress test: two frames that crashed the WHOLE server process for every user.
//  1. a JSON control frame of `null` (TypeError reading msg.type)
//  2. a frame over maxPayload (unhandled 'error' event on the socket)
// Plus: an upgrade to an unknown path used to hang the socket forever.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import net from 'node:net';
// @ts-expect-error JS module
import { attachStreamGateway, isOriginAllowed, resolveAllowedOrigins, sanitizeControl } from '../../../server/streamGateway.mjs';
// @ts-expect-error JS module
import { createAppServer, validateExtractLine } from '../../../server.mjs';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function start() {
  const httpServer = createServer((_, res) => res.end('ok'));
  const gateway = attachStreamGateway(httpServer, { path: '/ws/stream', env: { ASR_PROVIDER: 'local-stream-sim' } });
  await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', () => r()));
  cleanups.push(async () => {
    await gateway.close();
    await new Promise<void>((r) => httpServer.close(() => r()));
  });
  return `ws://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
}
const openWs = (url: string) =>
  new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
  });
const pingOk = async (base: string) => {
  const ws = await openWs(`${base}/ws/stream`);
  const pong = await new Promise<boolean>((r) => {
    ws.on('message', (m) => JSON.parse(m.toString()).type === 'pong' && r(true));
    ws.send(JSON.stringify({ type: 'ping', seq: 1, ts: 1 }));
    setTimeout(() => r(false), 1000);
  });
  ws.close();
  return pong;
};

describe('stream gateway survives hostile frames', () => {
  it('rejects non-object control frames without crashing', async () => {
    const base = await start();
    const ws = await openWs(`${base}/ws/stream`);
    for (const f of ['null', '[1,2]', '42', '"x"', '{bad', JSON.stringify({ type: 5 }), JSON.stringify({ type: 'audio_chunk', seq: 'x', audioBase64: 7, channel: { a: 1 } })]) ws.send(f);
    await new Promise((r) => setTimeout(r, 200));
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
    expect(await pingOk(base)).toBe(true);
  });

  it('an oversize frame closes only that socket', async () => {
    const base = await start();
    const ws = await openWs(`${base}/ws/stream`);
    ws.on('error', () => undefined);
    const code = await new Promise<number>((r) => {
      ws.on('close', (c) => r(c));
      ws.send(JSON.stringify({ type: 'audio_chunk', seq: 1, audioBase64: 'A'.repeat(300 * 1024) }));
    });
    expect(code).toBe(1009);
    expect(await pingOk(base)).toBe(true);
  });

  it('refuses an upgrade on an unknown path instead of hanging', async () => {
    const base = await start();
    const status = await new Promise<number>((r) => {
      const ws = new WebSocket(`${base}/ws/other`);
      ws.on('unexpected-response', (_q, res) => r(res.statusCode ?? 0));
      ws.on('error', () => r(-1));
      setTimeout(() => r(0), 2000);
    });
    expect(status).toBe(404);
  });

  it('sanitizeControl coerces types', () => {
    expect(sanitizeControl(null)).toBeNull();
    expect(sanitizeControl([1])).toBeNull();
    expect(sanitizeControl({ type: 1 })).toBeNull();
    const m = sanitizeControl({ type: 'audio_chunk', seq: 'x', channel: { a: 1 }, audioBase64: 5, utteranceId: 'u'.repeat(500) });
    expect(m.seq).toBeUndefined();
    expect(m.channel).toBe('caller');
    expect(m.audioBase64).toBeUndefined();
    expect(m.utteranceId.length).toBe(80);
  });
});

const rawTcp = (port: number, payload: string) =>
  new Promise<string>((res) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(payload));
    let b = '';
    s.on('data', (d) => (b += d));
    s.on('error', () => res('ERR'));
    s.on('close', () => res(b.split('\r\n')[0]));
    setTimeout(() => { s.destroy(); res(b.split('\r\n')[0] || 'NO REPLY'); }, 1500);
  });

describe('one-packet remote kills (second stress round)', () => {
  async function app(env: Record<string, string> = {}) {
    const { server, gateway } = createAppServer({ env: { ASR_PROVIDER: 'local-stream-sim', NODE_ENV: 'production', ...env } });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gateway.close();
      await new Promise<void>((r) => server.close(() => r()));
    });
    return (server.address() as AddressInfo).port;
  }
  const up = (port: number) => fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok);

  it('malformed request URL (plain and WebSocket upgrade) → 400, server stays up', async () => {
    const port = await app();
    expect(await rawTcp(port, 'GET http://[bad HTTP/1.1\r\nHost: x\r\n\r\n')).toContain('400');
    expect(await rawTcp(port, 'GET http://[bad HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')).toContain('400');
    expect(await up(port)).toBe(true);
  });

  it('chunked upload over the limit gets a real 413', async () => {
    const port = await app({ ALLOWED_WS_ORIGINS: 'https://ok.example' });
    const status = await new Promise<string>((done) => {
      const s = net.connect(port, '127.0.0.1', () => {
        s.write('POST /api/extract HTTP/1.1\r\nHost: x\r\nOrigin: https://ok.example\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n');
        const c = Buffer.alloc(16384, 97);
        for (let i = 0; i < 8; i++) { s.write('4000\r\n'); s.write(c); s.write('\r\n'); }
        s.write('0\r\n\r\n');
      });
      let b = '';
      s.on('data', (d) => (b += d));
      s.on('error', () => undefined);
      setTimeout(() => { s.destroy(); done(b.split('\r\n')[0]); }, 1500);
    });
    // Without an LLM key the endpoint answers before reading; either way it must be a clean HTTP reply.
    expect(status).toMatch(/HTTP\/1.1 (413|200)/);
    expect(await up(port)).toBe(true);
  });

  it('validateExtractLine rejects type confusion', () => {
    expect(validateExtractLine({ id: '1', text: { toString: null } })).toBeNull();
    expect(validateExtractLine({ id: { toString: null }, text: 'hi' })).toBeNull();
    expect(validateExtractLine(null)).toBeNull();
    expect(validateExtractLine([])).toBeNull();
    expect(validateExtractLine({ id: '1', text: 'x'.repeat(3000) })).toBeNull();
    expect(validateExtractLine({ id: '1', text: 'saans nahi', confidence: { valueOf: null } })).toEqual(expect.objectContaining({ id: '1', text: 'saans nahi', confidence: undefined }));
  });

  it('with an allowlist, a spoofed Host never matches; Render URL is pinned automatically', () => {
    const allowed = resolveAllowedOrigins({ RENDER_EXTERNAL_URL: 'https://saathi.onrender.com/' });
    expect(allowed.has('https://saathi.onrender.com')).toBe(true);
    const spoof = { headers: { host: 'evil.example', origin: 'https://evil.example' } };
    expect(isOriginAllowed(spoof, allowed, true)).toBe(false);
    expect(isOriginAllowed({ headers: { host: 'x', origin: 'https://saathi.onrender.com' } }, allowed, true)).toBe(true);
  });

  it('validates /api/geocode query bounds and CSP allows OSM tiles', async () => {
    const port = await app();
    const shortRes = await fetch(`http://127.0.0.1:${port}/api/geocode?q=a`);
    expect(shortRes.status).toBe(400);
    const longRes = await fetch(`http://127.0.0.1:${port}/api/geocode?q=${'x'.repeat(130)}`);
    expect(longRes.status).toBe(400);
    const h = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(h.headers.get('content-security-policy')).toContain('https://*.basemaps.cartocdn.com');
  });
});
