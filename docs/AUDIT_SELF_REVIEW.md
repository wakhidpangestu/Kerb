# Kerb self-review (Phase 4)

Scope: the code at commit `e4de5a5` and the live BSC Testnet (chain 97) run of 2026-12-17. Evidence: `deployments/bsc-testnet-proof.json`, `docs/TESTNET_BENCHMARKS.md`, `docs/PHASE3_CHECKPOINT.md`, and the local suite (66/66 passing). This is a self-review by the builder, not a third-party audit.

Deployed: KerbVault `0xcdb052b0ca06154ca71a26837df208ebecff8bcc`, RIP7212PasskeyVerifier `0xed38c8a7b8a01c59de70f095170133e9e8226767`, SaltedVendorGate `0xb7f14c36983e702a3460f3f52f1e15bbd30315af`.

## 1. Phase 3 guards

| # | Guard | Where | Evidence | Verdict |
|---|---|---|---|---|
| G1 | No auto-retry with a fresh `h402` after a tx is sent. A merchant refusal or an unreachable merchant after payment returns `APPROVAL_NEEDED` with the `txHash`. A revert returns `DEFERRED`. A receipt timeout (120 s) returns `APPROVAL_NEEDED` / `TX_UNCONFIRMED`. | `packages/adapter/src/agent.ts` `payB402` | `test/12` "Phase 3 hardening": one invoice issued, vault nonce = 1, exactly 2 fetch calls | PASS |
| G2a | Decrypt handle lookup is case-insensitive (the SDK record keys and the handle hex case may differ). | `packages/adapter/src/crypto.ts` `pickHandle` | `test/10` `pickHandle` cases. Live merchant verify and owner ebool decrypts all `ok:true` in the proof JSON | PASS |
| G2b | Before any payment, `payB402` accepts only http/https, rejects URL credentials, DNS-resolves the host and rejects private, loopback and link-local addresses, and refuses redirects (`redirect: "manual"`). | `packages/adapter/src/urlGuard.ts`, `agent.ts` | `test/10` `assertSafeUrl` / `isPrivateIp`. `test/12`: redirect → `DEFERRED`, nonce 0; private/file/credential URLs → `DEFERRED`, fetch never called | PASS |
| G3 | kerb-mcp loads only `AGENT_PRIVATE_KEY`. At startup it deletes owner, deployer and merchant keys and `OWNER_API_TOKEN` from its env, and it builds no decryptor or permit. | `packages/mcp/src/main.ts` | `test/10` source check. Live proof check: "no owner/deployer/merchant key or decrypt permit handed to the child" (env names only) | PASS |

`KERB_ALLOW_PRIVATE_HOSTS=1` turns G2b's IP check off. It was used only for the demo's 127.0.0.1 merchants and is documented as demo-only.

## 2. MCP surface

- **Exactly 2 live tools:** `kerb_spend_b402` and `kerb_status`. Verified over real stdio on chain 97 (proof check "exactly 2 tools"). `kerb_open_escrow` is **ROADMAP** and is not registered.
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
| Over-limit spend does not settle and hard-freezes the compartment | [0x4d6a…55e3](https://testnet.bscscan.com/tx/0x4d6a4586a121fa5d4fad7beba3aa5e675aec784c4b0110e296495db6fd4155e3) |
| Forged-salt drain does not revert and moves nothing | [0xc356…4b4d](https://testnet.bscscan.com/tx/0xc3568d5998af15c3ccb82de9c50f5505b60072279697b0ddaf0e551b32a74b4d) |
| Compartments are isolated (k2 settles while k1 is frozen) | [0x8522…bdd9](https://testnet.bscscan.com/tx/0x85225cd8e79a8231f445c5083d647ffd102f126e227c90e55df9ad2765a0bdd9) |
| Soft cap pauses without freezing | [0x1d18…b23a](https://testnet.bscscan.com/tx/0x1d18108debcb74251b6be7278a5b8c94967e849a89e2af2ebd148a0c2843b23a) |
| Only the Passkey unfreezes (RIP-7212 `0x100`) | [0x5b83…e7da](https://testnet.bscscan.com/tx/0x5b83d38835f1f4a45d256b01257cce2852fa5f1dec68971b08b2f2091f3fe7da) |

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
