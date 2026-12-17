# Zama Developer Office Hours — Kerb questions

Session: Tue 2026-12-22, 10:00 UTC (17:00 WIB) — https://luma.com/zama-bnb-workshop
Project: Kerb, out-of-band spending firewall for AI agents on BSC Testnet (97). `KerbVault` holds official `cUSDCMock` (`0xbD87…9e78`), keeps per-agent caps encrypted (`euint64`), settles with `FHE.select` + `confidentialTransfer`.
Stack (installed, verified): `@fhevm/solidity 0.14.9`, `@openzeppelin/confidential-contracts 0.5.3`, `@zama-fhe/sdk 3.9.2`, `@fhevm/hardhat-plugin-v3 0.14.2`.

> Status line to update before the call: live receipts / measured HCU = **[fill from TESTNET_BENCHMARKS.md]**. Do not read analytic numbers as measured.

## A. Versions & setup
1. **OZ confidential 0.5.3 pins peer `@fhevm/solidity@0.11.1`.** We override to 0.14.9 (as the zama-solidity skill suggests). Is 0.5.3 source officially supported on protocol 0.14 / BSC testnet, or is an OZ release for 0.14 coming before 15 Jan?
2. `@fhevm/solidity` npm `latest` = 0.13.4, `next` = 0.14.9. Is 0.14.9 the right version for what BSC testnet runs today, and will testnet move to 0.15 before the deadline? (Shift semantics change in 0.15; we use none, but want to know.)
3. **Allowlisting:** does the relayer or host ACL on BSC testnet require our contract to be allowlisted (we have heard of `CallerNotAllowlisted`)? If so, how do we request it, and does a relayer API key apply to testnet?

## B. Cost & limits
4. Our `spend()` is ~1.54M HCU / ~1.07M depth by the HCU table (analytic): `le`, `FHESafeMath.tryAdd`, `le`, ~9 ebool ops, 2 `select`, then `cUSDCMock.confidentialTransfer`. Are the per-tx limits on BSC testnet still 20M / 5M depth? Is there a per-block global cap that a demo with several txs per minute could hit?
5. How is `FHE.fromExternal` (input verification) metered: HCU, host gas, or neither?
6. Typical coprocessor lag on BSC testnet from receipt to `userDecrypt`-ready for a handle produced by a ~1M-depth chain? We want to report honest end-to-end latency.

## C. ACL & ERC-7984 semantics
7. OZ `ERC7984._update` already does `FHE.allow(transferred, to)`. We then `FHE.allow(transferred, owner)` from the vault. Is a calling contract allowed to grant further ACL on a handle the token created and allowed to it (we get access as `from`)? Any reason to prefer granting on our own pre-transfer handle instead?
8. When the vault's treasury is short, `transferred` is an encrypted 0 but our budget counter already charged the authorized amount (fails closed, saves an `add`). Is there a cheaper standard pattern to reconcile with `transferred` that you recommend?
9. Is `FHE.allowTransient(handle, cUSDC)` + `confidentialTransfer(address, euint64)` the recommended way for a vault to pay out, vs `toExternal(handle)` with empty proof?
10. Owner escalation: we want a backend to decrypt `encFrozen` / `encSoftPaused` for the owner. Is user-side `ACL.delegateForUserDecryption(backend, vault, expiry)` the right tool, and can it be scoped per contract and time-bounded on BSC testnet today?
11. For the selective-disclosure auditor role, is there a way to revoke a granted `FHE.allow` later, or is "grant only future handles" the only option?

## D. Design review (2 min ask)
12. We branch in plaintext only on public data (`vZk` from an O(1) allowlist staticcall, which anyone can replay). On `vZk == false` we latch `encFrozen = asEbool(true)` and skip the transfer. Any objection from a confidentiality-design standpoint?
13. Two `ebool` latches (hard freeze until Passkey, soft pause until epoch rollover) vs one `euint8` counter: does that match your guidance for lowest HCU?
14. Mainnet readiness: anything that will change for BNB mainnet (2027) that we should design for now (config contract, wrapper addresses, relayer billing)?

## E. Live blockers to bring (fill after Phase 1)
- [ ] probe results (`deployments/bsc-testnet-probe.json`)
- [ ] any revert / relayer error text verbatim
- [ ] measured HCU vs analytic table
