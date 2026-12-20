# Kerb contracts: design notes

The Solidity sources carry no comments (SPDX and pragma only). This file keeps the design rationale that used to live in NatSpec.

## KerbVault

Out-of-band spending firewall for autonomous AI agents. It holds an ERC-7984 confidential token (cUSDCMock on BSC Testnet) and lets each agent compartment `k` spend only within encrypted per-tx and per-epoch caps, and only to allowlisted vendors. Policy changes need the human's passkey (WebAuthn with UP=1 and UV=1). The agent key can only call `spend`.

### What is public, encrypted, and who decrypts

- **Public:** compartment ids, agentSigner, vendorGate, vendorPolicyRoot, cooldown, epoch start, nonces, timestamps, recipient, catId, h402, the vendor-gate answer `vZk`, emergencyPaused, token address, event handles.
- **Encrypted (euint64 / ebool):** maxPerTx (L_tx), dailyBudget (L_day), spentInWindow (S_k), frozen, softPaused, and the settled amount of every spend.
- **Who decrypts:** ownerViewer (all policy and state handles plus settled amounts); the recipient (only the `transferred` handle paid to it, granted by the ERC-7984 token itself); an auditor (only settled amounts of future spends, after a passkey grant). agentSigner never gets ACL on anything. Nothing is made publicly decryptable.

### Window

Fixed (tumbling) epoch of `EPOCH_DURATION = 86400 s`, not a sliding window. A compromised agent can spend up to L_day just before a boundary and up to L_day again just after it (at most 2 × L_day in a short interval). This is an accepted trade-off to keep O(1) FHE cost.

### Spend flow

1. Plaintext fast-fail on public inputs (emergency pause, signer, nonce, cooldown, limits on public fields).
2. Epoch rollover.
3. Public vendor gate, bounded gas and non-reverting. `vZk` is public, so branching on it reveals nothing new. A false answer is a hard violation: freeze, no transfer, no revert, and `settledHandle = bytes32(0)`.
4. Encrypted policy circuit with `FHE.select` only (no branching on ciphertexts), then the ERC-7984 transfer, ACL grants and one `SpendSettled` event for every outcome.

- **Hard violation** (amount > L_tx, or vendor gate false) latches `encFrozen` until a passkey `unfreezeSession`.
- **Soft violation** (within L_tx but S_k + amount > L_day, or uint64 overflow) latches `encSoftPaused` for the rest of the current epoch only.
- S_k counts the authorized amount, so it fails closed if the shared treasury is short.
- The gate call checks that a failure is attributable to the gate and not to a caller-starved gas budget.

### Admin (passkey) actions

`configureSession`, `setVendorCommitments`, `unfreezeSession`, `setEmergencyPause`, `grantAuditorAccess`, `rotatePasskey`. Each signs `adminChallenge(...)`, which binds the action, the vault, the chain, a nonce and the encrypted input handles, so a relayer or the agent cannot swap ciphertexts under a valid signature. Admin replay is prevented by the monotonically increasing `adminNonce` incremented on each verified call (while `spend()` records used `h402` hashes in `usedChallengeHashes`).

`depositTreasury` credits the amount the token reports as transferred (an encrypted 0 if the sender could not pay), never the requested amount. The sender must first call `TOKEN.setOperator(vault, until)`.

## SaltedVendorGate

O(1) salted Keccak-256 commitment allowlist with zero FHE operations.

- `commitment = keccak256(abi.encode(k, recipient, catId, salt))`, with a salt of at least 128 bits of entropy kept off-chain.
- Hidden: vendors that have never been paid (their commitments are opaque without the salt).
- Public once used: recipient, catId and salt of that vendor (calldata), and the boolean answer.
- Only the vault, whose admin path is passkey-gated, can write commitments (`onlyVault`).

## RIP7212PasskeyVerifier

Thin wrapper around OpenZeppelin `WebAuthn.verify`. Signature checking goes through OpenZeppelin `P256`, which calls the secp256r1 precompile at `0x100` (RIP-7212 / BEP-381 on BSC) and falls back to pure Solidity when the precompile is absent.

OpenZeppelin checks type, challenge, signature (low-s), UP, UV (required here), BE/BS. It does not check `rpIdHash` or `origin`, so this wrapper adds both:

- `authenticatorData[0:32] == RP_ID_HASH` (sha256 of the relying-party id), with a minimum authenticator data length of 37 bytes.
- `clientDataJSON[originIndex:]` starts with `"origin":"<expected origin>"` (bounded byte compare, no JSON parsing).

The constructor rejects an empty rpIdHash or an empty origin (`InvalidRelyingParty`).

## ConfidentialKerbGateway (pay-on-delivery escrow)

A separate contract next to the live KerbVault; the vault is unchanged. It is the `agentSigner` of one dedicated
escrow compartment `k`, so every escrow payment still passes every KerbVault check (pause, nonce, cooldown, replay,
vendor gate, encrypted per-tx and daily caps).

- **Open** (`openEscrow`, only `AGENT`): checks the merchant against the same `SaltedVendorGate` commitments
  (`(k, merchant, catId, salt)`, view call with a 50k gas stipend), then calls `KerbVault.spend` with
  `recipient = gateway`, which needs its own commitment `(k, gateway, catId, salt)`. The agent encrypts the amount for
  `contract = vault, user = gateway`. The returned `settledHandle` is the escrowed amount: the gateway gets ACL from the
  ERC-7984 transfer, keeps it (`allowThis`) and grants the merchant read access so it can verify before delivering.
  Escrow id = `keccak256(gateway, k, h402)`: one escrow per invoice.
- **Fail closed:** a forged gateway salt makes the vault latch the compartment frozen and return 0; the gateway emits
  `EscrowRejected` and creates no escrow (it does not revert, so the freeze stays). Over the cap the vault transfers an
  encrypted 0, so the escrow holds 0 and the merchant's check fails.
- **Release** to the merchant: by `AGENT` after delivery, or by the owner's Passkey (`ownerRelease`).
- **Refund** to the vault treasury: by anyone after `expiry` (TTL ≤ 7 days), or early by the owner's Passkey
  (`ownerRefund`). The compartment's spent counter is not reduced by a refund (fail closed: the budget stays used).
- **Owner Passkey:** the same key the vault stores (`passkeyX/Y`, `PASSKEY_VERIFIER`), over
  `ownerChallenge = keccak256(GATEWAY_DOMAIN, chainid, gateway, selector, ownerNonce, escrowId)`; the nonce increments.
- **Public:** merchant, h402, expiry, state, handles. **Encrypted:** the amount; readable by the owner viewer, the
  merchant, and the gateway.

Status: tested on the mock FHEVM (`test/07-gateway.test.ts`, `test/16-escrow-e2e.test.ts`) and deployed on chain 97
at `0xe32685e3fe64fcafe73da58de81ffe873260d019` (`deployments/bsc-testnet-gateway.json`, verified on BscScan). Live smoke
(`npm run smoke:escrow`, `deployments/bsc-testnet-smoke.json`): delivered escrow released, undelivered escrow
refunded by the owner Passkey.
