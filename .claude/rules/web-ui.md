---
paths:
  - "web/**"
---

# Web UI rules (`web/`)

`web/` is a **read-only developer portal** (Vite 8 + React 19 + TypeScript + Tailwind 4 + Lucide), not Next.js and not
an admin dashboard. Hash routes `#/overview`, `#/playground`, `#/proofs`, `#/docs/<section>` (`src/ui.tsx` `useRoute`);
pages in `src/pages/`, shared copy in `src/content.ts`, the Playground's local rule model in `src/sim.ts`.
Data contract: `docs/FRONTEND_HANDOFF.md`. An interactive dashboard (wallet/passkey login, policy setup, MCP config
generator) is Planned / Roadmap; label it so in any copy.

## Data honesty
- Every address, tx hash and metric is loaded from `../deployments/bsc-testnet.json`,
  `../deployments/bsc-testnet-proof.json` or `../docs/TESTNET_BENCHMARKS.md` (see `src/data.ts`). Never type a number by hand.
- `src/sim.ts` mirrors the rule order of `packages/adapter/src/agent.ts`, `priceGuard.ts` and `KerbVault.spend`. If those
  change, update it. Its output is always labelled "Simulated locally from repo rules".
- Env var names in Docs come from `../.env.example` (names and comments only; values are never rendered).
- Show roadmap items (`kerb_open_escrow`, gasless, multi-region, Enterprise) only as roadmap, visually distinct from live proof.

## Safety
- The app holds no key, token or `.env` value. Only `KERB_PUBLIC_*` vars may reach the bundle (`envPrefix`).
- `server.fs.allow` in `vite.config.ts` must never include the repo root (where `.env` lives); it lists single files
  (`../.env.example`, benchmark docs) and `../deployments` only.
- Optional live events: `KERB_API_TARGET` proxies `/kerb-api` to the owner's API; call only `/health` and
  `/api/trace/recent`. Never call `/api/escalations` or embed `OWNER_API_TOKEN`.
- Render untrusted strings as React text; no `dangerouslySetInnerHTML`.
- Keep port 5173 with `strictPort`: it matches the deployed Passkey origin `http://localhost:5173`.

## Design direction
- Clean, minimal **light silver canvas with frosted liquid glass** (iOS-style), ink text, fully responsive, no clutter.
  Reuse tokens and classes in `src/index.css` before adding new ones: `--color-ink`/`body`/`dim` text,
  `--color-steel` = allowed/pass, `--color-ember` = blocked, `--color-champ` = paused, `.glass`, `.glass-bar`,
  `.btn-ink`, `.btn-glass`, `.chrome`. **No green** anywhere (user preference). Code blocks are dark (`--color-code`).
- Grids need `minmax(0,1fr)` columns so code blocks scroll instead of widening the page on mobile.
- Fonts: Space Grotesk Variable (sans), JetBrains Mono Variable (hashes, numbers with `.num`). Icons: `lucide-react`.
- Accessible contrast on glass, visible focus states, `prefers-reduced-motion` respected for any animation.

## Commands (inside `web/`, own lockfile; npm only)
```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # tsc --noEmit + vite build → web/dist
```
