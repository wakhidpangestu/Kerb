import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Optional: the owner's self-hosted packages/api (e.g. KERB_API_TARGET=http://127.0.0.1:8787 npm run dev).
// Proxied server-side so the browser stays same-origin. Only public endpoints are called; no token is ever bundled.
const apiTarget = process.env.KERB_API_TARGET;

// Port 5173 matches the deployment's Passkey relying party (rpId=localhost, origin=http://localhost:5173).
// The dev server may read only this app plus the two public data folders; never the repo root (.env lives there).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  envPrefix: 'KERB_PUBLIC_',
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    proxy: apiTarget ? { '/kerb-api': { target: apiTarget, changeOrigin: true, rewrite: (p) => p.replace(/^\/kerb-api/, '') } } : undefined,
    fs: { strict: true, allow: [here('.'), here('../deployments'), here('../docs/TESTNET_BENCHMARKS.md'), here('../docs/phase2-test-output.txt')] },
  },
  preview: { host: 'localhost', port: 5173, strictPort: true },
});
