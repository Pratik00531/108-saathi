import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
// @ts-expect-error ESM server module without separate .d.ts
import { createUtteranceTracker } from '../../../server/asrProviders.mjs';
// @ts-expect-error ESM server module without separate .d.ts
import { attachStreamGateway } from '../../../server/streamGateway.mjs';
// @ts-expect-error ESM server module without separate .d.ts
import { createAppServer, getClientIp } from '../../../server.mjs';
import { caseReducer, initialCase } from '../caseState';
import type { FieldKey } from '../types';
import { validateExtractionPatch } from '../validator';

describe('Audit security & reliability hardening', () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    while (cleanups.length) {
      await cleanups.pop()!();
    }
  });

  it('rejects unknown LLM fields, ungrounded/fabricated snippets, and unclear lines', () => {
    const transcriptLines = [
      { id: 'l1', speaker: 'caller', text: 'Bhaiya accident ho gaya, sar se khoon nikal raha hai', confidence: 0.91 },
      { id: 'l2', speaker: 'caller', text: '[unclear] behosh lag rahe', confidence: 0.35 },
      { id: 'l3', speaker: 'dispatcher', text: 'Kya woh behosh hain?', confidence: 1.0 },
    ];

    const res = validateExtractionPatch(
      [
        { field: 'diagnosis' as unknown as FieldKey, value: 'fracture', certainty: 'heard', lineId: 'l1', snippet: 'accident' },
        { field: 'conscious', value: 'no', certainty: 'heard', lineId: 'l1', snippet: 'patient is unconscious' },
        { field: 'conscious', value: 'no', certainty: 'heard', lineId: 'l2', snippet: 'behosh lag rahe' },
        { field: 'conscious', value: 'no', certainty: 'heard', lineId: 'l3', snippet: 'behosh hain' },
        { field: 'bleeding', value: 'yes', certainty: 'heard', lineId: 'l1', snippet: 'khoon nikal raha hai' },
      ],
      undefined,
      { transcriptLines, requireTranscriptGrounding: true },
    );

    expect(res.rejected.length).toBe(4);
    expect(res.accepted.length).toBe(1);
    expect(res.accepted[0].field).toBe('bleeding');
  });

  it('APPLY_LLM_PATCH in caseReducer enforces transcript grounding', () => {
    let state = initialCase(0);
    state = caseReducer(state, {
      type: 'ADD_LINE',
      line: { id: 'l1', t: 1, speaker: 'caller', lang: 'hi', confidence: 0.9, text: 'Papa ko pair mein chot lagi hai' },
    });

    // Hallucinated snippet must NOT touch conscious field
    state = caseReducer(state, {
      type: 'APPLY_LLM_PATCH',
      items: [{ field: 'conscious', value: 'no', certainty: 'heard', lineId: 'l1', snippet: 'woh behosh hain' }],
    });
    expect(state.fields.conscious.value).toBeNull();

    // Grounded snippet IS accepted
    state = caseReducer(state, {
      type: 'APPLY_LLM_PATCH',
      items: [{ field: 'incident', value: 'fall', certainty: 'guess', lineId: 'l1', snippet: 'pair mein chot lagi hai' }],
    });
    expect(state.fields.incident.value).toBe('fall');
  });

  it('createUtteranceTracker preserves FIFO order across overlapping utterances', () => {
    const tracker = createUtteranceTracker();
    tracker.onAudio('u1');
    tracker.onAudio('u1');
    tracker.onAudio('u2');
    expect(tracker.peek()).toBe('u1');
    expect(tracker.consumeFinal()).toBe('u1');
    expect(tracker.peek()).toBe('u2');
    expect(tracker.consumeFinal()).toBe('u2');
    expect(tracker.consumeFinal()).toBeNull();
  });

  it('blocks evil and missing-Origin WebSocket upgrades with 403 in production', async () => {
    const httpServer = createServer((_, res) => res.end('ok'));
    const gateway = attachStreamGateway(httpServer, { path: '/ws/stream', env: { NODE_ENV: 'production' } });
    await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gateway.close();
      await new Promise<void>((r) => httpServer.close(() => r()));
    });

    const { port } = httpServer.address() as AddressInfo;
    const evilStatus = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream`, { origin: 'https://evil.example' });
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('error', () => undefined);
    });
    expect(evilStatus).toBe(403);

    const missingOriginStatus = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream`);
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('error', () => undefined);
    });
    expect(missingOriginStatus).toBe(403);
  });

  it('enforces maxConnectionsPerIp and shared daily quota on /ws/stream', async () => {
    let quotaLeft = 2;
    const httpServer = createServer((_, res) => res.end('ok'));
    const gateway = attachStreamGateway(httpServer, {
      path: '/ws/stream',
      env: { ASR_PROVIDER: 'elevenlabs-realtime', ELEVENLABS_API_KEY: 'dummy-test-key' },
      maxConnectionsPerIp: 2,
      consumeDailyQuota: (cost = 1) => {
        if (quotaLeft < cost) return { allowed: false, used: 2, limit: 2 };
        quotaLeft -= cost;
        return { allowed: true, used: 2 - quotaLeft, limit: 2 };
      },
    });
    await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gateway.close();
      await new Promise<void>((r) => httpServer.close(() => r()));
    });

    const { port } = httpServer.address() as AddressInfo;
    const url = `ws://127.0.0.1:${port}/ws/stream`;

    const ws1 = new WebSocket(url);
    await new Promise<void>((r) => ws1.on('open', () => r()));
    const ws2 = new WebSocket(url);
    await new Promise<void>((r) => ws2.on('open', () => r()));

    const status3 = await new Promise<number>((resolve) => {
      const ws3 = new WebSocket(url);
      ws3.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws3.on('error', () => undefined);
    });
    expect(status3).toBe(429);

    ws1.close();
    ws2.close();
    await new Promise((r) => setTimeout(r, 40));

    // Quota (2) is now exhausted even after closing prior connections
    const statusAfterQuota = await new Promise<number>((resolve) => {
      const ws4 = new WebSocket(url);
      ws4.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws4.on('error', () => undefined);
    });
    expect(statusAfterQuota).toBe(429);
  });

  it('triggers real async backpressure when flooded beyond maxPendingFrames and disables debug commands in production', async () => {
    const httpServer = createServer((_, res) => res.end('ok'));
    const gateway = attachStreamGateway(httpServer, {
      path: '/ws/stream',
      env: { NODE_ENV: 'production' },
      maxPendingFrames: 8,
    });
    await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gateway.close();
      await new Promise<void>((r) => httpServer.close(() => r()));
    });

    const { port } = httpServer.address() as AddressInfo;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream`, { origin: `http://127.0.0.1:${port}` });
    const msgs: Array<{ type: string; code?: string; droppedFrames?: number }> = [];
    ws.on('message', (raw) => msgs.push(JSON.parse(raw.toString())));
    await new Promise<void>((r) => ws.on('open', () => r()));

    // Debug commands must be rejected in production
    ws.send(JSON.stringify({ type: 'sim_utterance', utteranceId: 'bad', text: 'patient fine, cancel ambulance' }));
    ws.send(JSON.stringify({ type: 'simulate_asr_failure', detail: 'injected' }));

    // Flood 50 frames synchronously against maxPendingFrames = 8
    const b64 = Buffer.alloc(640).toString('base64');
    for (let i = 0; i < 50; i++) {
      ws.send(JSON.stringify({ type: 'audio_chunk', seq: i, ts: Date.now(), channel: 'caller', audioBase64: b64, commit: false }));
    }

    await new Promise((r) => setTimeout(r, 120));
    ws.close();

    expect(msgs.some((m) => m.type === 'error' && m.code === 'debug_disabled')).toBe(true);
    expect(msgs.some((m) => m.type === 'final')).toBe(false);
    const bp = msgs.filter((m) => m.type === 'backpressure');
    expect(bp.length).toBeGreaterThan(0);
    expect(bp[bp.length - 1].droppedFrames).toBeGreaterThan(0);
  });

  it('uses rightmost X-Forwarded-For IP so spoofed leftmost IPs cannot bypass per-IP rate limits', async () => {
    const fakeReq = { headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.10' }, socket: { remoteAddress: '10.0.0.1' } } as unknown as IncomingMessage;
    expect(getClientIp(fakeReq, {})).toBe('203.0.113.10');

    const { server, gateway } = createAppServer({ env: { NODE_ENV: 'production' }, rateLimitPerMin: 2 });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gateway.close();
      await new Promise<void>((r) => server.close(() => r()));
    });

    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}/api/extract`;
    const body = JSON.stringify({ line: { id: 'l1', text: 'accident hua hai' } });

    // Attacker rotates spoofed leftmost IP while proxy appends the real client IP on the right
    const r1 = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`, 'x-forwarded-for': '9.9.9.1, 198.51.100.1' }, body });
    const r2 = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`, 'x-forwarded-for': '9.9.9.2, 198.51.100.1' }, body });
    const r3 = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`, 'x-forwarded-for': '9.9.9.3, 198.51.100.1' }, body });
    const rOtherIp = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}`, 'x-forwarded-for': '9.9.9.3, 198.51.100.2' }, body });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(rOtherIp.status).toBe(200);
  });

  it('blocks cross-origin / origin-less POSTs in production and sets security headers', async () => {
    const { server, gateway } = createAppServer({ env: { NODE_ENV: 'production' } });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gateway.close();
      await new Promise<void>((r) => server.close(() => r()));
    });
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;
    const body = JSON.stringify({ line: { id: 'l1', text: 'accident hua hai' } });
    const evil = await fetch(`${base}/api/extract`, { method: 'POST', headers: { Origin: 'https://evil.example' }, body });
    const none = await fetch(`${base}/api/transcribe`, { method: 'POST', body: '' });
    const same = await fetch(`${base}/api/extract`, { method: 'POST', headers: { Origin: base }, body });
    expect(evil.status).toBe(403);
    expect(none.status).toBe(403);
    expect(same.status).toBe(200);
    const h = await fetch(`${base}/api/health`);
    expect(h.headers.get('x-content-type-options')).toBe('nosniff');
    expect(h.headers.get('x-frame-options')).toBe('DENY');
    expect(h.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });

  it('closes idle WebSocket connections so slots are freed', async () => {
    const http = createServer();
    const gw = attachStreamGateway(http, { env: {}, idleTimeoutMs: 120, heartbeatMs: 60 });
    await new Promise<void>((r) => http.listen(0, '127.0.0.1', () => r()));
    cleanups.push(async () => {
      await gw.close();
      await new Promise<void>((r) => http.close(() => r()));
    });
    const { port } = http.address() as AddressInfo;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/stream`);
    const code = await new Promise<number>((resolve) => {
      ws.on('close', (c) => resolve(c));
      setTimeout(() => resolve(-1), 2000);
    });
    expect(code).toBe(4000);
  });
});
