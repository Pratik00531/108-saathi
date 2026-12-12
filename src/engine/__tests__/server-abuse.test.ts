// Found by the Dec 12 stress test: two frames that crashed the WHOLE server process for every user.
//  1. a JSON control frame of `null` (TypeError reading msg.type)
//  2. a frame over maxPayload (unhandled 'error' event on the socket)
// Plus: an upgrade to an unknown path used to hang the socket forever.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
// @ts-expect-error JS module
import { attachStreamGateway, sanitizeControl } from '../../../server/streamGateway.mjs';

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
