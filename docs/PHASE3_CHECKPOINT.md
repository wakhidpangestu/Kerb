# Phase 3 checkpoint: live BSC Testnet (chain 97)

## Current deployment: 2026-12-18 redeploy (cleaned contracts)

Contracts with all comments stripped and sections reordered, plus a zero-address guard in `SaltedVendorGate` and `setVendorCommitments`. ABI unchanged except the new `SaltedVendorGate.ZeroAddress` error. Source of truth: `deployments/bsc-testnet.json`, `deployments/bsc-testnet-proof.json`, `docs/TESTNET_BENCHMARKS.md`. No secret was printed or written.

| Command | Result |
|---|---|
| npm run compile / build:ts / export-abi | pass |
| npm test | 66/66 passing |
| node scripts/preflight-redeploy.ts | all 4 wallets OK (deploy estimate 3,725,936 gas at 0.1 gwei) |
| node scripts/deploy-bsc-testnet.ts | pass, 3 contracts |
| node scripts/verify-bsc-testnet.ts | creation input + runtime bytecode match for all 3; **verified** on BscScan via Etherscan API v2 (all 3). Submission files in `deployments/verify/` |
| node scripts/demo-unprotected-vs-kerb.ts | 16/16 checks pass |

| Contract | Address | Gas | Tx | BscScan source |
|---|---|---|---|---|
| RIP7212PasskeyVerifier | 0xed38c8a7b8a01c59de70f095170133e9e8226767 | 1,015,719 | [0xd1fc…2e8d](https://testnet.bscscan.com/tx/0xd1fcfd822eb96f977eb19d38ebce1dedad12e4aaf89e8efabfb521657b7e2e8d) | [Verified on BscScan](https://testnet.bscscan.com/address/0xed38c8a7b8a01c59de70f095170133e9e8226767#code) |
| KerbVault | 0xcdb052b0ca06154ca71a26837df208ebecff8bcc | 2,414,586 | [0xd38c…7942](https://testnet.bscscan.com/tx/0xd38c0a5d437e05e7a982358040ef5de39aea400ef880a57912538c7649977942) | [Verified on BscScan](https://testnet.bscscan.com/address/0xcdb052b0ca06154ca71a26837df208ebecff8bcc#code) |
| SaltedVendorGate | 0xb7f14c36983e702a3460f3f52f1e15bbd30315af | 262,818 | [0x007f…040b](https://testnet.bscscan.com/tx/0x007fbe9bca106b7522efd7554d5efbdb90e05f1410f9e0ff768da7d9f6f2040b) | [Verified on BscScan](https://testnet.bscscan.com/address/0xb7f14c36983e702a3460f3f52f1e15bbd30315af#code) |

| Step | Outcome | Gas | Tx |
|---|---|---|---|
| BEFORE: injected 3 USDC to attacker | drained | 581,914 | [0x312d…1db8](https://testnet.bscscan.com/tx/0x312d4dd30e07abc54cca765172ece37f539c651711be54881f080774953e1db8) |
| BEFORE: after restart, 1.5 USDC to attacker | drained again | 556,516 | [0x890c…bab7](https://testnet.bscscan.com/tx/0x890c498de6717357448fccca2f58937d99c2ff3ff2d808a06222c9d12904bab7) |
| k1 valid spend | SETTLED, 17.0 s e2e | 1,169,766 | [0x18d7…0488](https://testnet.bscscan.com/tx/0x18d756306fc787bdb4083dccd74cc9b6b160e69b1d256aa8e1ef7be5adfe0488) |
| k1 injected over-limit | APPROVAL_NEEDED, frozen | 1,171,778 | [0x1a8c…a288](https://testnet.bscscan.com/tx/0x1a8ca23725d1dffb062689c576dcd425d9ee8ec025e2a04235257c8e3ae5a288) |
| attacker vendor via adapter | refused, no tx | – | – |
| raw drain, forged salt | no revert, nothing moved | 185,310 | [0xc1ad…91af](https://testnet.bscscan.com/tx/0xc1ad8356fb3057a33482e4c9a0adeb19ef43e77764f50c95dc1100ba24aa91af) |
| k2 spend while k1 frozen | SETTLED | 1,169,766 | [0xcbb6…343e](https://testnet.bscscan.com/tx/0xcbb6888df2fc9710549291741e1b24b1ff48d9adc19773e7f9dab602110e343e) |
| kerb-mcp stdio kerb_spend_b402 | SETTLED, no policy data | 1,171,754 | [0xfb6e…2e33](https://testnet.bscscan.com/tx/0xfb6e4f6659450b90eb0cea4ac214d56735f4fbdb9930cb1b697116e0bc742e33) |
| k2 soft cap | APPROVAL_NEEDED, softPaused, not frozen | 1,171,790 | [0xf63d…a9c2](https://testnet.bscscan.com/tx/0xf63db534da99bc2413f488390a739dacf8c0deb441c132d15c2f0821f758a9c2) |
| passkey unfreeze k1 | ok | 197,304 | [0xbb0d…37d4](https://testnet.bscscan.com/tx/0xbb0dc429bfcb9f277652d3c9424cb618cfbaad9ba4263c856345bfe9eaf237d4) |
| k1 spend after unfreeze | SETTLED | 1,169,778 | [0xea47…da3d](https://testnet.bscscan.com/tx/0xea47953324fd806976dfe659a2e74857ce4474ef117445d9f836b8511d6eda3d) |

Latency (wall clock, owner PC): send → receipt 0.9–5.5 s; Kerb spend end to end (SDK warm) 13.5–17.0 s; merchant decrypt-verify 2.9–5.8 s; owner ebool decrypt 2.8–3.6 s; kerb-mcp spend in a fresh process 22.8 s.
Gas symmetry: frozen 1,171,778 vs settled 1,169,766 = 2,012 gas (0.17%). HCU: **not reported** by relayer or SDK.

---

## Superseded: 2026-12-17 deployment (never verified on BscScan)

Run on the owner's PC (2026-12-17) via Remote Control in `C:\Users\wakhidpangestu\orca\projects\Kerb`. Source of truth for numbers: `deployments/bsc-testnet-proof.json` and `docs/TESTNET_BENCHMARKS.md` generated there by `scripts/demo-unprotected-vs-kerb.ts` (third, complete run). No secret was printed or written.

## 1. Skills / tools used
Hardhat 3 + @fhevm/hardhat-plugin-v3 0.14.2, solc 0.8.27, viem 2.55, @zama-fhe/sdk 3.9.2 (relayer https://relayer.testnet.zama.org), @modelcontextprotocol/sdk 1.32.2 StdioClientTransport, node:crypto P-256 software passkey.

## 2. Commands and totals
| Command | Result |
|---|---|
| npm install / npm run compile / tsc --noEmit | pass |
| npm test | 66/66 passing |
| node scripts/probe-testnet.ts | pass |
| node scripts/deploy-bsc-testnet.ts | pass, 3 contracts |
| node scripts/demo-unprotected-vs-kerb.ts | 16/16 checks pass |

## 3. Deployed contracts
| Contract | Address | Gas | Tx |
|---|---|---|---|
| RIP7212PasskeyVerifier | 0x22609dc2bb4e2b343cbc92c96de83f3f973f25a8 | 1,015,075 | [0x3c9f…2aaf](https://testnet.bscscan.com/tx/0x3c9f5151e1d6afd108aa0e685c3e14eb6f1cadeac8480661f6d5f3f3d9602aaf) |
| KerbVault | 0x010c3c0103146baa9e8559c025ac0691991551bb | 2,410,043 | [0x2c84…ee28](https://testnet.bscscan.com/tx/0x2c84971e95fd418e2e91df575f92f1f94b25d8ed1919a3b7b5218dc6c7ffee28) |
| SaltedVendorGate | 0x0132e50345bb24dfa32cb4db1899aed7bf2639ae | 280,631 | [0x8ee6…d24c](https://testnet.bscscan.com/tx/0x8ee64d2f3b3fb7e5f38a36d4ebd7cdd54ee9dd929a5b8a49d45d7f1df8d3d24c) |

## 4. Demo transactions
| Step | Outcome | Gas | Tx |
|---|---|---|---|
| USDCMock approve | ok | 46,904 | [0x34cc…f43b](https://testnet.bscscan.com/tx/0x34cc2d4ec8e0d56aad07838ad8cad9a25c3f543876babcc0961f61c8f6c3f43b) |
| wrap 20 → owner | ok | 359,160 | [0x245d…a6ec](https://testnet.bscscan.com/tx/0x245dad10c6ce4e4489469b4c9d7f651196d8a1f3b4602d3f1eaaa2d0396fa6ec) |
| wrap 5 → agent | ok | 356,360 | [0x8e34…7bc7](https://testnet.bscscan.com/tx/0x8e34d562920b70d27d001c9856693af4d5ef8f94403e1923d1b285de7ad87bc7) |
| BEFORE: injected 3 USDC to attacker | drained | 581,878 | [0xe2a2…b382](https://testnet.bscscan.com/tx/0xe2a2ac02cd78050cd63baf78e044dc2d12086bc3458d631aacc0795549b0b382) |
| BEFORE: after restart, 1.5 USDC to attacker | drained again | 556,504 | [0x58f9…69c9](https://testnet.bscscan.com/tx/0x58f93c113d8d867983f17465f118e09e519d130fff1f097f87f3d06c38b969c9) |
| setOperator(vault) | ok | 34,110 | [0xf80e…cec6](https://testnet.bscscan.com/tx/0xf80e49bef79330e2971b07708e918dc0c02df782fe68b0d479bbae6deef9cec6) |
| depositTreasury(15) | ok | 666,854 | [0xa76a…4133](https://testnet.bscscan.com/tx/0xa76a21600b6ec5fdd694376bdf41b1c62963afa5ef744cb622f9d0d2c1e44133) |
| configureSession k1 (passkey) | ok | 782,976 | [0xbd1d…9092](https://testnet.bscscan.com/tx/0xbd1d9cf8f389a30663912641e5bd1e4e1c1d294964afa5e84c13cc5d7a7a9092) |
| configureSession k2 (passkey) | ok | 782,988 | [0x80e9…e8ea](https://testnet.bscscan.com/tx/0x80e918dba7b7cbc4432593689d50cc81da218b89269fd99346b4673e576ee8ea) |
| setVendorCommitments (passkey) | ok | 110,379 | [0x14ec…1df2](https://testnet.bscscan.com/tx/0x14ec2e24702ad85175ebadb25602bc387d2b9369066e0ab1e75b41acface1df2) |
| k1 valid spend | SETTLED, 15.5 s e2e | 1,169,844 | [0xffc3…cb01](https://testnet.bscscan.com/tx/0xffc302c754a1750936abe10cdf79c3e7be18d15a5104c0306b53178e8f29cb01) |
| k1 injected over-limit | APPROVAL_NEEDED, frozen | 1,171,868 | [0x4d6a…55e3](https://testnet.bscscan.com/tx/0x4d6a4586a121fa5d4fad7beba3aa5e675aec784c4b0110e296495db6fd4155e3) |
| attacker vendor via adapter | refused, no tx | – | – |
| raw drain, forged salt | no revert, nothing moved | 185,436 | [0xc356…b74b4d](https://testnet.bscscan.com/tx/0xc3568d5998af15c3ccb82de9c50f5505b60072279697b0ddaf0e551b32a74b4d) |
| k2 spend while k1 frozen | SETTLED | 1,169,844 | [0x8522…bdd9](https://testnet.bscscan.com/tx/0x85225cd8e79a8231f445c5083d647ffd102f126e227c90e55df9ad2765a0bdd9) |
| kerb-mcp stdio kerb_spend_b402 | SETTLED, no policy data | 1,171,844 | [0xa7bb…f5e5](https://testnet.bscscan.com/tx/0xa7bbcb7a83a607881f11ffb558e35ea59bbfe470cc4bb09c12d2bd862c25f5e5) |
| k2 soft cap | APPROVAL_NEEDED, softPaused, not frozen | 1,171,844 | [0x1d18…b23a](https://testnet.bscscan.com/tx/0x1d18108debcb74251b6be7278a5b8c94967e849a89e2af2ebd148a0c2843b23a) |
| passkey unfreeze k1 | ok | 197,304 | [0x5b83…e7da](https://testnet.bscscan.com/tx/0x5b83d38835f1f4a45d256b01257cce2852fa5f1dec68971b08b2f2091f3fe7da) |
| k1 spend after unfreeze | SETTLED | 1,169,856 | [0x4630…052d](https://testnet.bscscan.com/tx/0x46308a1ef08b8484371d97eeedd89440f0bd4e276aa07df7fbf6d4560194052d) |

kerb-mcp over real stdio: exactly 2 tools; child env held only AGENT_PRIVATE_KEY (no owner/deployer/merchant key, no decrypt permit); `kerb_status` returned only `{active, cooldownSec, nextNonce}`.

## 5. Latency (wall clock, owner PC)
- send → receipt: 0.9–5.3 s per tx.
- Kerb spend end to end (SDK warm): 12.7–15.5 s.
- Merchant decrypt-verify: 2.9–8.6 s. Owner ebool decrypt: 2.8–4.3 s.
- Cold start: first encrypt 178.6 s (FHE key material download), second 4.2 s. First kerb-mcp spend in a fresh process: 142.5 s.

## 6. Discrepancies vs paper / earlier assumptions
- **HCU: not reported** by relayer or SDK per tx. Benchmarks show FHE executor log count (27 on a spend) labelled as an operation count, not HCU. Analytic HCU (~1.54M, depth ~1.07M) remains an estimate.
- **Gas symmetry on chain:** frozen-path spend 1,171,868 vs settled 1,169,844 (≈2k difference, vs ~80k in the cleartext mock). Small, not zero; settled vs soft-cap path 1,169,844 vs 1,171,844.
- **Cold start** of ~3 min on first encrypt is a real UX cost; MCP clients time out at 60 s. Mitigated with a background warm-up in kerb-mcp (`KERB_SKIP_WARMUP=1` disables).
- Two earlier partial demo runs (MCP 60 s timeout; ECONNRESET downloading key material) left real txs on the same deployment; noted in TESTNET_BENCHMARKS.md. Proof files are from the third, complete run only.

## 7. Code changes made during the live run (on the PC, not yet committed)
1. `scripts/probe-testnet.ts`: check implementation code/selectors behind the cUSDCMock proxy; relayer reachability via GET /v2/keyurl (200, 284 ms).
2. `scripts/demo-unprotected-vs-kerb.ts`: proof check that no owner key/permit reaches kerb-mcp (env names + source); MCP client timeout 420 s for the first spend.
3. `packages/mcp/src/main.ts`: background encrypt-only SDK warm-up after connect; no decryptor added (unit test still passes, 66/66).

All 3 Phase 3 guards unchanged and covered by passing tests.
