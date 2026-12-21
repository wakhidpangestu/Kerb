# Kerb web (read-only proof viewer)

Live public deployment: [https://kerb-console.vercel.app](https://kerb-console.vercel.app)

Vite + React + TypeScript + Tailwind + inlined Phosphor SVG icons. It displays the live chain 97 proof run and gateway smoke run straight from `../deployments/bsc-testnet.json`, `../deployments/bsc-testnet-gateway.json`, `../deployments/bsc-testnet-proof.json`, `../deployments/bsc-testnet-smoke.json`, and `../docs/TESTNET_BENCHMARKS.md`. No metric is typed by hand, and the app holds no key, token or `.env` value.

```bash
cd web
npm ci
npm run dev     # http://localhost:5173 (matches the Passkey rpId/origin of the deployment)
npm run build   # tsc + vite build -> web/dist
```

Optional live events: run the owner's self-hosted `packages/api`, then start the dev server with `KERB_API_TARGET=http://127.0.0.1:<port>`. The dev server proxies `/kerb-api` to that address.
- Only `/health` and `/api/trace/recent` are called.
- `/api/escalations` needs the owner token, which this app never holds, so it is not called.
- If the API is not running, the app shows the static proof.

Safety:
- The dev server may read only `web/`, the four public JSON files in `deployments/`, `docs/TESTNET_BENCHMARKS.md` and `.env.example`, never the repo root.
- Only `KERB_PUBLIC_*` env vars could reach the bundle.
- Untrusted strings are rendered as React-escaped text.
- `ConfidentialKerbGateway` is deployed and verified on chain 97; `kerb_open_escrow` is registered only when the MCP server is configured with `KERB_ESCROW_GATEWAY` and `KERB_ESCROW_COMPARTMENT`.
