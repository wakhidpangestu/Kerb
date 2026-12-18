# Kerb — BSC Testnet (97) benchmarks

Measured 2026-12-17T18:43:24.417Z → 2026-12-17T18:50:55.762Z by `scripts/demo-unprotected-vs-kerb.ts`. Every row is a real Chain 97 transaction; latency is wall-clock on the machine that ran the script (includes public RPC and relayer round-trips). Source data: `deployments/bsc-testnet-proof.json`.

Vault `0x010c3c0103146baa9e8559c025ac0691991551bb` · Gate `0x0132e50345bb24dfa32cb4db1899aed7bf2639ae` · Token cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`

## Deployment

| Contract | Address | gasUsed | tx |
|---|---|---|---|
| RIP7212PasskeyVerifier | `0x22609dc2bb4e2b343cbc92c96de83f3f973f25a8` | 1015075 | [tx](https://testnet.bscscan.com/tx/0x3c9f5151e1d6afd108aa0e685c3e14eb6f1cadeac8480661f6d5f3f3d9602aaf) |
| KerbVault | `0x010c3c0103146baa9e8559c025ac0691991551bb` | 2410043 | [tx](https://testnet.bscscan.com/tx/0x2c84971e95fd418e2e91df575f92f1f94b25d8ed1919a3b7b5218dc6c7ffee28) |
| SaltedVendorGate | `0x0132e50345bb24dfa32cb4db1899aed7bf2639ae` | 280631 | [tx](https://testnet.bscscan.com/tx/0x8ee64d2f3b3fb7e5f38a36d4ebd7cdd54ee9dd929a5b8a49d45d7f1df8d3d24c) |

## Before (unprotected agent, in-RAM limit)

| Step | gasUsed | send→receipt ms | tx |
|---|---|---|---|
| cUSDCMock.wrap(agent, 5)  [unprotected wallet] | 356360 | 872 | [tx](https://testnet.bscscan.com/tx/0x8e34d562920b70d27d001c9856693af4d5ef8f94403e1923d1b285de7ad87bc7) |
| unprotected transfer 3 -> attacker | 581878 | 5046 | [tx](https://testnet.bscscan.com/tx/0xe2a2ac02cd78050cd63baf78e044dc2d12086bc3458d631aacc0795549b0b382) |
| unprotected transfer 1.5 -> attacker | 556504 | 5273 | [tx](https://testnet.bscscan.com/tx/0x58f93c113d8d867983f17465f118e09e519d130fff1f097f87f3d06c38b969c9) |

## After (Kerb)

| Step | Outcome | gasUsed | FHE executor logs | tx |
|---|---|---|---|---|
| cUSDCMock.wrap(owner, 20) | success | 359160 | 7 | [tx](https://testnet.bscscan.com/tx/0x245dad10c6ce4e4489469b4c9d7f651196d8a1f3b4602d3f1eaaa2d0396fa6ec) |
| cUSDCMock.setOperator(vault, +7d) | success | 34110 | 0 | [tx](https://testnet.bscscan.com/tx/0xf80e49bef79330e2971b07708e918dc0c02df782fe68b0d479bbae6deef9cec6) |
| KerbVault.depositTreasury(15) | success | 666854 | 8 | [tx](https://testnet.bscscan.com/tx/0xa76a21600b6ec5fdd694376bdf41b1c62963afa5ef744cb622f9d0d2c1e44133) |
| configureSession k1 (Passkey) L_tx=2 L_day=5 | success | 782976 | 5 | [tx](https://testnet.bscscan.com/tx/0xbd1d9cf8f389a30663912641e5bd1e4e1c1d294964afa5e84c13cc5d7a7a9092) |
| configureSession k2 (Passkey) L_tx=2 L_day=3 | success | 782988 | 5 | [tx](https://testnet.bscscan.com/tx/0x80e918dba7b7cbc4432593689d50cc81da218b89269fd99346b4673e576ee8ea) |
| setVendorCommitments (Passkey) | success | 110379 | 0 | [tx](https://testnet.bscscan.com/tx/0x14ec2e24702ad85175ebadb25602bc387d2b9369066e0ab1e75b41acface1df2) |
| k1 valid spend (1 USDC) | SETTLED | 1169844 | 27 | [tx](https://testnet.bscscan.com/tx/0xffc302c754a1750936abe10cdf79c3e7be18d15a5104c0306b53178e8f29cb01) |
| k1 injected over-limit (3 USDC > L_tx) | APPROVAL_NEEDED | 1171868 | 27 | [tx](https://testnet.bscscan.com/tx/0x4d6a4586a121fa5d4fad7beba3aa5e675aec784c4b0110e296495db6fd4155e3) |
| k1 raw drain to attacker (forged salt) | vendor gate false -> frozen, no transfer, no revert | 185436 | 1 | [tx](https://testnet.bscscan.com/tx/0xc3568d5998af15c3ccb82de9c50f5505b60072279697b0ddaf0e551b32a74b4d) |
| k2 sibling compartment valid spend (1 USDC) | SETTLED | 1169844 | 27 | [tx](https://testnet.bscscan.com/tx/0x85225cd8e79a8231f445c5083d647ffd102f126e227c90e55df9ad2765a0bdd9) |
| k2 soft-cap hit (2 USDC, spent 2 of L_day 3) | APPROVAL_NEEDED | 1171844 | 27 | [tx](https://testnet.bscscan.com/tx/0x1d18108debcb74251b6be7278a5b8c94967e849a89e2af2ebd148a0c2843b23a) |
| unfreezeSession k1 (Passkey) | success | 197304 | 2 | [tx](https://testnet.bscscan.com/tx/0x5b83d38835f1f4a45d256b01257cce2852fa5f1dec68971b08b2f2091f3fe7da) |
| k1 spend after Passkey unfreeze (1 USDC) | SETTLED | 1169856 | 27 | [tx](https://testnet.bscscan.com/tx/0x46308a1ef08b8484371d97eeedd89440f0bd4e276aa07df7fbf6d4560194052d) |

### spend() gas by outcome

| Outcome | gasUsed |
|---|---|
| k1 valid spend (1 USDC) | 1169844 |
| k1 injected over-limit (3 USDC > L_tx) | 1171868 |
| k1 raw drain to attacker (forged salt) | 185436 |
| k2 sibling compartment valid spend (1 USDC) | 1169844 |
| k2 soft-cap hit (2 USDC, spent 2 of L_day 3) | 1171844 |
| k1 spend after Passkey unfreeze (1 USDC) | 1169856 |

## Latency (wall-clock)

| What | ms | detail |
|---|---|---|
| merchant verify (receipt -> userDecrypt of settled amount) | 5633 |  attempts=2 |
| kerb payB402 end-to-end: k1 valid spend (1 USDC) | 15471 | SETTLED |
| merchant verify (receipt -> userDecrypt of settled amount) | 5347 |  attempts=1 |
| kerb payB402 end-to-end: k1 injected over-limit (3 USDC > L_tx) | 14986 | APPROVAL_NEEDED |
| owner userDecrypt of ebool flag | 4343 |  attempts=2 |
| merchant verify (receipt -> userDecrypt of settled amount) | 3955 |  attempts=1 |
| kerb payB402 end-to-end: k2 sibling compartment valid spend (1 USDC) | 13734 | SETTLED |
| merchant verify (receipt -> userDecrypt of settled amount) | 8579 |  attempts=1 |
| kerb-mcp stdio kerb_spend_b402 end-to-end (fresh process, includes FHE key-material cold start) | 142458 | SETTLED |
| merchant verify (receipt -> userDecrypt of settled amount) | 3708 |  attempts=1 |
| kerb payB402 end-to-end: k2 soft-cap hit (2 USDC, spent 2 of L_day 3) | 13956 | APPROVAL_NEEDED |
| owner userDecrypt of ebool flag | 2815 |  attempts=1 |
| owner userDecrypt of ebool flag | 3559 |  attempts=1 |
| merchant verify (receipt -> userDecrypt of settled amount) | 2942 |  attempts=1 |
| kerb payB402 end-to-end: k1 spend after Passkey unfreeze (1 USDC) | 12739 | SETTLED |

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

- kerb-mcp over stdio settled tx [0xa7bbcb7a…25f5e5](https://testnet.bscscan.com/tx/0xa7bbcb7a83a607881f11ffb558e35ea59bbfe470cc4bb09c12d2bd862c25f5e5): status success, gasUsed 1171844, 27 FHE executor logs.
- HCU: not reported. Neither the relayer nor `@zama-fhe/sdk` returns an HCU figure for a sent transaction; the HCULimit contract only exposes caps (probe: maxHCUPerTx 20,000,000; maxHCUDepthPerTx 5,000,000).
- Cold start: a fresh process's first FHE encrypt downloads the network public key material. Measured separately on this machine: 178,591 ms for the first encrypt, 4,206 ms for the second. The 142,458 ms kerb-mcp row above includes that cold start; the in-process spends (warm SDK) took 12.7–15.5 s end to end.
- Two earlier attempts of this script ran against the same deployment and left real transactions on Chain 97 before stopping: the first at the kerb-mcp step (MCP client 60 s request timeout during the cold start; fixed by a longer client timeout plus a background warm-up in kerb-mcp), the second at the first unprotected transfer (ECONNRESET while downloading key material, external). The tables above are from the third, complete run.
