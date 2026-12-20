# CLAUDE.md: Kerb

Kerb is an out-of-band, non-custodial **spending firewall for AI agents** on BNB Smart Chain Testnet (chain 97).
It is middleware plus on-chain governance, not a consumer wallet dApp: the agent gets a key that can only call
`KerbVault.spend`; caps live on-chain as Zama FHEVM ciphertexts; only the owner's Passkey can change policy.

Path-scoped rules load automatically from `.claude/rules/` (contracts, MCP/adapter/API, web). This file holds
what applies everywhere. Long-form docs live in `docs/`; link to them, don't copy them here.

## 1. Product model

- **Retail (implemented today):** copy-paste `kerb-mcp` config into a local/VPS MCP client (Claude Code,
  Claude Desktop). The agent pays HTTP 402 resources via `kerb_spend_b402` without ever seeing the caps or a
  policy-changing key. Setup: [`packages/mcp/README.md`](packages/mcp/README.md).
- **Enterprise (Planned / Roadmap):** governed multi-admin policies, RBAC/multisig, isolated audit, SLAs. Today
  the only related pieces are a single Passkey admin and per-compartment `grantAuditorAccess` in `KerbVault`.
- **Auth model (implemented):** owner/admin actions are authorised by a WebAuthn **Passkey** verified on-chain
  through the RIP-7212 P-256 precompile (`0x100`) by `RIP7212PasskeyVerifier`. The challenge is
  `KerbVault.adminChallenge` = `keccak256(ADMIN_DOMAIN, chainid, vault, selector, adminNonce, paramsHash)`.
  There is **no EIP-712** and **no Web3-wallet dashboard login** in the code yet (both Planned / Roadmap).
  The live demo used a software P-256 key (`.kerb/demo-passkey.json`, gitignored), not a hardware authenticator.

## 2. Architecture and repository map

npm single package at the root (one `package.json` + `package-lock.json`, **no pnpm, no workspaces**). `web/` has
its own `package.json`/lockfile and is excluded from the root `tsconfig.json`. ESM everywhere (`"type": "module"`);
TypeScript runs directly on Node ≥ 22.23 (type stripping), imports use explicit `.ts` extensions.

| Layer | Path | What it is |
|---|---|---|
| Client / dashboard | `web/` | Vite 8 + React 19 + Tailwind 4. **Read-only developer portal**: Overview, local rule Playground, Proofs explorer with inspector drawer, Docs, ⌘K quick-jump (reads `deployments/*.json`, `docs/TESTNET_BENCHMARKS.md`, `.env.example` names). No wallet, no admin actions. |
| Middleware / MCP | `packages/mcp` (`kerb-mcp`) | stdio MCP server, 2 tools: `kerb_spend_b402`, `kerb_status`, plus `kerb_open_escrow` only when `KERB_ESCROW_GATEWAY` is set. Strict Zod outputs. |
| | `packages/adapter` (`@kerb/bnb-adapter`) | Agent SDK: b402 pay flow (`agent.ts`, `b402.ts`), `config.ts`, `escalation.ts`, `paymaster.ts`, `urlGuard.ts`, `priceGuard.ts`, `nonceQueue.ts`, `vendorBook.ts` (salts), `store.ts`, Zama encrypt (`crypto.ts`), generated ABIs in `src/abi/`. |
| | `packages/api` (`@kerb/api`) | Owner self-hosted watcher: decrypts frozen/paused flags, escalations, SSE. Holds the owner-viewer key. Never runs in the agent process. Entry `src/main.ts` (`npm run api`); logic tested in `test/12-integration.test.ts`, `test/13-escalation.test.ts`, `test/14-admin-relay.test.ts`. |
| On-chain | `contracts/KerbVault.sol` | Vault: encrypted `euint64` per-tx cap, daily budget, spent counter; `ebool` frozen/softPaused latches; ERC-7984 `confidentialTransfer`. |
| | `contracts/gates/SaltedVendorGate.sol` | O(1) allowlist of `keccak256(abi.encode(k, recipient, catId, salt))` commitments per `policyRoot`. |
| | `contracts/auth/RIP7212PasskeyVerifier.sol` | OZ `WebAuthn.verify` + rpIdHash + `"origin":"…"` field check. |
| | `contracts/interfaces/`, `contracts/test/` | `IVendorGate`, `IPasskeyVerifier`; test-only `MockConfidentialUSDC`, `MaliciousGates`. |
| Ops | `scripts/` | `probe-testnet`, `deploy-bsc-testnet`, `deploy-gateway-testnet`, `demo-unprotected-vs-kerb`, `smoke-escrow-testnet`, `preflight-redeploy`, `verify-bsc-testnet`, `export-abi`, `admin`; shared `scripts/lib/live.ts`, `scripts/lib/webauthn.ts`. |
| Records | `deployments/` | `bsc-testnet.json` (live addresses), `bsc-testnet-gateway.json`, `bsc-testnet-proof.json` (demo proof), `bsc-testnet-smoke.json`, `bsc-testnet-probe.json`, superseded `bsc-testnet.2026-12-17.json`, `verify/` (BscScan standard-JSON inputs). |
| Tests | `test/` | Contract suites `01`..`07` (including `07-gateway.test.ts`); off-chain/MCP/API/E2E suites `10`..`16` (`10-adapter-unit`, `11-mcp-zero-leak`, `12-integration`, `13-escalation`, `14-admin-relay`, `15-config-paymaster`, `16-escrow-e2e`). |

### Live on chain 97 (verified on BscScan, deployed 2026-12-18; source: `deployments/bsc-testnet.json`)

| Contract | Address |
|---|---|
| KerbVault | `0xcdb052b0ca06154ca71a26837df208ebecff8bcc` |
| RIP7212PasskeyVerifier | `0xed38c8a7b8a01c59de70f095170133e9e8226767` |
| SaltedVendorGate | `0xb7f14c36983e702a3460f3f52f1e15bbd30315af` |
| cUSDCMock (ERC-7984, Zama registry) | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| ConfidentialKerbGateway (deployed and BscScan-verified 2026-12-19; `deployments/bsc-testnet-gateway.json`) | `0xe32685e3fe64fcafe73da58de81ffe873260d019` |

Compiler: solc 0.8.27, viaIR, optimizer 800 runs, evm `cancun` (must match for verification).

### Currently implemented vs Planned / Roadmap

- **Implemented:** FHE-encrypted caps in `KerbVault` via `@fhevm/solidity` 0.14.9 (`ZamaBscConfig`); client
  encryption via `@zama-fhe/sdk` 3.9.2 through the Zama relayer; Passkey admin; salted vendor gate; replay guards;
  `kerb-mcp` (2 tools); adapter guards; owner API; read-only proof viewer; CI (`.github/workflows/ci.yml`).
- **Built after the proof, live smoke on chain 97 (`deployments/bsc-testnet-smoke.json`, 8/8):**
  `ConfidentialKerbGateway` escrow (deployed) + the adapter path behind `kerb_open_escrow`; escalation sink
  kerb-mcp → owner API; owner admin relay (`/api/admin/*`, `scripts/admin.ts`). The kerb-mcp stdio process itself
  was not part of that run.
- **Built, mock/fake tests only (not run on chain 97; say so):** BEP-414 paymaster for agent spend gas (needs a
  sponsor policy); `KERB_PROFILE` (`config/profiles/`); RPC endpoint failover (`BSC_TESTNET_RPC_URLS`).
- **Planned / Roadmap (no code in repo, do not describe as shipped):** EIP-712 policy signatures; Web3-wallet login
  and an interactive admin dashboard UI (policy/limit setup, MCP config generator); batching; multi-region routing,
  mTLS/HSM, RBAC/multisig, `regions.schema.json`; a root `.mcp.json`; a hosted `api.kerb.trade` endpoint; pnpm
  monorepo; mainnet; measured HCU per tx.

Docs: [`docs/CONTRACTS.md`](docs/CONTRACTS.md) (contract design), [`docs/AUDIT_SELF_REVIEW.md`](docs/AUDIT_SELF_REVIEW.md)
(limits, open findings, solc warnings), [`docs/TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md) (measured numbers),
[`docs/FRONTEND_HANDOFF.md`](docs/FRONTEND_HANDOFF.md) (data contract for any UI), [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md).

## 3. Exact commands (root unless noted; npm only)

```bash
npm ci                                   # install (CI uses this; Node 22.23.x)
npm run compile                          # hardhat build (contracts → artifacts/)
npm run build:ts                         # strict typecheck of root TS (excludes web/)
npm test                                 # hardhat test: all suites, cleartext FHEVM mock, no network
npx hardhat test nodejs test/10-adapter-unit.test.ts       # one file (fast, ~2 s after compile)
npx hardhat test nodejs --grep "price guard"                # filter by test name
npx hardhat test nodejs --no-compile test/04-passkey.test.ts  # skip recompile when contracts unchanged
node scripts/export-abi.ts && git diff --exit-code packages/adapter/src/abi   # ABI drift check (CI step)
npm run mcp                              # start kerb-mcp on stdio (needs agent env, see packages/mcp/README.md)
npm run api                              # owner watcher on 127.0.0.1:API_PORT (default 8787); loads .env, read-only
cd web && npm install && npm run dev     # proof viewer at http://localhost:5173 (strictPort)
cd web && npm run build                  # web typecheck (tsc --noEmit) + vite build
```

Network scripts (read `.env` themselves; never print it). Ask before running anything that sends transactions:
- `npm run probe` → read-only chain 97 checks (safe).
- `npm run preflight:testnet` → pre-redeploy checks.
- `npm run deploy:testnet` → **deploys new contracts** (changes live addresses; only on explicit instruction).
- `npm run demo:testnet` → **spends testnet funds**, rewrites `deployments/bsc-testnet-proof.json` and benchmarks.
- `npm run verify:testnet` (add `-- --only ConfidentialKerbGateway` for the gateway) → BscScan verification (uses `BSCSCAN_API_KEY`/`ETHERSCAN_API_KEY`).

There is **no lint script and no ESLint**. Formatting is Prettier (`prettier.config.js`: single quotes, width 120):
`npx prettier --check <files>`. Test files are numbered: `0x-*` contracts, `10` adapter, `11` MCP zero-leak, `12` integration.

## 4. Non-negotiable security invariants

1. **Zero secret exposure.** Never print, log, return or persist: private keys (`AGENT_PRIVATE_KEY`,
   `DEPLOYER_PRIVATE_KEY`, `OWNER_VIEWER_PRIVATE_KEY`, `MERCHANT_PRIVATE_KEY`), `OWNER_API_TOKEN`,
   `ZAMA_RELAYER_API_KEY`, vendor salts, decrypted caps/budgets/spent/flags. Not in MCP output, errors, stdout,
   stderr, test snapshots, commits or chat. Never read or `cat` `.env`; refer to variables by name only.
2. **Fail closed.** Any gate/proof/passkey failure, cap breach, RPC/relayer error, malformed input or unknown
   vendor must result in no payment: on-chain `return bytes32(0)`/revert/latch, off-chain `DEFERRED` or
   `APPROVAL_NEEDED`. Never add a fallback that pays, retries a payment with a new `h402`, or skips a guard.
3. **Domain separation and replay safety.** Keep `ADMIN_DOMAIN`, `block.chainid`, `address(this)`, selector and
   `adminNonce` in the admin challenge; keep `k` in vendor commitments; keep per-session `nonce`, `deadline`,
   cooldown and `usedChallengeHashes[keccak256(k, h402)]` in `spend`.
4. **Key isolation.** `kerb-mcp` reads only `AGENT_PRIVATE_KEY`, deletes foreign secrets at startup and builds no
   decryptor; the agent address has no ACL on policy handles. `packages/api` (owner key) never runs in the agent process.
5. **Deployment safety.** Do not edit `deployments/**` or `packages/adapter/src/abi/**` by hand, and do not change
   contract ABIs/storage of the deployed contracts or redeploy without explicit instruction. A contract change means
   a redeploy plus re-verification; say so. Keep `.env.example` placeholder-only and in sync with env names used in code.
6. **Cost principle.** FHE ops run on Zama's coprocessor; the agent only encrypts one `euint64` per spend. Don't add
   FHE ops, ACL grants or extra txs for logging; emit events or log off-chain instead. Keep the over-limit and
   settled `spend` paths gas-symmetric (`test/05-gas-symmetry.test.ts`).

## 5. UI and code conventions

- TS strict everywhere, `verbatimModuleSyntax` (use `import type`), explicit `.ts` import suffixes in root code.
- Validate external input with **Zod 4** at boundaries (MCP inputs/outputs are `.strict()` objects).
- Hardhat 3 + `@nomicfoundation/hardhat-toolbox-viem`: tests use `node:test` + `node:assert/strict` and **viem**
  (not ethers). Shared fixtures in `test-utils/helpers.ts`.
- Web is **Vite + React, not Next.js**. Design direction: machined silver canvas, liquid glass for floating chrome,
  obsidian for terminals/ciphertext/primary actions; three accents only (teal allowed, ember blocked, cipher for
  `euint64`/`ebool`); Geist + Geist Mono with tabular numerals. Details in `.claude/rules/web-ui.md`. Every number
  must come from `deployments/` or `docs/`, never typed by hand; simulations are labelled as such.
- Minimal, scoped edits. Match existing style; no new deps or tooling (lint, pnpm, frameworks) unless asked.

## 6. Working protocol

- Read the relevant source and tests before editing; never assume a contract interface, SDK API or version.
  For Zama code load the project skills in `.claude/skills/` (`zama-protocol`, then `zama-solidity`/`zama-typescript`).
- Before saying "done", run the narrowest relevant checks (single test file, `npm run build:ts`, `cd web && npm run build`)
  and report real output. Never claim an unrun check passed.
- Stay on the current branch; don't push, deploy, run `demo:testnet` or send any tx unless asked.
- Run `git status --short` before staging; never stage `.env*` (except `.env.example`), `.kerb/`, `artifacts/`, `cache/`.
- When you change contracts, env keys, MCP tools or architecture, say whether `README.md`, `docs/`,
  `packages/mcp/README.md`, `.env.example` or the ABI export also need updating.

## 7. Common pitfalls (do NOT)

- Use pnpm/yarn, add a workspace file, or run `npm install` in the root to "fix" `web/` (it has its own lockfile).
- Describe Zama FHE as roadmap: encrypted caps are **live** on chain 97. What is roadmap is listed in §2.
- Invent EIP-712 typed data or wallet login; admin auth is the Passkey challenge in `KerbVault.adminChallenge`.
- Add fields to MCP outputs (caps, budgets, flags, errors, reasons) or a third MCP tool without updating
  `test/11-mcp-zero-leak.test.ts` and the README tool table.
- Change the Passkey rpId/origin or the web dev port: the deployed verifier pins `localhost` / `http://localhost:5173`.
- Edit Solidity without `npm run compile`, the ABI export and the full `npm test`; or change compiler settings in
  `hardhat.config.ts` (breaks BscScan reproducibility).
- Leave `KERB_ALLOW_PRIVATE_HOSTS=1` on outside local demos, or loosen `urlGuard`/redirect refusal.
- Let the web dev server read the repo root (`server.fs.allow` in `web/vite.config.ts` must exclude `.env`), or
  expose non-`KERB_PUBLIC_*` env vars to the bundle.
