import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
// @ts-expect-error ESM server module without separate .d.ts
import { attachStreamGateway } from '../../../server/streamGateway.mjs';
import { caseReducer, initialCase, type CaseState } from '../../engine/caseState';
import { StreamingIntelligenceSession } from '../../engine/streamingPipeline';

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
});
