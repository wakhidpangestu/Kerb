# Kerb

Out-of-band on-chain spending firewall for AI agents on BNB Smart Chain Testnet (97), with Zama FHEVM and ERC-7984 `cUSDCMock`.

Status: **Phase 1 done** (contracts + 38 local mock tests). Not deployed yet. See `docs/PHASE1_CHECKPOINT.md`.

```bash
npm install
npm run compile
npm test
```

| Path | What |
|---|---|
| `contracts/KerbVault.sol` | vault, encrypted caps, Passkey admin, spend circuit |
| `contracts/gates/SaltedVendorGate.sol` | O(1) salted allowlist |
| `contracts/auth/RIP7212PasskeyVerifier.sol` | OpenZeppelin WebAuthn + rpIdHash + origin |
| `contracts/test/*` | test-only mock token and malicious gates (never deployed to 97) |
| `docs/IMPLEMENTATION_PLAN.md` | plan, verified versions, HCU estimate (analytic) |
