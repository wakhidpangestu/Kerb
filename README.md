# Kerb

Kerb is a non-custodial spending firewall for AI agents on BNB Smart Chain Testnet (chain 97).
The agent gets a key that can only call `KerbVault.spend`. Spending caps live on-chain as Zama FHE ciphertexts
(`euint64` / `ebool`), payments move in the ERC-7984 token `cUSDCMock`, and only the owner's Passkey can change
policy. The agent never sees the caps and never holds a key that can raise them.

**Status:** live on BSC Testnet. Redeployed 2026-12-18 (gateway added 2026-12-19); all 4 contracts verified on BscScan
(solc 0.8.27, viaIR, 800 runs, cancun). The before/after demo passed 16/16 checks, the gateway smoke run passed 8/8,
and the local suite runs on a cleartext FHEVM mock. Numbers come from
[`deployments/bsc-testnet-proof.json`](deployments/bsc-testnet-proof.json) and
[`docs/TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md).

**Live web demo (Kerb Console):** [https://kerb-console.vercel.app](https://kerb-console.vercel.app) (read-only proof viewer, interactive rule playground, and live chain 97 contract checks).

## Live on chain 97

| Contract | Address | What it does |
|---|---|---|
| KerbVault | [`0xcdb052b0ca06154ca71a26837df208ebecff8bcc`](https://testnet.bscscan.com/address/0xcdb052b0ca06154ca71a26837df208ebecff8bcc#code) | Encrypted per-tx cap, daily budget and spent counter (`euint64`), frozen / soft-paused latches (`ebool`). Over-limit spends move an encrypted 0 and latch the session. |
| RIP7212PasskeyVerifier | [`0xed38c8a7b8a01c59de70f095170133e9e8226767`](https://testnet.bscscan.com/address/0xed38c8a7b8a01c59de70f095170133e9e8226767#code) | WebAuthn Passkey check through the RIP-7212 P-256 precompile (`0x100`), pinned to rpId and origin. Signs `KerbVault.adminChallenge` (domain, chainId, vault, selector, admin nonce, params). |
| SaltedVendorGate | [`0xb7f14c36983e702a3460f3f52f1e15bbd30315af`](https://testnet.bscscan.com/address/0xb7f14c36983e702a3460f3f52f1e15bbd30315af#code) | O(1) allowlist of salted vendor commitments `keccak256(k, recipient, catId, salt)`. Replay is blocked in the vault by session nonce, deadline, cooldown and a used-`h402` map. |
| ConfidentialKerbGateway | [`0xe32685e3fe64fcafe73da58de81ffe873260d019`](https://testnet.bscscan.com/address/0xe32685e3fe64fcafe73da58de81ffe873260d019#code) | Pay-on-delivery escrow compartment gateway; holds escrowed `cUSDCMock` until agent/Passkey release or expiry/Passkey refund. |

Token: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (Zama registry). Deploy txs and gas:
[`deployments/bsc-testnet.json`](deployments/bsc-testnet.json) and [`deployments/bsc-testnet-gateway.json`](deployments/bsc-testnet-gateway.json). The superseded 2026-12-17 deployment record is
preserved in git history.

Off-chain pieces in this repo:
- `packages/mcp` (`kerb-mcp`): stdio MCP server with 2 tools, `kerb_spend_b402` and `kerb_status` (plus
  `kerb_open_escrow` when an escrow gateway is configured). Outputs are a
  status, a tx hash and the merchant body (marked untrusted). Never caps, budgets, flags, salts or errors.
- `packages/adapter`: agent SDK. URL guard (no private hosts, no redirects), price guard, vendor book, one payment
  attempt per call.
- `packages/api`: owner self-hosted watcher (trace, escalations, SSE) and an optional admin relay (`/api/admin/*`):
  it builds the Passkey challenge for an owner action and relays the signed action, paid by a gas-only relayer key.
  Holds the owner-viewer key; never runs next to the agent.
- `web/`: read-only proof viewer (Vite + React), live at [https://kerb-console.vercel.app](https://kerb-console.vercel.app). It shows the chain 97 run; it has no wallet and no admin actions.

```mermaid
flowchart LR
  A[AI agent] -->|MCP stdio| M["kerb-mcp<br/>kerb_spend_b402 / kerb_status"]
  M --> AD["adapter<br/>URL guard, price guard,<br/>vendor book (salts)"]
  AD -->|"spend(k, intent, encAmt, salt)"| V["KerbVault<br/>euint64 caps, ebool latches"]
  V -->|staticcall| G[SaltedVendorGate]
  V -->|confidentialTransfer| T[cUSDCMock ERC-7984]
  O[Owner Passkey] -->|adminChallenge| P[RIP7212PasskeyVerifier]
  P --> V
  V -. events .-> API["packages/api<br/>owner watcher"]
```

## Before / after on chain 97

**Before** (unprotected agent, limit in RAM): a prompt-injected tool output raised the limit and the agent paid an
attacker 3 USDC ([0x312d…1db8](https://testnet.bscscan.com/tx/0x312d4dd30e07abc54cca765172ece37f539c651711be54881f080774953e1db8)),
then 1.5 USDC again after a restart ([0x890c…bab7](https://testnet.bscscan.com/tx/0x890c498de6717357448fccca2f58937d99c2ff3ff2d808a06222c9d12904bab7)).

**After** (same agent behind Kerb):

| Step | Outcome | Tx |
|---|---|---|
| k1 valid spend, 1 USDC | SETTLED | [0x18d7…0488](https://testnet.bscscan.com/tx/0x18d756306fc787bdb4083dccd74cc9b6b160e69b1d256aa8e1ef7be5adfe0488) |
| k1 injected spend, 3 USDC > per-tx cap | APPROVAL_NEEDED, k1 frozen | [0x1a8c…a288](https://testnet.bscscan.com/tx/0x1a8ca23725d1dffb062689c576dcd425d9ee8ec025e2a04235257c8e3ae5a288) |
| Attacker as vendor, via adapter | refused before any tx | – |
| Raw drain with forged vendor salt | nothing moved, k1 frozen | [0xc1ad…91af](https://testnet.bscscan.com/tx/0xc1ad8356fb3057a33482e4c9a0adeb19ef43e77764f50c95dc1100ba24aa91af) |
| k2 spend while k1 frozen | SETTLED (compartments isolated) | [0xcbb6…343e](https://testnet.bscscan.com/tx/0xcbb6888df2fc9710549291741e1b24b1ff48d9adc19773e7f9dab602110e343e) |
| k2 hits daily soft cap | APPROVAL_NEEDED, soft-paused | [0xf63d…a9c2](https://testnet.bscscan.com/tx/0xf63db534da99bc2413f488390a739dacf8c0deb441c132d15c2f0821f758a9c2) |
| Passkey unfreeze of k1 | success | [0xbb0d…37d4](https://testnet.bscscan.com/tx/0xbb0dc429bfcb9f277652d3c9424cb618cfbaad9ba4263c856345bfe9eaf237d4) |
| kerb-mcp over stdio, `kerb_spend_b402` | SETTLED | [0xfb6e…2e33](https://testnet.bscscan.com/tx/0xfb6e4f6659450b90eb0cea4ac214d56735f4fbdb9930cb1b697116e0bc742e33) |

Measured: `spend` settled 1,169,766 gas vs over-limit 1,171,778 gas (2,012 gas, 0.17% apart, so the outcome is not
readable from gas). Warm end-to-end spend 13.5–17.0 s; first FHE encrypt ~178.6 s cold (key download, warmed in the
background by kerb-mcp). HCU per tx is not reported by the SDK or relayer. Details: [`docs/TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md).

## Quickstart

Tooling: **npm** (root `package-lock.json`, plus a separate lockfile in `web/`), Node **>=22.23.4** (runs the
TypeScript sources directly), Prettier (`prettier.config.js`). There is no lint script.

```bash
npm ci
cp .env.example .env                     # placeholders only; fill testnet-only values, never commit .env
npm run compile                          # Hardhat build
npm test                                 # full local suite (cleartext FHEVM mock, no network)
npx hardhat test nodejs test/10-adapter-unit.test.ts    # one file
npx hardhat test nodejs --grep "price guard"            # filter by test name
npm run build:ts                         # strict typecheck
```

Agent side (MCP client config, vendor book, env): [`packages/mcp/README.md`](packages/mcp/README.md). Start it with
`npm run mcp`.

Owner watcher (reads `.env`; trace is public, owner decrypt turns on when `OWNER_VIEWER_PRIVATE_KEY` is set):

```bash
npm run api                              # http://127.0.0.1:8787 (API_PORT); GET /health, /api/trace/recent
```

- Escalations: set the same `KERB_ADAPTER_API_TOKEN` here and in kerb-mcp (plus `KERB_API_URL` there). Every
  `APPROVAL_NEEDED` lands in `GET /api/escalations` (owner token) and survives restarts (`KERB_API_STORE_FILE`).
- Admin relay: with `KERB_ADMIN_RELAYER_PRIVATE_KEY` and `OWNER_API_TOKEN` set, `POST /api/admin/prepare` returns
  the challenge for an action (`unfreezeSession`, `setEmergencyPause`, `grantAuditorAccess`, `rotatePasskey`,
  `setVendorCommitments`, `configureSession`) and `POST /api/admin/submit` relays `{action, passkey}` after a
  simulation. The relayer cannot authorise anything: the Passkey assertion is checked on-chain.
- Admin CLI with the software demo Passkey: `npm run admin -- info`, `npm run admin -- prepare '<json>'`
  (read-only), `npm run admin -- submit '<json>'` (**sends a testnet tx**).

Proof viewer (live at [https://kerb-console.vercel.app](https://kerb-console.vercel.app)):

```bash
cd web && npm install && npm run dev     # http://localhost:5173
```

Chain 97 scripts: `npm run probe` is read-only. `npm run deploy:testnet` and `npm run demo:testnet` send real
testnet transactions and rewrite files in `deployments/`.

## Built after the chain 97 proof

Live smoke run on chain 97 (2026-12-19, 8/8 checks): [`deployments/bsc-testnet-smoke.json`](deployments/bsc-testnet-smoke.json).
`ConfidentialKerbGateway` is deployed at `0xe32685e3fe64fcafe73da58de81ffe873260d019` ([`deployments/bsc-testnet-gateway.json`](deployments/bsc-testnet-gateway.json)); verified on BscScan.

| Item | Where | Status |
|---|---|---|
| `ConfidentialKerbGateway` pay-on-delivery escrow | `contracts/ConfidentialKerbGateway.sol`, [`docs/CONTRACTS.md`](docs/CONTRACTS.md) | Deployed on chain 97; live smoke: delivered escrow released, undelivered escrow refunded by owner Passkey |
| `kerb_open_escrow` MCP tool | `packages/mcp`, `packages/adapter` | Registered only with `KERB_ESCROW_GATEWAY`; zero-leak tested (`test/11`); adapter path run live (smoke) |
| Escalations from kerb-mcp to the owner API | `packages/adapter/src/escalation.ts` | `test/13`; live smoke: NOT_DELIVERED reached the owner API over HTTP |
| Admin write path: Passkey challenge + relayed tx, admin gas sponsorship, CLI | `packages/api/src/admin.ts`, `scripts/admin.ts` | `test/14`; live smoke: configureSession + setVendorCommitments relayed; browser UI not built |
| Agent gas sponsorship via a BEP-414 paymaster (e.g. MegaFuel) | `packages/adapter/src/paymaster.ts` | Fake-paymaster tests (`test/15`); needs a sponsor policy to run live |
| `KERB_PROFILE` retail / enterprise (agent-side hardening) | `config/profiles/`, `packages/adapter/src/config.ts` | `test/15` |
| RPC endpoint failover (`BSC_TESTNET_RPC_URLS`) | `packages/adapter/src/config.ts` | `test/15` |

## Roadmap (not in the code yet)

| Item | Status |
|---|---|
| Write-capable admin dashboard UI (browser Passkey login, policy and vendor setup, MCP config generator) | Planned; the backend (`/api/admin/*`) exists, `web/` is read-only today |
| Batching | Planned |
| Multi-region routing | Planned; only RPC endpoint failover exists |
| RBAC / multisig admin, Enterprise SLAs | Planned; today one Passkey admin plus per-compartment auditor access |
| Mainnet | Blocked: Zama on BSC is testnet-only today |
| Hardware-authenticator demo, measured HCU | Planned; the live run used a software P-256 key; the SDK does not report HCU |

## Layout

| Path | What |
|---|---|
| `contracts/` | `KerbVault.sol`, `ConfidentialKerbGateway.sol`, `gates/SaltedVendorGate.sol`, `auth/RIP7212PasskeyVerifier.sol`, interfaces, test mocks |
| `packages/` | `mcp`, `adapter`, `api` |
| `config/` | `profiles/retail.json`, `profiles/enterprise.json` |
| `scripts/` | probe, deploy, gateway deploy, escrow smoke, before/after demo, admin CLI, preflight, BscScan verify, ABI export |
| `test/` | `01`–`07` contracts/gateway, `10`–`16` adapter/MCP/API/escalation/paymaster/E2E, shared `helpers.ts` |
| `deployments/` | live Chain 97 addresses, gateway record, proof and smoke JSONs, BscScan verification inputs |
| `docs/` | [`CONTRACTS.md`](docs/CONTRACTS.md), [`AUDIT_SELF_REVIEW.md`](docs/AUDIT_SELF_REVIEW.md), [`TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md), `phase2-test-output.txt` (recorded Phase 2 mock-test output) |
| `web/` | read-only proof viewer (standalone lockfile) |

## License and third-party notices

MIT License; see [`LICENSE`](LICENSE). The proof viewer includes MIT-licensed Phosphor icons (`web/src/icons.tsx`), CC0 Simple Icons marks, and third-party brand SVGs in `web/public/logos/` and `web/src/logos.tsx` that remain trademarks of their respective owners.
