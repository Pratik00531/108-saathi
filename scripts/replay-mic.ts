// Usage: npm run dev:debug (or node server.mjs on :8799), then: npx vite-node scripts/replay-mic.ts debug-audio/<file>.wav new
// Replays a recorded live call through the real client VAD + /ws/stream + speech engine, to reproduce live-mic bugs.
// Replays a 16 kHz WAV through the SAME client VAD logic + our /ws/stream gateway + ElevenLabs realtime.
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import { VoiceActivityDetector } from '../src/voice/vad';
const [file, mode] = [process.argv[2], process.argv[3]];
const raw = readFileSync(file).subarray(44);
const pcm = new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 2));
const continuous = mode === 'new';
const vad = new VoiceActivityDetector({ sampleRate: 16000, frameMs: 100, hangoverMs: continuous ? 900 : 350 });
const ws = new WebSocket('ws://localhost:8799/ws/stream', { headers: { origin: 'http://localhost:8799' } });
const t0 = Date.now(); const finals: string[] = []; let commits = 0, sentMs = 0; let lastCommitAt = 0;
ws.on('message', (m) => { const e = JSON.parse(String(m)); if (e.type === 'final') finals.push(e.text + (e.engine?.includes('accurate') ? ' [A ' : ' [R ') + (Date.now() - lastCommitAt) + 'ms]'); });
await new Promise((r) => ws.on('open', r));
let utt = 0, seq = 0;
const send = (f: Int16Array, commit: boolean) => { sentMs += f.length / 16; ws.send(JSON.stringify({ type: 'audio_chunk', seq: seq++, channel: 'caller', utteranceId: `u${utt}`, audioBase64: Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString('base64'), commit })); if (commit) { commits++; lastCommitAt = Date.now(); } };
for (let i = 0; i + 1600 <= pcm.length; i += 1600) {
  const frame = pcm.slice(i, i + 1600);
  const r = vad.processFrame(frame);
  if (!continuous && r.speechStarted) utt++;
  if (continuous) { send(frame, r.speechEnded); if (r.speechEnded) utt++; }
  else r.emitFrames.forEach((f, k) => send(f, r.speechEnded && k === r.emitFrames.length - 1));
  await new Promise((s) => setTimeout(s, 100));
}
const tail = new Int16Array(16000); for (let k = 0; k < 10; k++) { const r = vad.processFrame(tail.slice(k * 1600, k * 1600 + 1600)); if (continuous) send(tail.slice(0, 1600), r.speechEnded); else r.emitFrames.forEach((f, j) => send(f, r.speechEnded && j === r.emitFrames.length - 1)); await new Promise((s) => setTimeout(s, 100)); }
await new Promise((s) => setTimeout(s, 3000));
console.log(`${mode}: commits=${commits} audioSent=${(sentMs / 1000).toFixed(1)}s\n  ` + finals.join(' | '));
process.exit(0);
