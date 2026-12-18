---
paths:
  - "web/**"
---

# Web UI rules (`web/`)

`web/` is a **read-only proof viewer** (Vite 8 + React 19 + TypeScript + Tailwind 4 + Lucide), not Next.js and not
an admin dashboard. Data contract: `docs/FRONTEND_HANDOFF.md`. An interactive dashboard (wallet/passkey login,
policy setup, MCP config generator) is Planned / Roadmap; label it so in any copy.

## Data honesty
- Every address, tx hash and metric is loaded from `../deployments/bsc-testnet.json`,
  `../deployments/bsc-testnet-proof.json` or `../docs/TESTNET_BENCHMARKS.md` (see `src/data.ts`). Never type a number by hand.
- Show roadmap items (`kerb_open_escrow`, gasless, multi-region, Enterprise) only as roadmap, visually distinct from live proof.

## Safety
- The app holds no key, token or `.env` value. Only `KERB_PUBLIC_*` vars may reach the bundle (`envPrefix`).
- `server.fs.allow` in `vite.config.ts` must never include the repo root (where `.env` lives).
- Optional live events: `KERB_API_TARGET` proxies `/kerb-api` to the owner's API; call only `/health` and
  `/api/trace/recent`. Never call `/api/escalations` or embed `OWNER_API_TOKEN`.
- Render untrusted strings as React text; no `dangerouslySetInnerHTML`.
- Keep port 5173 with `strictPort`: it matches the deployed Passkey origin `http://localhost:5173`.

## Design direction
- Clean, minimal **silver / brushed-metal glassmorphism** on a dark canvas, subtle iOS-style liquid glass,
  fully responsive, no clutter. Reuse tokens and classes in `src/index.css` (`--color-canvas`, `--color-plat`,
  `--color-ember` = blocked, `--color-champ` = paused, `.chrome`, `.card`) before adding new ones.
- Fonts: Space Grotesk Variable (sans), JetBrains Mono Variable (hashes, numbers with `.num`). Icons: `lucide-react`.
- Accessible contrast on glass, visible focus states, `prefers-reduced-motion` respected for any animation.

## Commands (inside `web/`, own lockfile; npm only)
```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # tsc --noEmit + vite build → web/dist
```
