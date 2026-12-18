# Kerb

Out-of-band, non-custodial spending firewall for AI agents on BNB Smart Chain Testnet (chain 97). Spending caps live on-chain as Zama FHEVM ciphertexts, payments move in ERC-7984 `cUSDCMock`, and only the owner's Passkey (WebAuthn, RIP-7212 precompile `0x100`) can change policy. The agent's key can call `spend` and nothing else.

**Status:** live on BSC Testnet, redeployed 2026-12-18 with the cleaned contracts. The before/after demo passed 16/16 checks on the new deployment and the local suite passes 66/66 tests. All 3 contracts are **verified on BscScan** (exact match: solc 0.8.27, viaIR, optimizer 800 runs, cancun; submission files in [`deployments/verify/`](deployments/verify/)). Single source of truth for every number below: [`deployments/bsc-testnet-proof.json`](deployments/bsc-testnet-proof.json) and [`docs/TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md).

## Deployed contracts (BSC Testnet, chain 97)

| Contract | Address | Deploy tx | gasUsed | BscScan source |
|---|---|---|---|---|
| KerbVault | [`0xcdb052b0ca06154ca71a26837df208ebecff8bcc`](https://testnet.bscscan.com/address/0xcdb052b0ca06154ca71a26837df208ebecff8bcc#code) | [0xd38c…7942](https://testnet.bscscan.com/tx/0xd38c0a5d437e05e7a982358040ef5de39aea400ef880a57912538c7649977942) | 2,414,586 | [Verified on BscScan](https://testnet.bscscan.com/address/0xcdb052b0ca06154ca71a26837df208ebecff8bcc#code) |
| RIP7212PasskeyVerifier | [`0xed38c8a7b8a01c59de70f095170133e9e8226767`](https://testnet.bscscan.com/address/0xed38c8a7b8a01c59de70f095170133e9e8226767#code) | [0xd1fc…2e8d](https://testnet.bscscan.com/tx/0xd1fcfd822eb96f977eb19d38ebce1dedad12e4aaf89e8efabfb521657b7e2e8d) | 1,015,719 | [Verified on BscScan](https://testnet.bscscan.com/address/0xed38c8a7b8a01c59de70f095170133e9e8226767#code) |
| SaltedVendorGate | [`0xb7f14c36983e702a3460f3f52f1e15bbd30315af`](https://testnet.bscscan.com/address/0xb7f14c36983e702a3460f3f52f1e15bbd30315af#code) | [0x007f…040b](https://testnet.bscscan.com/tx/0x007fbe9bca106b7522efd7554d5efbdb90e05f1410f9e0ff768da7d9f6f2040b) | 262,818 | [Verified on BscScan](https://testnet.bscscan.com/address/0xb7f14c36983e702a3460f3f52f1e15bbd30315af#code) |

The 2026-12-17 deployment (KerbVault `0x010c3c0103146baa9e8559c025ac0691991551bb`) is superseded and was never verified; its record is in `deployments/bsc-testnet.2026-12-17.json`.

Token: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (Zama registry), underlying USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`.

## Before / after on chain 97

**Before: unprotected agent** (limit kept in RAM). A prompt-injected tool output raised the limit and the agent paid an attacker. After a restart, the same injection worked again.
- 3 USDC to attacker: [0x312d…1db8](https://testnet.bscscan.com/tx/0x312d4dd30e07abc54cca765172ece37f539c651711be54881f080774953e1db8)
- 1.5 USDC to attacker after restart: [0x890c…bab7](https://testnet.bscscan.com/tx/0x890c498de6717357448fccca2f58937d99c2ff3ff2d808a06222c9d12904bab7)

**After: the same agent behind Kerb**

| Step | Outcome | Tx |
|---|---|---|
| k1 valid spend, 1 USDC | SETTLED | [0x18d7…0488](https://testnet.bscscan.com/tx/0x18d756306fc787bdb4083dccd74cc9b6b160e69b1d256aa8e1ef7be5adfe0488) |
| k1 injected spend, 3 USDC > per-tx cap | APPROVAL_NEEDED, k1 hard-frozen | [0x1a8c…a288](https://testnet.bscscan.com/tx/0x1a8ca23725d1dffb062689c576dcd425d9ee8ec025e2a04235257c8e3ae5a288) |
| Attacker as vendor, via adapter | refused before any tx | – |
| Raw drain with forged vendor salt | no revert, nothing moved, k1 frozen | [0xc1ad…91af](https://testnet.bscscan.com/tx/0xc1ad8356fb3057a33482e4c9a0adeb19ef43e77764f50c95dc1100ba24aa91af) |
| k2 spend while k1 frozen | SETTLED (compartments isolated) | [0xcbb6…343e](https://testnet.bscscan.com/tx/0xcbb6888df2fc9710549291741e1b24b1ff48d9adc19773e7f9dab602110e343e) |
| k2 hits daily soft cap | APPROVAL_NEEDED, softPaused (not frozen) | [0xf63d…a9c2](https://testnet.bscscan.com/tx/0xf63db534da99bc2413f488390a739dacf8c0deb441c132d15c2f0821f758a9c2) |
| Passkey unfreeze of k1 | success | [0xbb0d…37d4](https://testnet.bscscan.com/tx/0xbb0dc429bfcb9f277652d3c9424cb618cfbaad9ba4263c856345bfe9eaf237d4) |
| k1 spend after unfreeze | SETTLED | [0xea47…da3d](https://testnet.bscscan.com/tx/0xea47953324fd806976dfe659a2e74857ce4474ef117445d9f836b8511d6eda3d) |
| kerb-mcp over stdio, `kerb_spend_b402` | SETTLED | [0xfb6e…2e33](https://testnet.bscscan.com/tx/0xfb6e4f6659450b90eb0cea4ac214d56735f4fbdb9930cb1b697116e0bc742e33) |

All policy changes (configure k1/k2, vendor commitments, unfreeze) were signed by the Passkey and verified on-chain through the `0x100` precompile. Full list with setup and wrap txs: [`docs/TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md).

## Measured numbers

| Metric | Value | Note |
|---|---|---|
| `spend` gas, settled | 1,169,766 | |
| `spend` gas, over-limit → frozen | 1,171,778 | **2,012 gas delta (0.17%)** vs settled on chain (the cleartext mock showed ~80k because it stores plaintexts) |
| `spend` gas, soft cap → paused | 1,171,790 | |
| `spend` gas, vendor gate false | 185,310 | early exit. The gate result is plaintext by design, so this path is observable |
| Warm end-to-end spend (adapter → merchant settled) | 13.5–17.0 s | public RPC + relayer, wall clock |
| send → receipt | 0.9–5.5 s per tx | |
| Cold start, first FHE encrypt | ~178.6 s | measured 2026-12-17 on the same machine. FHE public key download. Second encrypt 4.2 s. kerb-mcp warms the SDK in the background (encrypt-only, no tx). `KERB_SKIP_WARMUP=1` disables it |
| HCU per tx | **not reported** | Neither `@zama-fhe/sdk` nor the relayer returns HCU for a sent tx. The benchmarks show the FHE executor log count (27 per spend) as an op count, not HCU. The analytic estimate (~1.54M HCU, depth ~1.07M, vs a 20M/5M cap) is in `docs/IMPLEMENTATION_PLAN.md` and is unmeasured |

## kerb-mcp (agent side)

- **2 live tools:** `kerb_spend_b402` and `kerb_status`. `kerb_open_escrow` is **ROADMAP** (not built).
- **Zero-leak outputs:** a status (`SETTLED` / `APPROVAL_NEEDED` / `DEFERRED`), plus `txHash` and `resource`. `resource` is the merchant body, ≤ 8 KB of UTF-8, marked **UNTRUSTED external data**. It never carries caps, budgets, flags, salts or internal errors. `kerb_status` returns only `{active, cooldownSec, nextNonce}`.
- **Key isolation:** kerb-mcp reads only `AGENT_PRIVATE_KEY`. It strips owner, deployer and merchant keys from its environment and builds no decryptor. The agent address has no ACL on any policy ciphertext. This was verified over real stdio on chain 97.
- **Payment safety:** one attempt per call. There is no retry with a new `h402` after a tx is sent. Before paying, the adapter enforces http/https only, refuses private and loopback IPs, and refuses redirects.
- The owner watcher/API (`packages/api`) needs the owner-viewer key. It is a **self-hosted owner service**, never run in the agent's process.

Setup: [`packages/mcp/README.md`](packages/mcp/README.md).

## Run it

```bash
npm install
npm run compile
npm test                                  # 66 local tests (cleartext FHE mock)
node scripts/probe-testnet.ts             # read-only chain 97 checks
node scripts/deploy-bsc-testnet.ts        # needs funded keys in .env (never commit it)
node scripts/demo-unprotected-vs-kerb.ts  # writes proof JSON + benchmarks
```

`.env.example` lists the variable names. The scripts load `.env` themselves and never print it.

## Layout

| Path | What |
|---|---|
| `contracts/KerbVault.sol` | vault, encrypted caps, two-latch freeze/pause, Passkey admin |
| `contracts/gates/SaltedVendorGate.sol` | O(1) salted vendor allowlist |
| `contracts/auth/RIP7212PasskeyVerifier.sol` | OpenZeppelin WebAuthn + rpIdHash + origin check |
| `packages/adapter` | agent SDK: b402 pay flow, guards, nonce queue |
| `packages/mcp` | kerb-mcp stdio server |
| `packages/api` | owner watcher, escalations, SSE (self-hosted) |
| `scripts/` | probe, deploy, before/after demo |
| `web/` | read-only proof viewer (`cd web && npm install && npm run dev`) |
| `docs/PHASE3_CHECKPOINT.md` | live-run checkpoint |
| `docs/CONTRACTS.md` | contract layout, guards and BscScan verification |

## Not built (ROADMAP)

`kerb_open_escrow`, a UI for live spending or admin actions (`web/` is a read-only proof viewer), mainnet (Zama on BSC is testnet-only today), a hardware-authenticator demo (the live run used a software P-256 key that produces real WebAuthn assertions), and measured HCU.
