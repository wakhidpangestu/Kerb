# Phase 1 checkpoint — lean contracts & local tests (2026-12-17)

All results below are from the **local Hardhat EDR + FHEVM cleartext mock** (`@fhevm/hardhat-plugin-v3`). Mock mode checks logic and ACL only. No number here is a Chain 97 measurement; those come in Phase 3.

## 1. Skills & tools
- Skills: `zama-protocol`, `zama-solidity` (+ `erc7984.md`, `fhe-advanced.md`, `setups/hardhat.md`).
- Scaffold: `zama-ai/fhevm-hardhat-template` (2026-12-16): Hardhat 3, `@fhevm/hardhat-plugin-v3`, viem, `node:test`.
- New: solc 0.8.27 static binary from the official GitHub release, SHA-256 `b9977d50…5264` = `solc-bin` list.json entry. Used only via optional `SOLC_PATH` because this cloud container cannot reach `binaries.soliditylang.org`; on a normal machine Hardhat downloads it itself.

## 2. Commands & results
```
SOLC_PATH=… npx hardhat build          -> Compiled 7 Solidity files with solc 0.8.27 (evm target: cancun)
npx tsc --project tsconfig.json --noEmit -> 0 errors
SOLC_PATH=… npx hardhat test           -> 38 passing, 0 failing
```
Full per-test output: `docs/phase1-test-output.txt`.

| Suite | Tests | Covers |
|---|---|---|
| 01-policy | 8 | deposit uses `transferred` (incl. encrypted-0 deposit), happy path + merchant KMS-path decrypt, `> L_tx` freeze, soft cap + epoch clear, freeze survives rollover + Passkey unfreeze, k1/k2 isolation, uint64 overflow via `FHESafeMath`, treasury shortfall |
| 02-negative | 16 | wrong salt, non-allowlisted recipient, 5 malicious gates (revert, gas burn, empty, long, value 2) all → frozen with **no revert**, control gate, deadline, nonce replay, h402 replay, cooldown, wrong agent, emergency pause/unpause, Passkey-less reconfigure, unconfigured compartment |
| 03-acl | 5 | agent has ACL on no handle, owner on all; agent decrypt rejected; settled handle only recipient + owner; auditor only after grant and only settled amounts; source has no `makePubliclyDecryptable` and no `allow(…agentSigner)` |
| 04-passkey | 5 | UP+UV pass; UP=0, UV=0, wrong origin, wrong rpId, wrong type, wrong challenge, other key, shifted/out-of-range origin index all fail; adminNonce replay; cross-action replay; key rotation |
| 05-gas-symmetry | 1 | accepted / soft / hard / already-frozen: identical log count (43) and identical emitter+event sequence |
| 06-invariants | 3 seeds × 30 steps | model-checked: `S_k <= L_day`, frozen ⇒ settled 0, exact paid amount, agent never on ACL, frozen survives rollover |

Mock observations (local EDR, not Chain 97):
- `spend` gasUsed: accepted 2,416,688 · soft 2,356,985 · hard 2,357,021 · already-frozen 2,337,088. Spread 79,600 gas. Explanation: the cleartext mock writes each FHE result's plaintext to `CleartextDB.plaintexts` (verified in `@fhevm/host-contracts-cleartext/src/cleartext/CleartextDB.sol`), so nonzero results cost more SSTORE gas than zeros. The FHE op sequence is identical (same 43 logs in the same order). Real gas symmetry is measured on Chain 97 in Phase 3.
- `RIP7212PasskeyVerifier.verify` gas estimate: 51,236 on local EDR.

## 3. Discrepancies: paper / brief vs. real libraries
1. OZ `WebAuthn.verify` does not check `rpIdHash` or `origin` → added in `RIP7212PasskeyVerifier`. Paper eq. (10) (`flags & 0x05` + precompile only) is not enough by itself.
2. ERC-7984 token itself grants the recipient ACL on `transferred`. Paper Alg. 1 grants `a_settled` to the recipient manually; with OZ that is redundant, and granting the pre-transfer amount would be wrong (Kritis-1).
3. Since `@fhevm/solidity` 0.14 `fromExternal` gives no transient access to the caller; handled.
4. `@openzeppelin/confidential-contracts@0.5.3` declares peer `@fhevm/solidity@0.11.1`; needs `overrides`. Compiles and passes with 0.14.9.
5. Vendor-gate rejection branches in plaintext (`vZk` is public) and skips the transfer; the paper's single branchless circuit for that case would cost FHE ops to hide something already public.
6. The budget counter charges the authorized amount, not `transferred` (fails closed when the shared treasury is short). Paper does not specify this.
7. "Rolling 24h" in the paper is a fixed 86,400 s epoch in code (NatSpec says so).

## 4. Addresses / tx hashes
None yet; nothing deployed. Blocker for Phase 3: this cloud container cannot reach BSC testnet RPC or `relayer.testnet.zama.org`. Phase 3 needs to run on the user's machine (or with those hosts allowed).

## 5. Not built in Phase 1 (by plan)
`kerb_open_escrow` = CORE_EXT. Reentrancy via receiver callback not tested: `KerbVault` only uses `confidentialTransfer` (no callback) and every external entry point is `nonReentrant`.
