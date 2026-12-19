---
paths:
  - "contracts/**/*.sol"
  - "test/0*.test.ts"
  - "test-utils/**"
  - "hardhat.config.ts"
  - "scripts/**"
  - "deployments/**"
---

# Contracts rules (Solidity, Hardhat, chain 97)

Design reference: `docs/CONTRACTS.md`. Known limits and solc warnings: `docs/AUDIT_SELF_REVIEW.md`.

## Deployed and verified: treat as frozen
- `KerbVault`, `RIP7212PasskeyVerifier`, `SaltedVendorGate` are live and BscScan-verified on chain 97
  (addresses in `deployments/bsc-testnet.json`). Any change to their source, constructor or storage layout
  means a redeploy, new addresses, re-verification and a new proof run. State that before editing, and do
  not redeploy (`npm run deploy:testnet`) or run `npm run demo:testnet` without explicit instruction.
- `ConfidentialKerbGateway` is deployed (`deployments/bsc-testnet-gateway.json`, not BscScan-verified): treat it as
  frozen too. It must not change KerbVault. Redeploying (`npm run deploy:gateway`) or `npm run smoke:escrow` sends
  testnet txs: only on explicit instruction.
- Never hand-edit `deployments/**` or `packages/adapter/src/abi/**`. ABIs come from `node scripts/export-abi.ts`.
- Do not change compiler settings in `hardhat.config.ts` (0.8.27, viaIR, runs 800, cancun): verification depends on them.

## Invariants to preserve in `KerbVault`
- Admin auth: every owner action goes through `_requirePasskey(selector, paramsHash, auth)`. The challenge
  `adminChallenge` must keep `ADMIN_DOMAIN`, `block.chainid`, `address(this)`, selector, `adminNonce`, `paramsHash`,
  and `adminNonce` must increment on success. No EIP-712, no `onlyOwner` EOA shortcut.
- `spend` checks, in order and before any FHE work: `emergencyPaused`, `active`, `msg.sender == agentSigner`,
  `deadline`, `nonce`, cooldown, `usedChallengeHashes[keccak256(abi.encode(k, h402))]`. State updates (challenge
  marked, nonce++, `lastTxAt`) happen before external calls; keep `nonReentrant`.
- Fail closed: a failing/reverting/oversized gate call returns false → session latched frozen, nothing paid.
  Keep the `GATE_GAS` stipend and the 63/64 `gasleft()` check (`InsufficientGasForGate`).
- Over-limit is decided under FHE (`FHE.select` transfers encrypted 0); never branch in plaintext on a cap, and
  never add `FHE.decrypt`-style reveals of caps. Keep settled vs over-limit paths gas-symmetric (`test/05`).
- ACL: new ciphertexts stored in state go through `_keep` (`allowThis` + `OWNER_VIEWER`). Never `FHE.allow` a
  policy handle to the agent. Transfer amounts use `allowTransient` to the token only.
- Epoch roll (`EPOCH_DURATION` = 1 day) resets spent and softPaused, never `encFrozen`.

## `SaltedVendorGate` / `RIP7212PasskeyVerifier`
- Commitment is `keccak256(abi.encode(k, recipient, catId, salt))`: `k` binds it to one compartment. Proof must be
  exactly 32 bytes. Only `VAULT` may `setCommitments`. Salts never appear in events, storage or logs.
- The verifier pins `RP_ID_HASH` and the exact `"origin":"…"` field (deployment: `localhost`,
  `http://localhost:5173`) and requires user verification (`WebAuthn.verify(..., true)`). Don't relax these.

## Zama / FHEVM
- Load `.claude/skills/zama-protocol` then `zama-solidity` before writing FHE code. Versions pinned:
  `@fhevm/solidity` 0.14.9, `@openzeppelin/confidential-contracts` 0.5.3 (override forces the same fhevm lib).
- Local tests run against the cleartext FHEVM mock (`@fhevm/hardhat-plugin-v3`); gas/HCU there is not chain gas.
  Never quote mock numbers as chain numbers; chain numbers come from `deployments/bsc-testnet-proof.json`.

## Checks
```bash
npm run compile
npx hardhat test nodejs --no-compile test/01-policy.test.ts     # or 02-negative, 03-acl, 04-passkey, 05-gas-symmetry, 06-invariants
node scripts/export-abi.ts && git diff --exit-code packages/adapter/src/abi
npm test                                                         # full suite before calling a contract change done
```
Scripts load `.env` via `scripts/lib/live.ts` and must never print values from it (addresses derived from keys only).
