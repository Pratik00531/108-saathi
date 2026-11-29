/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // In dev, /api goes to server.mjs (started by `npm run dev` on 3001).
  server: { port: 3000, proxy: { '/api': 'http://localhost:3001' } },
  test: { globals: true, environment: 'node' },
});
