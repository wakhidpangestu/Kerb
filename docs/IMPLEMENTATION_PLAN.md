# Kerb — Implementation Plan (Phase 0)

Status: **Phase 0 complete, waiting for `PROCEED TO PHASE 1`.** No production contract has been written.
Date: 2026-12-17. Target: BNB Privacy Hackathon, Zama track, BSC Testnet (chain 97). Deadline 2027-01-15 23:59 UTC.

Every fact below is tagged:
- **VERIFIED** — read from an installed package, the Zama protocol registry, or an official docs page today.
- **ANALYTIC** — computed from the published HCU table, not measured. Must be replaced by Chain 97 numbers.
- **PENDING-LIVE** — needs a live Chain 97 RPC call that this build environment could not make (see §2.3).
- **ROADMAP** — not built in this sprint.

---

## 1. Tooling & skill inventory

### 1.1 Environment (VERIFIED, `uname`/`--version`)
| Tool | Version | Notes |
|---|---|---|
| OS | Linux x86_64 | cloud container |
| Node.js | 22.23.5 | |
| npm / pnpm | 10.9.9 / 10.28.0 | npm workspaces chosen (one less tool) |
| git / gh | 2.43.0 / 2.89.0 | no GitHub repo attached yet |
| Python | 3.13.18 | |
| jq | 1.7 | |
| TypeScript (global) | 6.0.2 | |
| Foundry (`forge`/`cast`/`anvil`) | **not installed** | not needed: Hardhat 3 path chosen (§3) |
| Slither | **not installed** | Phase 4: `pip install slither-analyzer` in a venv (PyPI, official) |
| solhint | not installed | Phase 1 devDependency |

### 1.2 Skills
| Skill | Source | Status |
|---|---|---|
| `zama-protocol`, `zama-solidity`, `zama-typescript` | `github.com/zama-ai/skills` @ `7a33f58` (2026-12-15) | **Installed project-scoped** into `.claude/skills/`. Inspected first: markdown only; the repo's `scripts/` are maintainer tooling (Codex/Cursor generators, a skill scanner) and were **not executed**. |
| Built-in `code-review`, `security-review`, `simplify` | Claude Code | Planned for Phase 4 self-audit |
| `pdf` | Claude Code | used to read the paper (`pdftotext`) |
| Other synced skills (docx, pptx, widgets…) | account | not relevant, skipped |

Skills invoked in Phase 0: `zama-protocol` (+ `references/addresses.md`, `concepts.md`), `zama-solidity` (+ `erc7984.md`, `fhe-advanced.md`, `setups/hardhat.md`), `zama-typescript`.

### 1.3 Packages verified (installed in this repo, `npm ls`)
| Package | Version | How verified |
|---|---|---|
| `@fhevm/solidity` | **0.14.9** (npm tag `next`; `latest` still points at 0.13.4 — do not `npm i` without a version) | installed, `lib/FHE.sol` read |
| `@openzeppelin/confidential-contracts` | **0.5.3** (latest, also `main` on GitHub 2026-12-16) | installed |
| `@openzeppelin/contracts` | 5.6.1 | installed, `WebAuthn.sol` + `P256.sol` read |
| `@zama-fhe/sdk` | 3.9.2 | installed, `chains` preset read from `dist` |
| `@fhevm/hardhat-plugin-v3` | 0.14.2 | `npm view` peers: `hardhat ^3`, `viem ^2.55.19`, `@fhevm/sdk ^0.14.9` |
| `hardhat` | 3.25.0 | npm |
| `@modelcontextprotocol/sdk` | 1.32.2 | npm (Phase 2) |
| `zod` | 4.6.7 | npm (Phase 2) |
| `viem` | 2.58.14 | npm |

**Gotcha found (VERIFIED):** `@openzeppelin/confidential-contracts@0.5.3` declares peer `@fhevm/solidity@0.11.1`, so a plain install fails with `ERESOLVE`. Fix per `zama-solidity` skill (no `--legacy-peer-deps`):
```json
"overrides": { "@openzeppelin/confidential-contracts": { "@fhevm/solidity": "$@fhevm/solidity" } }
```
Applied in `package.json`; install is clean (0 vulnerabilities). Compatibility of OZ 0.5.3 source with FHE 0.14.9 is checked at first compile (Phase 1). Question for office hours (Q1).

---

## 2. Live verification

### 2.1 Chain 97 protocol addresses (VERIFIED: registry ↔ library ↔ SDK all agree)
Source: `raw.githubusercontent.com/zama-ai/protocol-registry/main/testnet.json`, `@fhevm/solidity/config/ZamaConfig.sol::_getBscTestnetConfig`, `@zama-fhe/sdk` `bscTestnet` preset.

| Contract | Address |
|---|---|
| FHEVM ACL | `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36` |
| FHEVM Executor (coprocessor) | `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08` |
| KMS Verifier | `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB` |
| Input Verifier | `0xDd378841F0125656b97818d9d371e1027Df4c424` |
| HCU Limit | `0x7bDfa66E82659de3e47C6bc69E97B82f7142441E` |
| Protocol Config | `0xC320dd3d4e15D8E4c20dff42fE09Aa936A88b3ED` |
| Wrappers Registry | `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` |
| **cUSDCMock** ("Confidential USDC (Mock)", `confidential_wrapper`, deployed block 143691546) | `0xbD875FBC6048461f703691793049Da082CeF9e78` ✅ matches brief |
| **USDCMock** (underlying ERC-20) | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` ✅ matches brief (checksum differs only in case) |
| Owner of protocol on BSC testnet | Aragon DAO `0xE3c1b892FfC56d7653c7F9c76Bc2D91AEe768d17` |

SDK preset `bscTestnet` (VERIFIED from `dist`): `id: 97`, `gatewayChainId: 10901`, `relayerUrl: https://relayer.testnet.zama.org`, default RPC `https://bsc-testnet.bnbchain.org`, decryption verifier `0x5D8BD78e…7478`, input-verification verifier `0x483b9dE0…D955` (both on Gateway chain 10901).

`CallerNotAllowlisted`: the string does not appear anywhere in `@zama-fhe/sdk@3.9.2` `dist`, and no docs hit was found. Whether the relayer/ACL requires contract allowlisting on BSC testnet is **unknown** → office hours Q3, and the Phase 1 probe deploys a 1-op canary contract first to find out in minutes.

### 2.2 RIP-7212 / `0x0100`
- BNB Chain docs (Haber hardfork) state a secp256r1 precompile at **`0x100`**, activated on **testnet 2024-05-29 06:07 UTC**, mainnet 2024-06-20 (BEP-381). Source: https://docs.bnbchain.org/announce/haber-bsc/ — VERIFIED from docs, **PENDING-LIVE** on-chain.
- OpenZeppelin `P256.verify` already calls `0x100` and falls back to pure Solidity if the precompile returns nothing (`_tryVerifyNative` → `verifySolidity`). So the fallback the brief asks for **is the same audited library**, no second implementation.
- Gas per call: not stated in BNB docs. Measured in Phase 1 (both `verifyNative` and `verifySolidity`, so the delta is real).

### 2.3 Blocker: no live RPC from this build environment
The container's egress proxy refuses `bsc-testnet.bnbchain.org`, `data-seed-prebsc-1-s1.bnbchain.org`, `bsc-testnet-rpc.publicnode.com`, and **`relayer.testnet.zama.org`** (HTTP 403, host not in allowlist). testnet.bscscan.com is behind a Cloudflare bot check (not bypassed). Therefore these are **PENDING-LIVE** and run first in Phase 1 by `scripts/probe-testnet.ts`:

1. `eth_chainId == 0x61`.
2. `eth_getCode` non-empty for cUSDCMock, USDCMock, ACL, Executor, HCULimit.
3. cUSDCMock: `name/symbol/decimals`, `underlying()`, `rate()`, ERC-165 for IERC7984; confirm the `confidentialTransfer(address,bytes32)` handle overload and `setOperator(address,uint48)` selectors exist in bytecode.
4. HCULimit getters: `getMaxHCUPerTx()`, `getMaxHCUDepthPerTx()`, `getGlobalHCUCapPerBlock()` (docs default 20,000,000 / 5,000,000; governance can change them).
5. `0x100` probe: `eth_call` with the RIP-7212 test vector (valid → `0x…01`, 32 bytes) and a mutated vector (→ empty). Plus `eth_estimateGas` for both.
6. Write everything to `deployments/bsc-testnet-probe.json` with block number and timestamp.

Needed from you (one of): allow `bsc-testnet.bnbchain.org` + `relayer.testnet.zama.org` in this environment's network settings, **or** run Phases 1–4 on your machine via Remote Control.

---

## 3. Stack decision
- **Hardhat 3 + `@fhevm/hardhat-plugin-v3@0.14.2` + viem**, scaffolded from `zama-ai/fhevm-hardhat-template` (updated 2026-12-16, already pins `@fhevm/solidity ^0.14.9`, `hardhat ^3.20`, `viem 2.55.19`). Reason: one language (TS) for contracts tests, adapter, MCP and API; Foundry is not installed and adds a second toolchain for a solo 3-day sprint.
- Compiler: `0.8.27` (OZ confidential requires `^0.8.27`), `evmVersion: cancun`, optimizer 800 runs.
- Mock-mode tests prove logic + ACL only (the skill is explicit: mocks compute in cleartext, say nothing about HCU latency). All performance numbers come from Chain 97.

## 4. Folder layout
```
kerb/
├─ contracts/
│  ├─ KerbVault.sol
│  ├─ interfaces/{IVendorGate,IPasskeyVerifier}.sol
│  ├─ gates/SaltedVendorGate.sol
│  ├─ auth/RIP7212PasskeyVerifier.sol      # wraps OZ WebAuthn + rpIdHash check
│  └─ test/{CanaryFHE,MaliciousGate,ReentrantReceiver}.sol   # test-only
├─ test/  (KerbVault.*.test.ts, gate, passkey, invariants)
├─ packages/
│  ├─ adapter/   @kerb/bnb-adapter
│  ├─ mcp/       kerb-mcp (+ README with tested client config)
│  └─ api/       SSE trace + ACL perspective inspector
├─ scripts/ probe-testnet.ts, deploy-bsc-testnet.ts, demo-unprotected-vs-kerb.ts, bench.ts
├─ deployments/ bsc-testnet.json, bsc-testnet-probe.json, bsc-testnet-proof.json
├─ docs/  IMPLEMENTATION_PLAN, TESTNET_BENCHMARKS, AUDIT_SELF_REVIEW, ZAMA_OFFICE_HOURS_QUESTIONS,
│         FRONTEND_HANDOFF, PAPER_REVISION_CHECKLIST
├─ .claude/skills/ (zama skills, project-scoped)
├─ .github/workflows/ci.yml
└─ .env.example
```

## 5. Verified API surface used (from installed sources)
`@fhevm/solidity@0.14.9 lib/FHE.sol`:
- `fromExternal(externalEuint64, bytes) → euint64` (L7182). **Since v0.14 it no longer grants the caller transient access** (skill note).
- `le/ge/gt(euint64, euint64|uint64) → ebool`; `and/or(ebool, ebool|bool)`; `not(ebool)`; `select(ebool, euint64, euint64)`, `select(ebool, ebool, ebool)`; `asEuint64(uint64)`, `asEbool(bool)`; `isInitialized`.
- `allow`, `allowThis`, `allowTransient`, `isSenderAllowed`, `makePubliclyDecryptable` for `euint64`/`ebool` (L7933–7967). We never call `makePubliclyDecryptable`.
- Config: `abstract contract ZamaBscConfig` (constructor calls `FHE.setCoprocessor(ZamaConfig.getBscCoprocessorConfig())`, covers 56 and 97).

`@openzeppelin/confidential-contracts@0.5.3`:
- `FHESafeMath.tryAdd(euint64,euint64) → (ebool success, euint64 res)` = `add` + `ge` + `select` (res = 0 on overflow).
- `IERC7984.confidentialTransfer(address to, euint64 amount) returns (euint64 transferred)` (handle overload) and `confidentialTransferFrom(address from, address to, externalEuint64, bytes) returns (euint64)`; `setOperator(address, uint48 until)`.
- **ERC7984 `_update` itself calls `FHE.allow(transferred, from)` and `FHE.allow(transferred, to)`.** So the merchant automatically gets ACL on the *transferred* handle from the token; Kerb does not need to (and should not) grant the merchant the pre-transfer amount.

`@openzeppelin/contracts@5.6.1 utils/cryptography/WebAuthn.sol`:
- `struct WebAuthnAuth { bytes32 r; bytes32 s; uint256 challengeIndex; uint256 typeIndex; bytes authenticatorData; string clientDataJSON; }`
- `verify(bytes challenge, WebAuthnAuth auth, bytes32 qx, bytes32 qy, bool requireUV)`: checks `type == "webauthn.get"`, base64url challenge match, P-256 signature (0x100 then Solidity fallback, low-s enforced), **UP**, optional **UV**, BE/BS consistency.
- **Gap (VERIFIED by reading the source): it does not check `rpIdHash` (authData[0:32]) nor `origin`.** Our wrapper adds `bytes32(authenticatorData[0:32]) == expectedRpIdHash` (stored at deploy). The brief's test matrix wants "wrong origin fails": the wrapper adds an `originIndex` check in the same style OZ uses for `typeIndex` (exact `"origin":"<expected>"` substring at a caller-given index, expected origin hash stored at deploy). This is a bounded substring compare, not a JSON parser.

## 6. Contract design

### 6.1 Ownership model (decision)
One `KerbVault` per human principal, many compartments `k`.
- `ownerViewer` (EOA): only role that gets `FHE.allow` on policy/state handles, i.e. the human can decrypt their own caps and spend. **Cannot change policy.**
- `passkey (qx, qy)` + `rpIdHash`: only authority for `configureSession`, `unfreezeSession`, `emergencyPause/Unpause`, `grantAuditorAccess`, `rotatePasskey`. Any address may *submit* a Passkey-authorized call (relay-friendly); authority is the signature, not `msg.sender`.
- `agentSigner` per compartment: the only `msg.sender` allowed to call `spend(k, …)`. Holds gas BNB only, never treasury, never any ACL.

Passkey challenge = `keccak256(abi.encode("KERB_ADMIN_V1", block.chainid, address(this), selector, adminNonce, keccak256(params)))`, passed to OZ `verify` with `requireUV = true` (enforces UP=1 ∧ UV=1, i.e. the brief's `(flags & 0x05) == 0x05`). `params` includes the encrypted input handles, so an agent cannot swap ciphertexts under a valid signature. `adminNonce++` on success.

### 6.2 Storage per compartment
Plaintext (public by construction): `agentSigner, vendorGate, vendorPolicyRoot, windowStart, epochDuration = 86400, lastTxAt, minCooldownSec, nonce, active, auditor`.
Encrypted: `encMaxPerTx (euint64)`, `encDailyBudget (euint64)`, `encSpentInWindow (euint64)`, `encFrozen (ebool)`, `encSoftPaused (ebool)`.
Global: `emergencyPaused (bool)`, `adminNonce`, `usedChallengeHashes[keccak256(abi.encode(k, h402))]`.

**`ebool` pair vs `euint8` counter (Patch 1 question):** two `ebool`s win. Latching costs one `or` (~24k HCU) each; an `euint8` counter needs `add` + `ge` per update (~250k+) and its value leaks more structure. Rollover clears only `encSoftPaused` by trivial re-encryption (32 HCU), which a combined counter cannot do without extra `select`s.

### 6.3 `spend(k, SpendIntent intent, externalEuint64 encAmt, bytes inputProof, bytes vendorProof)`
`SpendIntent { address recipient; uint32 catId; bytes32 h402; uint64 deadline; uint64 nonce; }`

Layer 3, plaintext fast-fail (reverts are fine: every input here is already public):
`!emergencyPaused`, `active`, `msg.sender == agentSigner`, `block.timestamp <= deadline`, `intent.nonce == nonce`, cooldown `block.timestamp >= lastTxAt + minCooldownSec`, `!usedChallengeHashes[keccak256(abi.encode(k, h402))]`. `nonReentrant`.

Epoch rollover (Patch 3): if `block.timestamp >= windowStart + epochDuration` → `windowStart = block.timestamp - ((block.timestamp - windowStart) % epochDuration)`, `encSpentInWindow = asEuint64(0)`, `encSoftPaused = asEbool(false)`, re-`allowThis` + `allow(ownerViewer)`. **Never touches `encFrozen`.**

Vendor gate (Patch 2): `staticcall{gas: GATE_GAS}(abi.encodeCall(IVendorGate.verifyVendor, (k, recipient, catId, vendorPolicyRoot, vendorProof)))`; `vZk = ok && ret.length == 32 && abi.decode(ret,(uint256)) == 1`. Revert, out-of-gas, short or non-canonical return → `vZk = false`. **`vZk` is public** (anyone can replay the staticcall), so branching on it in plaintext leaks nothing new:
- `vZk == false` → `encFrozen = asEbool(true)` (hard violation, 32 HCU), state committed, **no transfer**, emit `SpendSettled(k, recipient, h402, ZERO_HANDLE)`, no revert (no free revert probe).
- `vZk == true` → encrypted path:

```
amt        = FHE.fromExternal(encAmt, inputProof)
withinTx   = le(amt, encMaxPerTx)
(addOk, s1)= FHESafeMath.tryAdd(encSpentInWindow, amt)
withinDay  = and(addOk, le(s1, encDailyBudget))
live       = and(not(encFrozen), not(encSoftPaused))
ok         = and(live, and(withinTx, withinDay))
encFrozen      = or(encFrozen, not(withinTx))                  // hard: > L_tx → latch until Passkey
encSoftPaused  = or(encSoftPaused, and(withinTx, not(withinDay))) // soft: epoch-only pause
encSpentInWindow = select(ok, s1, encSpentInWindow)
aReq       = select(ok, amt, asEuint64(0))
allowTransient(aReq, cUSDC); transferred = cUSDC.confidentialTransfer(recipient, aReq)
allow(transferred, ownerViewer); if auditor: allow(transferred, auditor)   // token already allowed recipient
allowThis + allow(ownerViewer) on every stored handle; NEVER allow(agentSigner)
emit SpendSettled(k, recipient, h402, transferred)               // handle only, no verdict
```
Accounting choice: `encSpentInWindow` counts the **authorized** amount, not `transferred`. If the shared treasury is short, the epoch budget is still consumed (fails closed, saves one `add` ≈162k HCU). Documented trade-off; office hours Q5.

**Leakage, honestly:** the merchant (recipient) can always decrypt `transferred`, so it learns 1 bit per spend (paid / not paid). With Patch 1, a benign soft-cap hit pauses the rest of the epoch, so a colluding whitelisted merchant gets **at most one failed probe of `L_day − S_k` per compartment per epoch**, plus whatever successful (capital-spending) probes reveal. A hard violation freezes until Passkey, so `L_tx` probing is bounded by human unfreezes. Patch 1 UX trade-off: after a soft hit, even a small legitimate spend in the same epoch is blocked until rollover or Passkey unfreeze.

### 6.4 Other functions
- `depositTreasury(externalEuint64 encAmt, bytes proof)`: `amt = fromExternal`; `allowTransient(amt, cUSDC)`; `transferred = cUSDC.confidentialTransferFrom(msg.sender, address(this), amt)`; `encTreasury = add(encTreasury, transferred)` (Patch 7, tracks actual). Pre-req: depositor called `cUSDC.setOperator(vault, until)`. Optional `encTreasury` is informational only (real balance = `confidentialBalanceOf(vault)`); keep or drop after HCU measurement.
- `configureSession(k, agentSigner, vendorGate, vendorPolicyRoot, minCooldownSec, extMaxPerTx, extDailyBudget, proof, PasskeyAuth)`.
- `unfreezeSession(k, PasskeyAuth)`: `encFrozen = asEbool(false)`, `encSoftPaused = asEbool(false)`, re-ACL.
- `emergencyPause()/emergencyUnpause()` (Passkey): plaintext global flag, checked first in Layer 3.
- `grantAuditorAccess(k, auditor, PasskeyAuth)`: **scope = future `transferred` handles of compartment k only.** No policy caps, no `encSpentInWindow`. One slot; `address(0)` revokes for future spends (ACL grants already made cannot be revoked — documented).
- `getPolicyHandles(k)` view: returns the five `bytes32` handles only.
- Events carry handles + public metadata only.

### 6.5 `SaltedVendorGate` (IVendorGate)
`commit = keccak256(abi.encode(k, recipient, catId, salt))`, `mapping(bytes32 policyRoot => mapping(bytes32 commit => bool))`, `vendorProof = abi.encode(bytes32 salt)`. O(1), 0 FHE ops. Commitments are written by `configureSession` callers through a Passkey-authorized `setVendorCommitments` (or by the vault owner at gate deploy — decide in Phase 1, Passkey path preferred). Hidden: unqueried vendors and their salts (salt ≥ 128-bit entropy). Public once used: recipient, catId, salt of that vendor, `vZk`.

### 6.6 Patch status
| Patch | Where | Status |
|---|---|---|
| 1 Soft-cap epoch pause / hard freeze | §6.3 | designed |
| 2 Non-reverting gate | §6.3, §6.5 | designed |
| 3 Fixed-epoch window, `2·L_day` boundary note | §6.3 + NatSpec | designed |
| 4 `A_mem` vs LLM context boundary | adapter + docs | designed (§7) |
| 5 OZ WebAuthn + live `0x100` | §2.2, §6.1 | library VERIFIED, live PENDING |
| 6 Deterministic price guard | adapter (§7) | designed |
| 7 `actualTransferred` + ACL hygiene | §6.3/6.4 | designed |
| 8 Paper reframing & citations | `docs/PAPER_REVISION_CHECKLIST.md` (Phase 4) | shrink 18 → 8–10 pages + citation status table; the Patch 8 bullet itself was cut off after "8–10 pages", remaining sub-items to confirm |

## 7. Off-chain packages
**`@kerb/bnb-adapter`**: `@zama-fhe/sdk` (`bscTestnet` preset) encryption bound to `(vault, agentSigner)`; per-wallet serialized nonce queue; price guard `price <= maxExpectedPrice && (lastAccepted == null || price*10000 <= lastAccepted*(10000+maxPriceJumpBps))` per endpoint (no MAD, fixed prices pass); merchant-side verifier helper (`userDecrypt(transferred) >= invoicePrice`, merchant's own key); JSON store with a schema that rejects keys named `*key*|*secret*|*salt*` from being serialized to disk except the encrypted vendor-salt file.
**`kerb-mcp`** (3 tools, Zod output schemas, `.strict()`): `kerb_spend_b402 → {status, txHash?, reqId?}`, `kerb_status → {active, cooldownSec, nextNonce}`, `kerb_open_escrow` → **recommend CORE_EXT**: built only if Days 1–2 are green, otherwise the tool is absent (not faked). A CI test asserts no tool output contains numeric policy fields. Claim wording: "no raw policy parameters or balances enter LLM context; outcome feedback is bounded to one status value per call" (not "0 bits").
How does the agent side learn SETTLED vs APPROVAL_NEEDED without ACL? From the merchant's HTTP response after it verifies `transferred` (merchant has ACL from the token). The owner-side API watcher (holds the **owner's** decrypt permit, never the agent's) decrypts `encFrozen`/`encSoftPaused` after each `SpendSettled` and fires the escalation webhook. Trust note: that permit lives in the API process, documented in AUDIT_SELF_REVIEW.
**`packages/api`**: tx reader + SSE trace (real hash, block, `gasUsed`), ACL perspective endpoint (`public|owner|merchant|auditor`: raw handles for unauthorized roles, `userDecrypt` only with that role's own permit), escalation webhook.

## 8. HCU budget (ANALYTIC — from docs HCU table, euint64 non-scalar)
| Step | Ops | HCU |
|---|---|---|
| `le(amt, maxPerTx)` | le | 149,000 |
| `tryAdd` | add + ge + select | 369,000 |
| `le(s1, dailyBudget)` | le | 149,000 |
| ebool logic | 2×not + ~5×and + 2×or | ~173,000 |
| `select` spent, `select` aReq | 2×select | 110,000 |
| trivial encrypts | asEuint64/asEbool | ~100 |
| **Kerb subtotal** | | **~951,000** |
| cUSDCMock `confidentialTransfer` (OZ `_update`: tryDecrease = ge+sub+select, select, add) | | ~586,000 |
| **Total `spend`** | | **≈1.54M of 20M per-tx cap (~8%)** |
| Longest dependent chain (tryAdd → le → and → and → select → transfer chain) | | **≈1.07M of 5M depth cap (~21%)** |
`fromExternal` input verification cost is not in the table; measured live. Limits themselves are read from HCULimit `0x7bDf…441E` in the probe. These numbers go in no doc or slide until replaced by measured ones.

## 9. Test matrix (Phase 1–2, mock mode + Chain 97 replay)
| # | Case | Expect |
|---|---|---|
| T1 | happy path, allowlisted vendor, amt ≤ L_tx, within L_day | merchant decrypts `transferred == amt`; spent += amt |
| T2 | amt > L_tx | transferred = 0, encFrozen = true, sibling `k2` still spends |
| T3 | soft cap hit | transferred = 0, encSoftPaused = true, encFrozen = false; next small spend same epoch = 0 |
| T4 | epoch rollover after T3 | soft pause cleared, spent reset, frozen untouched |
| T5 | rollover after T2 | still frozen |
| T6 | non-allowlisted vendor / wrong salt | no transfer, frozen, **tx does not revert** |
| T7 | malicious gate: revert, OOG loop, 0-byte, 64-byte, value 2 | all → vZk=false, no revert |
| T8 | vault treasury short | transferred = 0 (encrypted), spent counts authorized amount |
| T9 | replay same h402 / stale nonce / expired deadline / cooldown | revert (plaintext, public inputs) |
| T10 | wrong msg.sender | revert |
| T11 | emergencyPause | every compartment reverts at Layer 3 |
| T12 | Passkey: valid UV / UP-only / wrong rpIdHash / wrong challenge / replayed adminNonce / high-s / wrong chainid | only first passes |
| T13 | ACL: agentSigner `isAllowed` on every stored handle == false; owner true; merchant only on `transferred`; auditor only after grant | |
| T14 | no `makePubliclyDecryptable` anywhere (grep test + ACL check) | |
| T15 | reentrant receiver | blocked by `nonReentrant` |
| T16 | deposit with insufficient balance | encTreasury += 0 |
| T17 | MCP outputs: Zod strict, property test that no numeric policy field appears | |
| T18 | price guard: fixed price passes; jump > bps escalates; price > max escalates | |
| T19 | stateful randomized invariants: `Dec(S_k) <= L_day`; `encFrozen => transferred == 0`; zero agent ACL; frozen never clears without Passkey | |
| T20 | gas & event symmetry: accepted vs soft-paused vs hard-frozen (`> L_tx`) vs already-frozen spends use the **same code path**, same event shape; gasUsed compared and reported | equal within the SSTORE warm/cold delta, which is measured and reported, not hidden |
| T21 | `uint64` overflow via `FHESafeMath.tryAdd` (spent near 2^64−1) | addOk=false → withinDay=false → soft pause, no wrap |

Note on T20: the vendor-gate failure path (`vZk == false`) is intentionally **not** gas-symmetric, because `vZk` is already public (anyone can re-run the staticcall). Symmetry is required only across outcomes that depend on encrypted values.

## 10. `.env` variables (placeholders only, see `.env.example`)
`BSC_TESTNET_RPC_URL`, `DEPLOYER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`, `OWNER_VIEWER_PRIVATE_KEY`, `MERCHANT_PRIVATE_KEY`, `KERB_RP_ID`, `ZAMA_RELAYER_URL` (default from preset), `ZAMA_RELAYER_API_KEY` (if required), `KERB_VAULT_ADDRESS`, `CUSDC_ADDRESS`, `USDC_ADDRESS`, `ESCALATION_WEBHOOK_URL`, `API_PORT`. Never committed; CI uses none (mock mode).

## 11. Sprint schedule (after approval)
- **Day 1 (Phase 1):** probe → canary FHE deploy on 97 → `KerbVault` + gate + passkey verifier, T1–T16 green in mock, deploy, first live `spend` receipts.
- **Day 2 (Phase 2–3):** adapter, kerb-mcp, API/SSE, T17–T18; demo script live run → `bsc-testnet-proof.json`.
- **Day 3 (Phase 4):** benchmarks (gas, HCU, end-to-end latency incl. decrypt), CI, self-audit (Slither + `security-review`), docs.
- Before Tue 22 Dec 10:00 UTC office hours: live receipts + real HCU numbers in hand.

## 12. Open decisions for the user
1. Where the real repo lives (GitHub URL), to push this Phase 0 work.
2. Network: allow `bsc-testnet.bnbchain.org` + `relayer.testnet.zama.org` here, or run Phases 1–4 on your machine.
3. Testnet keys: provide via environment secrets, never chat.
4. Remaining sub-items of Patch 8 (the bullet was cut off after "8–10 pages"; Phase 4 uses §9 of the brief meanwhile).
5. `kerb_open_escrow`: CORE_EXT (recommended) vs core.
