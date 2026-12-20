# Kerb self-review (Phase 4)

Scope: the verified BSC Testnet (chain 97) deployment and proof run of 2026-12-18 (commit `92492fa`), plus the 2026-12-19 `ConfidentialKerbGateway` addition (`14d91cc` / `797af33`) and off-chain audit pass (`0bc69ed`, current baseline `4752ad2`). Evidence: `deployments/bsc-testnet-proof.json`, `deployments/bsc-testnet-smoke.json`, `docs/TESTNET_BENCHMARKS.md`, and the local Hardhat suite (66/66 passing at the 2026-12-18 deployment; 124 passing on current `master`). This is a self-review by the builder, not a third-party audit.

Deployed: KerbVault `0xcdb052b0ca06154ca71a26837df208ebecff8bcc`, RIP7212PasskeyVerifier `0xed38c8a7b8a01c59de70f095170133e9e8226767`, SaltedVendorGate `0xb7f14c36983e702a3460f3f52f1e15bbd30315af`, ConfidentialKerbGateway `0xe32685e3fe64fcafe73da58de81ffe873260d019` (added 2026-12-19).

## 1. Phase 3 guards

| # | Guard | Where | Evidence | Verdict |
|---|---|---|---|---|
| G1 | No auto-retry with a fresh `h402` after a tx is sent. A merchant refusal or an unreachable merchant after payment returns `APPROVAL_NEEDED` with the `txHash`. A revert returns `DEFERRED`. A receipt timeout (120 s) returns `APPROVAL_NEEDED` / `TX_UNCONFIRMED`. | `packages/adapter/src/agent.ts` `payB402` | `test/12` "Phase 3 hardening": one invoice issued, vault nonce = 1, exactly 2 fetch calls | PASS |
| G2a | Decrypt handle lookup is case-insensitive (the SDK record keys and the handle hex case may differ). | `packages/adapter/src/crypto.ts` `pickHandle` | `test/10` `pickHandle` cases. Live merchant verify and owner ebool decrypts all `ok:true` in the proof JSON | PASS |
| G2b | Before any payment, `payB402` accepts only http/https, rejects URL credentials, DNS-resolves the host and rejects private, loopback and link-local addresses, and refuses redirects (`redirect: "manual"`). | `packages/adapter/src/urlGuard.ts`, `agent.ts` | `test/10` `assertSafeUrl` / `isPrivateIp`. `test/12`: redirect → `DEFERRED`, nonce 0; private/file/credential URLs → `DEFERRED`, fetch never called | PASS |
| G3 | kerb-mcp loads only `AGENT_PRIVATE_KEY`. At startup it deletes owner, deployer and merchant keys and `OWNER_API_TOKEN` from its env, and it builds no decryptor or permit. | `packages/mcp/src/main.ts` | `test/10` source check. Live proof check: "no owner/deployer/merchant key or decrypt permit handed to the child" (env names only) | PASS |

`KERB_ALLOW_PRIVATE_HOSTS=1` turns G2b's IP check off. It was used only for the demo's 127.0.0.1 merchants and is documented as demo-only.

## 2. MCP surface

- **2 default live tools:** `kerb_spend_b402` and `kerb_status`. Verified over real stdio on chain 97 (proof check "exactly 2 tools"). Update (2026-12-19): `kerb_open_escrow` is now implemented and registered only when `KERB_ESCROW_GATEWAY` and `KERB_ESCROW_COMPARTMENT` are set (zero-leak tested in `test/11`; adapter path smoke-tested on chain 97 in `deployments/bsc-testnet-smoke.json`).
- **`resource` field:** capped at 8192 UTF-8 bytes, clipped on a code-point boundary. It is described to the model as UNTRUSTED external merchant data and prefixed with a text warning. It carries only the merchant's body, never Kerb errors or policy data.
- **Zero policy leakage:** outputs are strict zod schemas built from whitelisted fields.
  - In `kerb_spend_b402`, any exception or schema failure collapses to `{status: "DEFERRED"}`.
  - In `kerb_status`, any exception collapses to `{active:false, cooldownSec:0, nextNonce:0}`.
  - Caps, budget, spent counter, freeze/pause flags, vendor list and salts are never returned.
  - Evidence: `test/11-mcp-zero-leak`, plus the live check "output has no policy numbers".
- **Residual signal (by design):** each call still tells the agent one status value (paid / needs human / later). This is bounded feedback, not zero bits.

## 3. On-chain checks seen live

| Property | Tx |
|---|---|
| Over-limit spend does not settle and hard-freezes the compartment | [0x1a8c…a288](https://testnet.bscscan.com/tx/0x1a8ca23725d1dffb062689c576dcd425d9ee8ec025e2a04235257c8e3ae5a288) |
| Forged-salt drain does not revert and moves nothing | [0xc1ad…91af](https://testnet.bscscan.com/tx/0xc1ad8356fb3057a33482e4c9a0adeb19ef43e77764f50c95dc1100ba24aa91af) |
| Compartments are isolated (k2 settles while k1 is frozen) | [0xcbb6…343e](https://testnet.bscscan.com/tx/0xcbb6888df2fc9710549291741e1b24b1ff48d9adc19773e7f9dab602110e343e) |
| Soft cap pauses without freezing | [0xf63d…a9c2](https://testnet.bscscan.com/tx/0xf63db534da99bc2413f488390a739dacf8c0deb441c132d15c2f0821f758a9c2) |
| Only the Passkey unfreezes (RIP-7212 `0x100`) | [0xbb0d…37d4](https://testnet.bscscan.com/tx/0xbb0dc429bfcb9f277652d3c9424cb618cfbaad9ba4263c856345bfe9eaf237d4) |

## 4. Honest limits and open findings

| ID | Finding | Severity | Status |
|---|---|---|---|
| L1 | **Cold start:** the first FHE encrypt in a fresh process took ~178.6 s (public key download); the second took 4.2 s. MCP clients time out at 60 s. | UX / availability | Mitigated: kerb-mcp starts an encrypt-only warm-up (no tx) after connect. `KERB_SKIP_WARMUP=1` disables it. Not eliminated. |
| L2 | **HCU is not reported** per tx by `@zama-fhe/sdk` or the relayer. Benchmarks show the FHE executor log count (27 per spend) as an op count, not HCU. ~1.54M HCU is an analytic estimate only. | Reporting | Open; asked at office hours. |
| L3 | **Gas side channel:** the frozen spend (1,171,778) and the settled spend (1,169,766) differ by ~2,012 gas, which is observable on chain. The vendor-gate-false path (185,310) is far cheaper, but that branch is plaintext and public by design. | Low (confidentiality) | Open; asked at office hours. |
| L4 | **Earlier partial runs:** two earlier demo attempts ran against the same deployment and left real txs on chain 97. The first stopped at the MCP 60 s timeout; the second hit ECONNRESET during the key download. | Data hygiene | Disclosed in TESTNET_BENCHMARKS. Proof files come only from the third, complete run. |
| L5 | The Passkey in the live run was a software P-256 key producing real WebAuthn assertions, not a hardware authenticator. | Demo fidelity | ROADMAP |
| L6 | The agent key and vendor salts sit in the kerb-mcp process. Full OS access to that process exposes them. | Trust boundary | Documented: run kerb-mcp outside the agent sandbox. The agent key holds gas only and cannot change policy. |
| L7 | `packages/api` (owner watcher) holds the owner-viewer key. | Trust boundary | Documented as an owner self-hosted service behind `OWNER_API_TOKEN`. |

No secret was printed or committed: `.env*` and `.kerb/` are gitignored, and the only env file in git is `.env.example`.

## 5. BscScan compiler warnings (solc 0.8.27)

BscScan lists 10 known Solidity bugs for `v0.8.27+commit.40a35a09` on all three contracts (the popup shows one of them, `YulOptimizerKnowledgeBaseStaleBookkeeping`, with a blank name). BscScan shows every bug of the version and does not check whether a contract can trigger it. Source: the official `docs/bugs.json` and `docs/bugs_by_version.json` in the ethereum/solidity repo (checked 2026-12-18).

Build settings: `viaIR: true`, optimizer on (800 runs, so the Yul optimizer runs), ABI coder v2, `evmVersion: cancun`. Scope: the 31 non-test sources compiled into the three contracts, including `@fhevm/solidity@0.14.9`, `@openzeppelin/confidential-contracts@0.5.3` and `@openzeppelin/contracts@5.6.1`.

| # | Bug (severity, fixed in) | Trigger | Kerb | Verdict |
|---|---|---|---|---|
| 1 | UnusedStoreEliminatorStaleOverlap (low, 0.9.1) | Yul optimizer; offsets from a reassigned or loop-declared variable, in practice a storage array indexed by a variable changed in a branch, or inline assembly | No storage arrays in Kerb code. Library inline assembly exists (FHE/Impl, OZ P256/WebAuthn/Strings). Not fixed in any 0.8.x release, so no compiler switch removes it. | Not excluded by static check; mitigated by 66/66 tests and 16/16 live checks on the exact deployed bytecode |
| 2 | ABIDecodeStaticArrayMemoryAliasing (very low, 0.9.0) | ABI coder v1 and legacy pipeline | ABI coder v2, viaIR | Not applicable |
| 3 | OverlappingRecursiveStorageStructCopyCorruption (medium, 0.8.39) | Legacy pipeline | viaIR | Not applicable |
| 4 | OverlappingRecursiveStorageStructCopyCorruptionViaIR (medium, 0.8.39) | Struct that contains a dynamic array of its own type, copied into itself | AST scan: no recursive struct in any source | Not applicable |
| 5 | YulOptimizerKnowledgeBaseStaleBookkeeping (low, 0.8.38) | Optimized IR, specific code shapes | 0.8.39 output is semantically identical (see below) | Not triggered |
| 6 | MisorderedNamedParametersInRequireWithCustomErrors (very low, 0.8.37) | `require(cond, Err({b: .., a: ..}))` via IR | 14 `require(cond, Err(...))` calls (all in OZ ERC7984), none with named parameters | Not applicable |
| 7 | MemoryByteArrayElementDeleteClearsWholeWord (low/medium, 0.8.37) | Legacy pipeline; `delete b[i]` on `bytes memory` | viaIR; no `delete` anywhere | Not applicable |
| 8 | SpillSlotCollisionAcrossMutualRecursion (low/medium, 0.8.37) | viaIR + a cycle of mutually recursive functions | Call graph of 1,278 functions (3,022 call edges, overrides resolved): no recursion | Not applicable |
| 9 | UnsoundSpillInMutualRecursion (medium, 0.8.36) | viaIR + intersecting recursive cycles | No recursion (same call graph) | Not applicable |
| 10 | LostStorageArrayWriteOnSlotOverflow (low, 0.8.32) | Clearing/copying a storage array that straddles slot 2^256 | No storage arrays, no `delete`/`push`/`pop` in any source | Not applicable |

**Differential check with solc 0.8.39** (latest 0.8.x, fixes bugs 3 to 10). The same sources and settings compiled with 0.8.39 pass 66/66 tests. The runtime code of all three contracts is identical to the deployed 0.8.27 code except one equivalent dispatcher rewrite (`iszero(lt(calldatasize(), 4))` became `gt(calldatasize(), 3)`, one byte shorter) and the jump offsets that shift by that byte. Constructor code is opcode-identical apart from offsets and lengths. So none of the bugs fixed between 0.8.27 and 0.8.39 changed the code Kerb runs.

**Can the warning be removed?** No. 0.8.39 still lists 2 bugs (1 and 2), and 0.9.0 still lists bug 1 and is a breaking release that `pragma ^0.8.24` / `^0.8.27` in `@fhevm/solidity` and OZ do not accept. A redeploy with 0.8.39 would only shorten the list from 10 to 2, with semantically identical bytecode.

**Decision:** keep the verified 2026-12-18 deployment. No redeploy for compiler warnings.

## 6. Audit pass 2026-12-19: findings and fixes (off-chain)

A read-only review of master `797af33`, then fixes landed in `0bc69ed` (from branch `audit/2026-12-19-fixes`). Contracts were reviewed and not changed: no redeploy, no ABI change. The local Hardhat suite stands at 124 passing (mock FHEVM, no network).

| ID | Finding | Severity | Fix | Test |
|---|---|---|---|---|
| H1 | SSRF guard bypass: WHATWG URL rewrites `[::ffff:127.0.0.1]` to `[::ffff:7f00:1]`, which the old IPv6 check read as public. Loopback, private and metadata hosts (and NAT64 / IPv4-compatible forms) passed, and a 200 body went back to the LLM as `resource`. | High | `urlGuard.ts`: full IPv6 parse; embedded IPv4 checked for `::ffff:0:0/96`, `64:ff9b::/96`, `2002::/16`; `::/96`, ULA, link/site-local, multicast, `2001::/23`, `2001:db8::/32` refused; malformed input fails closed; extra reserved IPv4 ranges | `test/10` |
| M1 | Owner API returned decrypted merchant/auditor amounts on `GET /api/acl/:k?role=merchant\|auditor` without a token; no Host check, so a DNS-rebinding page could read it | Medium | Amounts decrypted only with `OWNER_API_TOKEN` (else `null`); any Host other than 127.0.0.1 / localhost / [::1] (or `KERB_API_ALLOWED_HOSTS`) gets 421 | `test/12`, `test/13` |
| M2 | DNS rebinding: the host was resolved once by `assertSafeUrl` and again by `fetch` (including the post-payment request) | Medium | Merchant fetches go through an undici `Agent` whose connect `lookup` re-resolves and refuses if any address is private | `test/10` |
| M3 | An invoice from any site could name an allowlisted vendor; the agent paid that vendor for a resource the site never delivers | Medium | Optional `origins` per vendor book entry; off-origin invoice → `APPROVAL_NEEDED` (`VENDOR_ORIGIN_MISMATCH`) before any tx; `enterprise` profile requires `origins` on every entry | `test/10`, `test/12`, `test/15` |
| M4 | The deployed verifier pins rpId `localhost` / origin `http://localhost:5173` (demo). Any page served from that origin could request an assertion. | Medium (deployment) | No on-chain change. **Production must deploy `RIP7212PasskeyVerifier` with a real HTTPS rpId/origin** (`KERB_RP_ID`, `KERB_ORIGIN`, read by `scripts/lib/live.ts` for `deploy:testnet`) and register a hardware authenticator. | n/a |
| L1 | Post-payment confirmation went to `origin+pathname`, dropping the query string | Low | Both requests use the exact checked URL | `test/12` |
| L2 | No timeout or body cap on merchant requests | Low | 30 s `AbortSignal.timeout`; invoice read capped at 16 KiB, resource at 8 KiB+4 bytes | suite |
| L3 | A local store write error after a broadcast surfaced as `DEFERRED`, so the LLM could retry and pay twice | Low | Spend log and price-guard writes are logged, never change the outcome | suite |
| L4 | `KerbApi.sync` advanced `nextBlock` before handling the logs; a mid-loop error dropped events and escalations | Low | Advance after the loop; skip already-seen log ids; escalation check before marking handled | suite |
| L5 | Escalation webhook was unsigned | Low | `ESCALATION_WEBHOOK_SECRET` adds `x-kerb-timestamp` and `x-kerb-signature: sha256=HMAC(secret, ts + "." + body)`; no redirects, 5 s timeout | `test/13` |
| L6 | kerb-mcp logged raw error messages, which can contain an RPC or paymaster URL with an API key | Low | `redactUrls()` keeps the origin only | `test/15` |
| L7 | Demo merchant: two concurrent redemptions of one invoice could both pass verify | Low (demo) | Pending lock per invoice (409 while verifying), cleared if verify fails | `test/13` |

Still open: G2b's guard is skipped entirely with `KERB_ALLOW_PRIVATE_HOSTS=1` (demo only, refused by `enterprise`). The gas side channel (L3 in §4) is unchanged.
