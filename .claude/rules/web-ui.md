---
paths:
  - "web/**"
---

# Web UI rules (`web/`)

`web/` is a **read-only developer portal** (Vite 8 + React 19 + TypeScript + Tailwind 4 + Lucide), not Next.js and not
an admin dashboard. Hash routes `#/overview`, `#/playground[/<preset>]`, `#/proofs[/<txHash>|/contract-<Name>]`, `#/docs/<section>`
(`src/ui.tsx` `useRoute`); pages in `src/pages/`, shared copy in `src/content.ts`, diagrams in `src/diagrams.tsx`,
the ⌘K / Ctrl+K quick-jump in `src/CommandPalette.tsx`, the Playground's local rule model in `src/sim.ts`.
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
- **Machined silver canvas** (multi-point light + ~1.8% SVG grain on `body`), **liquid glass** only for floating
  chrome and focal surfaces (`.glass`, `.glass-strong`), quiet in-flow plates (`.plate`), and **anodized obsidian**
  (`.obsidian`, `.btn-obsidian`) for terminals, ciphertext and the primary action. Tokens live in `src/index.css`.
- One cool titanium neutral family (`ink`, `body`, `dim`, `faint`, `line`). Exactly three semantic accents:
  `teal` = verified / allowed / settled, `ember` = blocked / drained / fail-closed, `cipher` = encrypted
  `euint64`/`ebool` tokens only (`<Cipher>`). The user approved teal for "allowed"; no other green.
- No pill soup: status is a 6px dot + label (`<StatusDot>`), one per row; labels are tracked mono `.micro`;
  Solidity types are bare inline mono. Radii: controls 10px, panels 16–18px.
- Fonts: Geist Variable (sans, display tracking about -0.035em) and Geist Mono Variable; `.tabular`/`.num` on every
  gas, timing, bps, percentage and address. Body copy 14.5–16px, captions at least 12px, prose ≤ 68ch.
- Vary section geometry (split, hairline metric rail, pipeline, spec ledger, drawer); never repeat the same
  eyebrow → heading → card grid rhythm twice. Motion: `--ease-machined`, short, and off under `prefers-reduced-motion`.
- Grids use `minmax(0,1fr)` columns so code scrolls instead of widening the page. Check 390, 768, 1280, 1440 px.
- Overlays (drawer) render through a portal: page content sits inside a transformed `.enter` wrapper.
- Icons: `lucide-react` only, with a label or `aria-hidden`.

## Commands (inside `web/`, own lockfile; npm only)
```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # tsc --noEmit + vite build → web/dist
```
