# Zama Developer Office Hours — Kerb questions

Session: Tue 2026-12-22, 10:00 UTC (17:00 WIB) — https://luma.com/zama-bnb-workshop
Project: Kerb, out-of-band spending firewall for AI agents on BSC Testnet (97). `KerbVault` holds official `cUSDCMock` (`0xbD87…9e78`), keeps per-agent caps encrypted (`euint64`), settles with `FHE.select` + `confidentialTransfer`.
Stack (installed, verified): `@fhevm/solidity 0.14.9`, `@openzeppelin/confidential-contracts 0.5.3`, `@zama-fhe/sdk 3.9.2`, `@fhevm/hardhat-plugin-v3 0.14.2`.

> Status (live, redeployed 2026-12-18): deployed on chain 97 (KerbVault `0xcdb052b0ca06154ca71a26837df208ebecff8bcc`), before/after demo 16/16 checks, `spend` ~1.17M gas, warm end-to-end 13.5–17.0 s. HCU per tx: **not reported** by SDK/relayer; ~1.54M is analytic only. Source: `docs/TESTNET_BENCHMARKS.md`.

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

## E. Empirical gaps from the live run (ask first, top 3)
15. **Per-tx HCU reporting.** After a tx we see 27 FHE executor logs on `spend`, but neither `@zama-fhe/sdk` 3.9.2 nor the relayer returns an HCU figure. Is there an API, event or relayer endpoint that reports consumed HCU (and depth) per tx on BSC testnet? If not, what is the recommended way to measure it so we can report a real number instead of the analytic ~1.54M?
16. **First-encrypt cold start (~178.6 s).** A fresh process's first `sdk.encrypt` took 178.6 s on chain 97 (second: 4.2 s), which breaks MCP clients' 60 s tool timeout. One run also hit ECONNRESET during that download. Can the FHE public key / CRS be cached on disk across processes with `@zama-fhe/sdk` (a storage adapter instead of `memoryStorage`?), pre-fetched from a CDN, or reduced? Is there a smaller key for `euint64`-only inputs?
17. **Small-delta gas symmetry.** On chain, the frozen `spend` uses 1,171,778 gas and the settled one 1,169,766 (~2,012 gas delta; the cleartext mock showed ~80k). What causes the remaining ~2,012 (zero vs nonzero SSTORE of result handles, ACL entries)? Is there a recommended pattern to make the outcomes gas-identical, and is a ~2,012 gas delta considered acceptable leakage in Zama's threat model?
18. **Decrypt readiness.** Merchant `userDecrypt` after the receipt took 2.9–5.8 s and sometimes needed a second attempt. Is there a signal (event or relayer status) for "ciphertext ready to decrypt", so clients can avoid polling with backoff?

Evidence to show: `deployments/bsc-testnet-proof.json`, `deployments/bsc-testnet-probe.json` (HCULimit caps 20M / 5M read live), tx links in `README.md`.
