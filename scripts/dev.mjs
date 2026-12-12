// `npm run dev`: starts the API server (reads .env, so the real speech engine works)
// on port 3001 and the Vite dev server on port 3000, which forwards /api to it.
import { spawn } from 'node:child_process';

// `npm run dev:debug` also saves every live call's received audio + timeline to ./debug-audio (for diagnosing the live mic).
const debugAudio = process.argv.includes('--debug-audio') ? { DEBUG_AUDIO_DIR: 'debug-audio' } : {};
if (debugAudio.DEBUG_AUDIO_DIR) console.log('[dev] Live-call audio diagnostics ON: recordings go to ./debug-audio');
const api = spawn(process.execPath, ['server.mjs'], { stdio: 'inherit', env: { ...process.env, PORT: '3001', ...debugAudio } });
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' });

const stop = () => {
  api.kill();
  vite.kill();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
vite.on('exit', stop);
