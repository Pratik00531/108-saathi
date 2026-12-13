// `npm run phone`: the caller speaks into their own phone, the dispatcher screen runs on this laptop.
// 1. builds the app, 2. opens a free Cloudflare Quick Tunnel (https link the phone can use, no account),
// 3. starts the server on :3000 with that link allowed. Open http://localhost:3000 on the laptop and press
// "Phone call": scan the QR with the phone. Needs cloudflared: winget install --id Cloudflare.cloudflared
import { spawn, spawnSync } from 'node:child_process';

const PORT = process.env.PORT || '3000';
const run = (cmd, args, opts = {}) => spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', ...opts });

console.log('[phone] building the app…');
const b = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { stdio: 'inherit' });
if (b.status !== 0) process.exit(b.status ?? 1);

console.log('[phone] opening a free https tunnel (Cloudflare Quick Tunnel)…');
const tunnel = run('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`]);
let server = null;
let url = null;
const timeout = setTimeout(() => {
  if (!url) {
    console.error('[phone] No tunnel link after 40 s. Is cloudflared installed? Windows: winget install --id Cloudflare.cloudflared');
    console.error('[phone] Fallback: use the Render link (already https) and press "Phone call" there.');
  }
}, 40000);

const onOut = (buf) => {
  const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (!m || url) return;
  url = m[0];
  clearTimeout(timeout);
  server = spawn(process.execPath, ['server.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, PORT, PUBLIC_PHONE_URL: url, ALLOWED_WS_ORIGINS: [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, url, process.env.ALLOWED_WS_ORIGINS].filter(Boolean).join(',') },
  });
  console.log('\n================================================================');
  console.log(` Laptop (dispatcher): http://localhost:${PORT}  → press "Phone call"`);
  console.log(` Phone (caller):      scan the QR, or open ${url}/caller`);
  console.log('================================================================\n');
};
tunnel.stdout.on('data', onOut);
tunnel.stderr.on('data', onOut);
tunnel.on('error', () => {
  console.error('[phone] cloudflared not found. Install it: winget install --id Cloudflare.cloudflared  (then run npm run phone again)');
  process.exit(1);
});
const stop = () => {
  tunnel.kill();
  server?.kill();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
