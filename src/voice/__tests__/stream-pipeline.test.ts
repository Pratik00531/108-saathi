import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
// @ts-expect-error ESM server module without separate .d.ts
import { attachStreamGateway } from '../../../server/streamGateway.mjs';
import { caseReducer, initialCase, type CaseState } from '../../engine/caseState';
import { StreamingIntelligenceSession } from '../../engine/streamingPipeline';
import { StreamCallClient } from '../streamClient';

async function startTestServer() {
  const httpServer = createServer((_, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  const gateway = attachStreamGateway(httpServer, { path: '/ws/stream', env: {} });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const { port } = httpServer.address() as AddressInfo;
  return {
    port,
    wsUrl: `ws://127.0.0.1:${port}/ws/stream`,
    stop: async () => {
      await gateway.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

describe('WebSocket streaming gateway (/ws/stream)', () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    while (cleanups.length) {
      await cleanups.pop()!();
    }
  });

  it('streams audio chunks + simulated utterances and updates Dispatch Card incrementally', async () => {
    const srv = await startTestServer();
    cleanups.push(srv.stop);

    let state: CaseState = initialCase();
    const session = new StreamingIntelligenceSession({
      dispatch: (a) => {
        state = caseReducer(state, a);
      },
      getState: () => state,
    });

    const events: string[] = [];
    const ws = new WebSocket(srv.wsUrl);
    const done = new Promise<void>((resolve) => {
      ws.on('message', async (raw) => {
        const msg = JSON.parse(raw.toString());
        events.push(msg.type);
        if (msg.type === 'partial') {
          session.handleInterim({
            utteranceId: msg.utteranceId,
            speaker: msg.channel,
            text: msg.text,
            lang: 'mix',
            confidence: msg.confidence,
            speechStartedAtMs: Date.now() - 40,
          });
        } else if (msg.type === 'final') {
          await session.handleFinal({
            utteranceId: msg.utteranceId,
            line: {
              t: 2,
              speaker: msg.channel,
              lang: 'mix',
              confidence: msg.confidence,
              text: msg.text,
              engine: msg.engine,
            },
            speechStartedAtMs: Date.now() - 200,
            speechEndedAtMs: Date.now() - 10,
          });
          resolve();
        }
      });
    });

    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });

    // Stream a couple of PCM16 chunks first
    const pcm100ms = Buffer.alloc(3200);
    ws.send(JSON.stringify({ type: 'audio_chunk', seq: 0, ts: Date.now(), channel: 'caller', audioBase64: pcm100ms.toString('base64'), commit: false }));
    ws.send(
      JSON.stringify({
        type: 'sim_utterance',
        utteranceId: 'u1',
        channel: 'caller',
        lang: 'mix',
        confidence: 0.91,
        chunkDelayMs: 12,
        text: 'Naroda mein accident ho gaya, bahut khoon nikal raha hai',
      }),
    );

    await done;
    ws.close();

    expect(events).toContain('session_ready');
    expect(events).toContain('ack');
    expect(events).toContain('partial');
    expect(events).toContain('final');
    expect(state.fields.incident.value).toBe('accident');
    expect(state.fields.bleeding.value).toBe('heavy');
    expect(state.fields.location.value).toContain('Naroda');
    expect(session.getTelemetry().speechEndToCardMs.length).toBe(1);
  });

  it('recovers from mid-call network drop and handles simulated ASR failure gracefully', async () => {
    const srv = await startTestServer();
    cleanups.push(srv.stop);

    const ws1 = new WebSocket(srv.wsUrl);
    await new Promise<void>((resolve) => ws1.on('open', () => resolve()));
    ws1.close(); // simulate abrupt drop

    // Reconnect on new persistent socket
    const ws2 = new WebSocket(srv.wsUrl);
    const errors: string[] = [];
    await new Promise<void>((resolve) => ws2.on('open', () => resolve()));

    await new Promise<void>((resolve) => {
      ws2.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'error') {
          errors.push(msg.error);
          resolve();
        }
      });
      ws2.send(JSON.stringify({ type: 'simulate_asr_failure', detail: 'Upstream 503' }));
    });

    ws2.close();
    expect(errors).toEqual(['Upstream 503']);
  });

  it('acknowledges warmup frames on /ws/stream', async () => {
    const srv = await startTestServer();
    cleanups.push(srv.stop);

    const ws = new WebSocket(srv.wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.on('open', () => resolve());
      ws.on('error', reject);
    });

    const ack = await new Promise<{ type: string; channel?: string; provider?: string }>((resolve) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'warmup_ack') resolve(msg);
      });
      ws.send(JSON.stringify({ type: 'warmup', channel: 'caller' }));
    });

    ws.close();
    expect(ack.type).toBe('warmup_ack');
    expect(ack.channel).toBe('caller');
    expect(ack.provider).toBe('local-stream-sim');
  });

  it('fails fast to fallback after at most 2 quick retries when initial WebSocket connection fails', async () => {
    vi.useFakeTimers();
    let socketsOpened = 0;

    class FailingWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = FailingWebSocket.CONNECTING;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(_url: string) {
        socketsOpened += 1;
        setTimeout(() => {
          this.readyState = FailingWebSocket.CLOSED;
          this.onerror?.();
          this.onclose?.();
        }, 10);
      }
      send() {}
      close() {
        this.readyState = FailingWebSocket.CLOSED;
      }
    }

    vi.stubGlobal('WebSocket', FailingWebSocket);
    try {
      const states: string[] = [];
      const errors: string[] = [];
      const client = new StreamCallClient(
        {
          onStateChange: (s) => states.push(s),
          onSpeaking: () => undefined,
          onPartial: () => undefined,
          onFinal: () => undefined,
          onError: (m) => errors.push(m),
        },
        { wsUrl: 'ws://127.0.0.1:9/ws/stream' },
      );

      client.connectSocket();
      await vi.advanceTimersByTimeAsync(1000);
      client.stop();

      expect(socketsOpened).toBe(3); // initial attempt + 2 quick retries (phones on mobile data connect slower)
      expect(states).toContain('fallback');
      expect(errors.some((e) => e.includes('fallback'))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('surfaces provider_notice details (e.g. rejected Sarvam API key) via onError', async () => {
    class NoticeWebSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = NoticeWebSocket.OPEN;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(_url: string) {
        queueMicrotask(() => {
          this.onopen?.();
          this.onmessage?.({
            data: JSON.stringify({
              type: 'provider_notice',
              channel: 'caller',
              detail: 'Sarvam rejected the API key (403).',
            }),
          });
        });
      }
      send() {}
      close() {
        this.readyState = NoticeWebSocket.CLOSED;
      }
    }

    vi.stubGlobal('WebSocket', NoticeWebSocket);
    try {
      const errors: string[] = [];
      const client = new StreamCallClient(
        {
          onStateChange: () => undefined,
          onSpeaking: () => undefined,
          onPartial: () => undefined,
          onFinal: () => undefined,
          onError: (m) => errors.push(m),
        },
        { wsUrl: 'ws://127.0.0.1:9/ws/stream' },
      );

      client.connectSocket();
      await Promise.resolve();
      await Promise.resolve();
      client.stop();

      expect(errors).toContain('Sarvam rejected the API key (403).');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
