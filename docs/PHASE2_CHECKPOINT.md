# Phase 2 checkpoint — adapter, kerb-mcp, API/SSE, CI (2026-12-17)

Everything below runs against the local Hardhat FHEVM mock. Nothing here has touched Chain 97 yet.

## 1. Skills & tools
- Skills: `zama-typescript` (SDK v3.9.2 docs index: encrypt-decrypt, node-js-backend, local-development, decrypt-from-event-logs), `zama-protocol`.
- New deps (npm, exact): `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`. TypeScript packages run directly on Node 22 type stripping (no build step).

## 2. Commands & results
```
npm run build:ts      -> tsc strict, 0 errors (contracts tests + all packages)
npx hardhat test      -> 57 passing, 0 failing  (38 Phase 1 + 19 Phase 2)
```
Per-test output: `docs/phase2-test-output.txt`.

| Suite | Tests | Covers |
|---|---|---|
| 10-adapter-unit | 9 | price guard (fixed price never trips, above max, bps jump, endpoint key), zero-secret store, serialized per-wallet queue, invoice parsing, vendor book |
| 11-mcp-zero-leak | 5 | exactly 2 tools registered; leaky backend fields dropped; errors carrying policy numbers collapse to `DEFERRED`; outputs match strict Zod schemas; input validation |
| 12-integration | 5 | adapter → demo b402 merchant → KerbVault → merchant verifies by decrypting with its own key → `SETTLED`; price guard blocks before any tx; prompt-injected over-limit price → paid 0 on-chain + frozen + `FROZEN` escalation + SSE trace with gasUsed; ACL inspector per role (owner needs token); kerb-mcp over the real adapter |

## 3. What was built
- `packages/adapter` (`@kerb/bnb-adapter`): `KerbAgent` (status, spendOnChain, payB402), `PriceGuard` (Patch 6), `SerialQueue`, `JsonStore` (rejects secret-looking keys), `VendorBook` (salts, A_mem boundary documented), b402 handshake, `verifySettlement` + demo merchant, `Encryptor`/`Decryptor` interfaces with `@zama-fhe/sdk` implementations.
- `packages/mcp` (`kerb-mcp`): `kerb_spend_b402`, `kerb_status`. stdio entry `src/main.ts` (Zama SDK `node()` relayer, `bscTestnet` preset). README with client config.
- `packages/api`: `/api/trace` (SSE) + `/api/trace/recent`, `/api/acl/:k?role=…`, `/api/escalations` (GET owner token, POST adapter token), webhook on escalation.
- `.github/workflows/ci.yml`: npm ci → compile → ABI drift check → strict typecheck → all tests.

## 4. Deviations from the brief (decided, flag if you disagree)
1. `kerb_open_escrow` is not registered (CORE_EXT). kerb-mcp has 2 tools, not 3.
2. `kerb_spend_b402` output adds optional `resource` (the merchant's response body, max 8 KB). Without it the agent pays but cannot read what it bought. It never contains Kerb policy data.
3. The agent learns SETTLED vs APPROVAL_NEEDED from the merchant's HTTP answer (merchant has ACL on the settled amount via the token). The agent key itself has no ACL anywhere.
4. Escalation detection runs in the API with the **owner's** decrypt permit (only process that holds it). Documented trust point.

## 5. Discrepancies found
- `@zama-fhe/sdk` decrypt results come back as a record keyed by handle; the adapter normalizes and type-checks (`bigint` / `boolean`).
- The paper's MAD filter is gone; the fixed-price case is tested.

## 6. Not yet verified (Phase 3)
- `kerb-mcp` stdio against Chain 97 from a real MCP client.
- Zama SDK `node()` relayer encryption/decryption on BSC testnet (this container cannot reach `relayer.testnet.zama.org`).
