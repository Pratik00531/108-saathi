// `npm run dev`: starts the API server (reads .env, so the real speech engine works)
// on port 3001 and the Vite dev server on port 3000, which forwards /api to it.
import { spawn } from 'node:child_process';

const api = spawn(process.execPath, ['server.mjs'], { stdio: 'inherit', env: { ...process.env, PORT: '3001' } });
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' });

const stop = () => {
  api.kill();
  vite.kill();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
vite.on('exit', stop);
