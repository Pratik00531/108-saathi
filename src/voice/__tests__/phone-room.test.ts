// Phone call mode rooms: exactly one dispatcher desk and one phone per code, the phone hangs up when the desk
// leaves, guessing codes is rate limited, and two rooms never see each other's call.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreamCallClient, type StreamClientHandlers } from '../streamClient';
import WebSocket from 'ws';
// @ts-expect-error JS module
import { attachStreamGateway } from '../../../server/streamGateway.mjs';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function start(options: Record<string, unknown> = {}) {
  const httpServer = createServer((_, res) => res.end('ok'));
  const gateway = attachStreamGateway(httpServer, { path: '/ws/stream', env: { ASR_PROVIDER: 'local-stream-sim' }, ...options });
  await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', () => r()));
  cleanups.push(async () => {
    await gateway.close();
    await new Promise<void>((r) => httpServer.close(() => r()));
  });
  const base = `ws://127.0.0.1:${(httpServer.address() as AddressInfo).port}/ws/stream`;
  return (role: 'desk' | 'caller', room: string) => `${base}?role=${role}&room=${room}`;
}

type Joined = { ws: WebSocket; msgs: Record<string, unknown>[] };
/** Resolves with the open socket (collecting every message), or the HTTP status the upgrade was refused with. */
const join = (url: string) =>
  new Promise<Joined | number>((resolve) => {
    const ws = new WebSocket(url);
    const msgs: Record<string, unknown>[] = [];
    ws.on('message', (m) => msgs.push(JSON.parse(m.toString())));
    ws.on('open', () => {
      cleanups.push(async () => {
        if (ws.readyState === WebSocket.OPEN) ws.close();
      });
      resolve({ ws, msgs });
    });
    ws.on('unexpected-response', (req, res) => {
      resolve(res.statusCode ?? 0);
      req.destroy();
    });
    ws.on('error', () => undefined);
  });
const joined = async (url: string) => {
  const r = await join(url);
  if (typeof r === 'number') throw new Error(`join refused with ${r}`);
  return r;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const closed = (ws: WebSocket) => new Promise<number>((r) => ws.once('close', (code) => r(code)));

describe('phone call rooms', () => {
  it('allows one desk per code: a second desk gets 409', async () => {
    const url = await start();
    await joined(url('desk', '4321'));
    expect(await join(url('desk', '4321'))).toBe(409);
  });

  it('allows one phone per code: a second phone gets 409', async () => {
    const url = await start();
    const desk = await joined(url('desk', '4321'));
    await joined(url('caller', '4321'));
    expect(await join(url('caller', '4321'))).toBe(409);
    await sleep(50);
    expect(desk.msgs.filter((m) => m.type === 'phone_status' && m.state === 'connected')).toHaveLength(1);
  });

  it('a phone can call again after hanging up', async () => {
    const url = await start();
    const desk = await joined(url('desk', '4321'));
    const first = await joined(url('caller', '4321'));
    const done = closed(first.ws);
    first.ws.close();
    await done;
    await sleep(50);
    expect(desk.msgs.some((m) => m.type === 'phone_status' && m.state === 'disconnected')).toBe(true);
    expect(typeof (await join(url('caller', '4321')))).toBe('object');
  });

  it('rejects a phone with no desk (404) and rate-limits repeated wrong codes (429)', async () => {
    const url = await start({ roomJoinFailLimit: 3 });
    expect(await join(url('caller', '1111'))).toBe(404);
    expect(await join(url('caller', '2222'))).toBe(404);
    expect(await join(url('caller', '3333'))).toBe(404);
    expect(await join(url('caller', '4444'))).toBe(429);
  });

  it('hangs up the phone when the desk stops, and frees the code', async () => {
    const url = await start();
    const desk = await joined(url('desk', '5555'));
    const phone = await joined(url('caller', '5555'));
    const phoneClosed = closed(phone.ws);
    desk.ws.close();
    expect(await phoneClosed).toBe(1000);
    expect(phone.msgs.some((m) => m.type === 'call_ended')).toBe(true);
    // The code is free again: a new desk can open it.
    await sleep(20);
    expect(typeof (await join(url('desk', '5555')))).toBe('object');
  });

  it('keeps rooms isolated: one room never sees another room’s phone', async () => {
    const url = await start();
    const deskA = await joined(url('desk', '1001'));
    const deskB = await joined(url('desk', '2002'));
    const phoneA = await joined(url('caller', '1001'));
    await sleep(50);
    expect(deskA.msgs.some((m) => m.type === 'phone_status' && m.state === 'connected')).toBe(true);
    expect(deskB.msgs.some((m) => m.type === 'phone_status')).toBe(false);
    // Hanging up room B must not end room A's call.
    deskB.ws.close();
    await sleep(80);
    expect(phoneA.ws.readyState).toBe(WebSocket.OPEN);
    expect(phoneA.msgs.some((m) => m.type === 'call_ended')).toBe(false);
  });
});

const quietHandlers = (over: Partial<StreamClientHandlers> = {}): StreamClientHandlers => ({
  onStateChange: () => undefined,
  onSpeaking: () => undefined,
  onPartial: () => undefined,
  onFinal: () => undefined,
  onError: () => undefined,
  ...over,
});

describe('phone call client', () => {
  it('the phone stops for good on call_ended (no reconnect, no fallback)', async () => {
    const url = await start();
    vi.stubGlobal('WebSocket', WebSocket);
    try {
      const desk = await joined(url('desk', '7777'));
      const states: string[] = [];
      let ended = 0;
      const phone = new StreamCallClient(quietHandlers({ onStateChange: (s) => states.push(s), onCallEnded: () => (ended += 1) }), {
        wsUrl: url('caller', '7777'),
        role: 'caller',
        room: '7777',
      });
      phone.connectSocket();
      await sleep(150);
      expect(states).toContain('connected');
      desk.ws.close();
      await sleep(600);
      expect(ended).toBe(1);
      expect(states).not.toContain('reconnecting');
      expect(states).not.toContain('fallback');
      phone.stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a desk measures latency from the server receive time, not from when the desk opened', async () => {
    let sock: { onopen: (() => void) | null; onmessage: ((ev: { data: string }) => void) | null } | null = null;
    class FakeWs {
      static OPEN = 1;
      static CLOSED = 3;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        sock = this;
      }
      send() {}
      close() {}
    }
    vi.stubGlobal('WebSocket', FakeWs);
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const finals: number[] = [];
      const desk = new StreamCallClient(quietHandlers({ onFinal: (ev) => finals.push(ev.speechEndedAtMs) }), {
        wsUrl: 'ws://x/ws/stream?role=desk&room=1234',
        role: 'desk',
        room: '1234',
      });
      desk.listen();
      sock!.onopen?.();
      vi.setSystemTime(1_000_000 + 5 * 60_000); // five minutes into the shift
      const now = Date.now();
      sock!.onmessage?.({ data: JSON.stringify({ type: 'final', text: 'papa gir gaye', utteranceId: 'u1', serverReceivedAtMs: now - 400 }) });
      sock!.onmessage?.({ data: JSON.stringify({ type: 'final', text: 'saans nahi', utteranceId: 'u2' }) });
      expect(finals[0]).toBe(now - 400);
      expect(finals[1]).toBe(now);
      desk.stop();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('bidirectional hangup: phone.stop() sends hangup to desk once, and 1000 close ends phone without reconnecting', async () => {
    const url = await start();
    vi.stubGlobal('WebSocket', WebSocket);
    try {
      const deskPeers: string[] = [];
      const desk = new StreamCallClient(
        quietHandlers({ onPeer: (st) => deskPeers.push(st) }),
        { wsUrl: url('desk', '8888'), role: 'desk', room: '8888' },
      );
      desk.listen();
      await sleep(80);

      const phone = new StreamCallClient(quietHandlers(), {
        wsUrl: url('caller', '8888'),
        role: 'caller',
        room: '8888',
        farField: true,
      });
      expect(phone.isFarField()).toBe(true);
      phone.setFarField(false);
      expect(phone.isFarField()).toBe(false);
      phone.connectSocket();
      await sleep(100);
      expect(deskPeers).toEqual(['connected']);

      // Caller ends call from phone -> desk immediately gets single disconnected status
      phone.stop();
      await sleep(120);
      expect(deskPeers).toEqual(['connected', 'disconnected']);
      desk.stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('caller treats proxy-coalesced 1000 close as call_ended without entering reconnect loop', () => {
    let sock: { onopen: (() => void) | null; onclose: ((ev: { code: number }) => void) | null } | null = null;
    class FakeWs {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        sock = this;
      }
      send() {}
      close() {}
    }
    vi.stubGlobal('WebSocket', FakeWs);
    try {
      const states: string[] = [];
      let ended = 0;
      const phone = new StreamCallClient(
        quietHandlers({ onStateChange: (s) => states.push(s), onCallEnded: () => (ended += 1) }),
        { wsUrl: 'ws://x/ws/stream?role=caller&room=9999', role: 'caller', room: '9999', farField: true },
      );
      phone.connectSocket();
      sock!.onopen?.();
      // Proxy closes socket with 1000 even if call_ended JSON frame was stripped
      sock!.onclose?.({ code: 1000 });
      expect(ended).toBe(1);
      expect(states).not.toContain('reconnecting');
      phone.stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
