import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Optional: the owner's self-hosted packages/api (e.g. KERB_API_TARGET=http://127.0.0.1:8787 npm run dev).
// Proxied server-side so the browser stays same-origin. Only public endpoints are called; no token is ever bundled.
const apiTarget = process.env.KERB_API_TARGET;

// Port 5173 matches the deployment's Passkey relying party (rpId=localhost, origin=http://localhost:5173).
// The dev server may read only this app, the public data files and the placeholder-only .env.example; never the repo root (.env lives there).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  envPrefix: 'KERB_PUBLIC_',
  // Boolean only: tells the app whether the /kerb-api proxy exists, so it doesn't poll a 404 when the API is off.
  define: { __KERB_API_PROXY__: JSON.stringify(Boolean(apiTarget)) },
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    proxy: apiTarget
      ? {
          '/kerb-api/health': {
            target: apiTarget,
            changeOrigin: true,
            rewrite: (p) => p.replace(/^\/kerb-api/, ''),
          },
          '/kerb-api/api/trace/recent': {
            target: apiTarget,
            changeOrigin: true,
            rewrite: (p) => p.replace(/^\/kerb-api/, ''),
          },
        }
      : undefined,
    fs: {
      strict: true,
      allow: [
        here('.'),
        here('../deployments/bsc-testnet.json'),
        here('../deployments/bsc-testnet-gateway.json'),
        here('../deployments/bsc-testnet-proof.json'),
        here('../deployments/bsc-testnet-smoke.json'),
        here('../docs/TESTNET_BENCHMARKS.md'),
        here('../.env.example'),
      ],
    },
  },
  preview: { host: 'localhost', port: 5173, strictPort: true },
});
