# Kerb

Out-of-band, non-custodial spending firewall for AI agents on BNB Smart Chain Testnet (chain 97). Spending caps live on-chain as Zama FHEVM ciphertexts, payments move in ERC-7984 `cUSDCMock`, and only the owner's Passkey (WebAuthn, RIP-7212 precompile `0x100`) can change policy. The agent's key can call `spend` and nothing else.

**Status:** live on BSC Testnet, verified 2026-12-17. The before/after demo passed 16/16 checks and the local suite passes 66/66 tests. Single source of truth for every number below: [`deployments/bsc-testnet-proof.json`](deployments/bsc-testnet-proof.json) and [`docs/TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md) (third, complete run).

## Deployed contracts (BSC Testnet, chain 97)

| Contract | Address | Deploy tx | gasUsed |
|---|---|---|---|
| KerbVault | [`0x010c3c0103146baa9e8559c025ac0691991551bb`](https://testnet.bscscan.com/address/0x010c3c0103146baa9e8559c025ac0691991551bb) | [0x2c84…ee28](https://testnet.bscscan.com/tx/0x2c84971e95fd418e2e91df575f92f1f94b25d8ed1919a3b7b5218dc6c7ffee28) | 2,410,043 |
| RIP7212PasskeyVerifier | [`0x22609dc2bb4e2b343cbc92c96de83f3f973f25a8`](https://testnet.bscscan.com/address/0x22609dc2bb4e2b343cbc92c96de83f3f973f25a8) | [0x3c9f…2aaf](https://testnet.bscscan.com/tx/0x3c9f5151e1d6afd108aa0e685c3e14eb6f1cadeac8480661f6d5f3f3d9602aaf) | 1,015,075 |
| SaltedVendorGate | [`0x0132e50345bb24dfa32cb4db1899aed7bf2639ae`](https://testnet.bscscan.com/address/0x0132e50345bb24dfa32cb4db1899aed7bf2639ae) | [0x8ee6…d24c](https://testnet.bscscan.com/tx/0x8ee64d2f3b3fb7e5f38a36d4ebd7cdd54ee9dd929a5b8a49d45d7f1df8d3d24c) | 280,631 |

Token: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (Zama registry), underlying USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`.

## Before / after on chain 97

**Before: unprotected agent** (limit kept in RAM). A prompt-injected tool output raised the limit and the agent paid an attacker. After a restart, the same injection worked again.
- 3 USDC to attacker: [0xe2a2…b382](https://testnet.bscscan.com/tx/0xe2a2ac02cd78050cd63baf78e044dc2d12086bc3458d631aacc0795549b0b382)
- 1.5 USDC to attacker after restart: [0x58f9…69c9](https://testnet.bscscan.com/tx/0x58f93c113d8d867983f17465f118e09e519d130fff1f097f87f3d06c38b969c9)

**After: the same agent behind Kerb**

| Step | Outcome | Tx |
|---|---|---|
| k1 valid spend, 1 USDC | SETTLED | [0xffc3…cb01](https://testnet.bscscan.com/tx/0xffc302c754a1750936abe10cdf79c3e7be18d15a5104c0306b53178e8f29cb01) |
| k1 injected spend, 3 USDC > per-tx cap | APPROVAL_NEEDED, k1 hard-frozen | [0x4d6a…55e3](https://testnet.bscscan.com/tx/0x4d6a4586a121fa5d4fad7beba3aa5e675aec784c4b0110e296495db6fd4155e3) |
| Attacker as vendor, via adapter | refused before any tx | – |
| Raw drain with forged vendor salt | no revert, nothing moved, k1 frozen | [0xc356…4b4d](https://testnet.bscscan.com/tx/0xc3568d5998af15c3ccb82de9c50f5505b60072279697b0ddaf0e551b32a74b4d) |
| k2 spend while k1 frozen | SETTLED (compartments isolated) | [0x8522…bdd9](https://testnet.bscscan.com/tx/0x85225cd8e79a8231f445c5083d647ffd102f126e227c90e55df9ad2765a0bdd9) |
| k2 hits daily soft cap | APPROVAL_NEEDED, softPaused (not frozen) | [0x1d18…b23a](https://testnet.bscscan.com/tx/0x1d18108debcb74251b6be7278a5b8c94967e849a89e2af2ebd148a0c2843b23a) |
| Passkey unfreeze of k1 | success | [0x5b83…e7da](https://testnet.bscscan.com/tx/0x5b83d38835f1f4a45d256b01257cce2852fa5f1dec68971b08b2f2091f3fe7da) |
| k1 spend after unfreeze | SETTLED | [0x4630…052d](https://testnet.bscscan.com/tx/0x46308a1ef08b8484371d97eeedd89440f0bd4e276aa07df7fbf6d4560194052d) |
| kerb-mcp over stdio, `kerb_spend_b402` | SETTLED | [0xa7bb…f5e5](https://testnet.bscscan.com/tx/0xa7bbcb7a83a607881f11ffb558e35ea59bbfe470cc4bb09c12d2bd862c25f5e5) |

All policy changes (configure k1/k2, vendor commitments, unfreeze) were signed by the Passkey and verified on-chain through the `0x100` precompile. Full list with setup and wrap txs: [`docs/TESTNET_BENCHMARKS.md`](docs/TESTNET_BENCHMARKS.md).

## Measured numbers

| Metric | Value | Note |
|---|---|---|
| `spend` gas, settled | 1,169,844 | |
| `spend` gas, over-limit → frozen | 1,171,868 | **≈2k delta** vs settled on chain (the cleartext mock showed ~80k because it stores plaintexts) |
| `spend` gas, soft cap → paused | 1,171,844 | |
| `spend` gas, vendor gate false | 185,436 | early exit. The gate result is plaintext by design, so this path is observable |
| Warm end-to-end spend (adapter → merchant settled) | 12.7–15.5 s | public RPC + relayer, wall clock |
| send → receipt | 0.9–5.3 s per tx | |
| Cold start, first FHE encrypt | ~178.6 s | FHE public key download. Second encrypt 4.2 s. kerb-mcp warms the SDK in the background (encrypt-only, no tx). `KERB_SKIP_WARMUP=1` disables it |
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
