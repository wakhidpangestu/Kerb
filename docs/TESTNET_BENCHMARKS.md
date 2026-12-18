# Kerb — BSC Testnet (97) benchmarks

Measured 2026-12-18T02:40:42.662Z → 2026-12-18T02:44:15.596Z by `scripts/demo-unprotected-vs-kerb.ts`. Every row is a real Chain 97 transaction; latency is wall-clock on the machine that ran the script (includes public RPC and relayer round-trips). Source data: `deployments/bsc-testnet-proof.json`.

Vault `0xcdb052b0ca06154ca71a26837df208ebecff8bcc` · Gate `0xb7f14c36983e702a3460f3f52f1e15bbd30315af` · Token cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`

## Deployment

| Contract | Address | gasUsed | tx |
|---|---|---|---|
| RIP7212PasskeyVerifier | `0xed38c8a7b8a01c59de70f095170133e9e8226767` | 1015719 | [tx](https://testnet.bscscan.com/tx/0xd1fcfd822eb96f977eb19d38ebce1dedad12e4aaf89e8efabfb521657b7e2e8d) |
| KerbVault | `0xcdb052b0ca06154ca71a26837df208ebecff8bcc` | 2414586 | [tx](https://testnet.bscscan.com/tx/0xd38c0a5d437e05e7a982358040ef5de39aea400ef880a57912538c7649977942) |
| SaltedVendorGate | `0xb7f14c36983e702a3460f3f52f1e15bbd30315af` | 262818 | [tx](https://testnet.bscscan.com/tx/0x007fbe9bca106b7522efd7554d5efbdb90e05f1410f9e0ff768da7d9f6f2040b) |

## Before (unprotected agent, in-RAM limit)

| Step | gasUsed | send→receipt ms | tx |
|---|---|---|---|
| cUSDCMock.wrap(agent, 5)  [unprotected wallet] | 356360 | 4910 | [tx](https://testnet.bscscan.com/tx/0xf746f928d9b394a6aadf1d65891389b0826a40c15f0abc682dcdb88505a67027) |
| unprotected transfer 3 -> attacker | 581914 | 4999 | [tx](https://testnet.bscscan.com/tx/0x312d4dd30e07abc54cca765172ece37f539c651711be54881f080774953e1db8) |
| unprotected transfer 1.5 -> attacker | 556516 | 5505 | [tx](https://testnet.bscscan.com/tx/0x890c498de6717357448fccca2f58937d99c2ff3ff2d808a06222c9d12904bab7) |

## After (Kerb)

| Step | Outcome | gasUsed | FHE executor logs | tx |
|---|---|---|---|---|
| cUSDCMock.wrap(owner, 20) | success | 359160 | 7 | [tx](https://testnet.bscscan.com/tx/0x67c27bce8c7ee032316f8c6a58dc0e7268d2eedd09f1778d6608c03b8ccdf959) |
| cUSDCMock.setOperator(vault, +7d) | success | 51210 | 0 | [tx](https://testnet.bscscan.com/tx/0xb85aa603ad84ea8c193fe097e981a489aed23bbd8b5c366dc8d99e153ad1d46d) |
| KerbVault.depositTreasury(15) | success | 644170 | 8 | [tx](https://testnet.bscscan.com/tx/0x474f12f9731656093f3c52463581b8d3441700770b4589af9a7fd554e3294bf6) |
| configureSession k1 (Passkey) L_tx=2 L_day=5 | success | 800112 | 5 | [tx](https://testnet.bscscan.com/tx/0x2636e4ff37e151fb8322250300af083a307972a3ea55bc40f0a72c9c0c31a68e) |
| configureSession k2 (Passkey) L_tx=2 L_day=3 | success | 782988 | 5 | [tx](https://testnet.bscscan.com/tx/0x2e9b3f7890f6aea6bc152ebc573cfd55d082460c51d7fa977327f78f2cebe6d9) |
| setVendorCommitments (Passkey) | success | 110398 | 0 | [tx](https://testnet.bscscan.com/tx/0x50d07f9c90d78923194a93cac5764b733b8394760e4f9207a3c4966e2d63ec0f) |
| k1 valid spend (1 USDC) | SETTLED | 1169766 | 27 | [tx](https://testnet.bscscan.com/tx/0x18d756306fc787bdb4083dccd74cc9b6b160e69b1d256aa8e1ef7be5adfe0488) |
| k1 injected over-limit (3 USDC > L_tx) | APPROVAL_NEEDED | 1171778 | 27 | [tx](https://testnet.bscscan.com/tx/0x1a8ca23725d1dffb062689c576dcd425d9ee8ec025e2a04235257c8e3ae5a288) |
| k1 raw drain to attacker (forged salt) | vendor gate false -> frozen, no transfer, no revert | 185310 | 1 | [tx](https://testnet.bscscan.com/tx/0xc1ad8356fb3057a33482e4c9a0adeb19ef43e77764f50c95dc1100ba24aa91af) |
| k2 sibling compartment valid spend (1 USDC) | SETTLED | 1169766 | 27 | [tx](https://testnet.bscscan.com/tx/0xcbb6888df2fc9710549291741e1b24b1ff48d9adc19773e7f9dab602110e343e) |
| k2 soft-cap hit (2 USDC, spent 2 of L_day 3) | APPROVAL_NEEDED | 1171790 | 27 | [tx](https://testnet.bscscan.com/tx/0xf63db534da99bc2413f488390a739dacf8c0deb441c132d15c2f0821f758a9c2) |
| unfreezeSession k1 (Passkey) | success | 197304 | 2 | [tx](https://testnet.bscscan.com/tx/0xbb0dc429bfcb9f277652d3c9424cb618cfbaad9ba4263c856345bfe9eaf237d4) |
| k1 spend after Passkey unfreeze (1 USDC) | SETTLED | 1169778 | 27 | [tx](https://testnet.bscscan.com/tx/0xea47953324fd806976dfe659a2e74857ce4474ef117445d9f836b8511d6eda3d) |

### spend() gas by outcome

| Outcome | gasUsed |
|---|---|
| k1 valid spend (1 USDC) | 1169766 |
| k1 injected over-limit (3 USDC > L_tx) | 1171778 |
| k1 raw drain to attacker (forged salt) | 185310 |
| k2 sibling compartment valid spend (1 USDC) | 1169766 |
| k2 soft-cap hit (2 USDC, spent 2 of L_day 3) | 1171790 |
| k1 spend after Passkey unfreeze (1 USDC) | 1169778 |

## Latency (wall-clock)

| What | ms | detail |
|---|---|---|
| merchant verify (receipt -> userDecrypt of settled amount) | 5814 |  attempts=1 |
| kerb payB402 end-to-end: k1 valid spend (1 USDC) | 17046 | SETTLED |
| merchant verify (receipt -> userDecrypt of settled amount) | 3079 |  attempts=1 |
| kerb payB402 end-to-end: k1 injected over-limit (3 USDC > L_tx) | 13494 | APPROVAL_NEEDED |
| owner userDecrypt of ebool flag | 3074 |  attempts=1 |
| merchant verify (receipt -> userDecrypt of settled amount) | 3743 |  attempts=1 |
| kerb payB402 end-to-end: k2 sibling compartment valid spend (1 USDC) | 14223 | SETTLED |
| merchant verify (receipt -> userDecrypt of settled amount) | 3390 |  attempts=1 |
| kerb-mcp stdio kerb_spend_b402 end-to-end (fresh process, includes FHE key-material cold start) | 22785 | SETTLED |
| merchant verify (receipt -> userDecrypt of settled amount) | 2948 |  attempts=1 |
| kerb payB402 end-to-end: k2 soft-cap hit (2 USDC, spent 2 of L_day 3) | 13653 | APPROVAL_NEEDED |
| owner userDecrypt of ebool flag | 2786 |  attempts=1 |
| owner userDecrypt of ebool flag | 3559 |  attempts=1 |
| merchant verify (receipt -> userDecrypt of settled amount) | 3687 |  attempts=1 |
| kerb payB402 end-to-end: k1 spend after Passkey unfreeze (1 USDC) | 13924 | SETTLED |

## Checks

- ✅ BEFORE: attacker balance handle initialized (funds moved)
- ✅ AFTER: valid spend settles
- ✅ AFTER: over-limit spend is not settled and goes to the human
- ✅ AFTER: k1 hard-frozen (owner decrypt)
- ✅ AFTER: adapter refuses attacker vendor before any tx
- ✅ AFTER: raw drain tx does not revert and moves nothing
- ✅ AFTER: sibling k2 still works while k1 frozen
- ✅ kerb-mcp stdio: no owner/deployer/merchant key or decrypt permit handed to the child
- ✅ kerb-mcp stdio: exactly 2 tools
- ✅ kerb-mcp stdio: kerb_status shape
- ✅ kerb-mcp stdio: kerb_spend_b402 SETTLED on Chain 97
- ✅ kerb-mcp stdio: output has no policy numbers
- ✅ AFTER: soft-cap spend not settled
- ✅ AFTER: k2 softPaused, not frozen (owner decrypt)
- ✅ AFTER: k1 unfrozen after Passkey
- ✅ AFTER: k1 spends again after unfreeze

## Notes
- HCU is not exposed after a transaction. "FHE executor logs" counts logs emitted by the FHEVM executor in the receipt (one per FHE operation), as an observed op count, not an HCU number.
- Passkey: software P-256 key producing real WebAuthn assertions; verified on-chain by `RIP7212PasskeyVerifier` (OpenZeppelin WebAuthn, precompile 0x100).
- Merchants are local HTTP 402 servers on 127.0.0.1; settlement verification uses the merchant wallet's own Zama user-decryption.

## Run notes (added after the run, from the same measurements)

- Deployment of 2026-12-18 (cleaned contracts, comments stripped, `SaltedVendorGate` zero-address guard). It supersedes the 2026-12-17 deployment (KerbVault `0x010c3c0103146baa9e8559c025ac0691991551bb`), which was never verified on BscScan; its record is kept in `deployments/bsc-testnet.2026-12-17.json`.
- BscScan verification: **verified** (all 3, Etherscan API v2, chainid 97) after `scripts/verify-bsc-testnet.ts` confirmed the creation input and runtime bytecode match the local build exactly: [KerbVault](https://testnet.bscscan.com/address/0xcdb052b0ca06154ca71a26837df208ebecff8bcc#code), [RIP7212PasskeyVerifier](https://testnet.bscscan.com/address/0xed38c8a7b8a01c59de70f095170133e9e8226767#code), [SaltedVendorGate](https://testnet.bscscan.com/address/0xb7f14c36983e702a3460f3f52f1e15bbd30315af#code). Submission files in `deployments/verify/`.
- kerb-mcp over stdio settled tx [0xfb6e4f66…742e33](https://testnet.bscscan.com/tx/0xfb6e4f6659450b90eb0cea4ac214d56735f4fbdb9930cb1b697116e0bc742e33): status success, gasUsed 1171754.
- Gas symmetry: frozen-path spend 1,171,778 vs settled 1,169,766 = 2,012 gas delta (0.17%). Soft-cap path 1,171,790.
- HCU: not reported. Neither the relayer nor `@zama-fhe/sdk` returns an HCU figure for a sent transaction; the HCULimit contract only exposes caps (probe: maxHCUPerTx 20,000,000; maxHCUDepthPerTx 5,000,000).
- Cold start (earlier measurement, 2026-12-17, same machine): a fresh process's first FHE encrypt downloads the network public key material: 178,591 ms for the first encrypt, 4,206 ms for the second. In this run the kerb-mcp row took 22,785 ms, so the key material was not re-downloaded in full; the in-process spends (warm SDK) took 13.5–17.0 s end to end.
