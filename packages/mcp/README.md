# kerb-mcp

MCP server that lets an AI agent pay for HTTP 402 resources through a `KerbVault` on BSC Testnet (97), without ever seeing the spending limits.

## Tools

| Tool | Input | Output (strict) |
|---|---|---|
| `kerb_spend_b402` | `url` (http/https), `purposeHash` (bytes32), `maxExpectedPrice` (integer base units, string) | `{ status: "SETTLED" \| "APPROVAL_NEEDED" \| "DEFERRED", txHash?, reqId?, resource? }` |
| `kerb_status` | `compartmentId` (bytes32) | `{ active, cooldownSec, nextNonce }` |
| `kerb_open_escrow` (only with `KERB_ESCROW_GATEWAY`) | same as `kerb_spend_b402` | same as `kerb_spend_b402` |

**2 tools** by default (the ones proven on chain 97). `kerb_open_escrow` is registered only when
`KERB_ESCROW_GATEWAY` and `KERB_ESCROW_COMPARTMENT` are set: the payment goes into `ConfidentialKerbGateway` escrow
and is released to the merchant only after the resource arrives (HTTP 200); undelivered escrow is refundable to the
vault after `KERB_ESCROW_TTL_SEC`, or released/refunded early by the owner's Passkey. The vendor book needs entries
for both the merchant and the gateway. Gateway on chain 97: `0xe32685e3fe64fcafe73da58de81ffe873260d019`; the adapter path behind this tool passed a
live smoke run (`deployments/bsc-testnet-smoke.json`).

What the LLM never receives, even on errors: per-tx cap, daily budget, spent counter, freeze/pause flags, vendor list, salts, keys. Each call returns one status value, so each call still tells the agent something (paid or not). That is bounded feedback, not zero bits. `resource` is the merchant's response body, capped at **8192 UTF-8 bytes** (clipped on a code-point boundary). It is **UNTRUSTED external data**: the tool description and a text prefix tell the model to treat it as data, not instructions. It never carries Kerb error messages, limits, budgets, salts or flags.

### Payment safety (adapter)
- One payment attempt per call. After a tx has been sent, the adapter never retries with a new `h402`: a merchant refusal or network failure after payment returns `APPROVAL_NEEDED` with the `txHash` for the owner to reconcile.
- Before paying: only `http`/`https`, no URL credentials, DNS-resolved private/loopback/link-local addresses refused (IPv6 forms that embed an IPv4, such as `::ffff:127.0.0.1`, NAT64 and 6to4, included), and redirects refused (`fetch` with `redirect: "manual"`). The address check runs again when each connection opens, so a DNS answer that changes after the check (DNS rebinding) cannot reach a private address. Merchant requests time out after 30 s and bodies are read with a size cap.
- If a vendor book entry lists `origins`, an invoice naming that vendor is paid only when the request URL has one of those origins; otherwise the call returns `APPROVAL_NEEDED` (`VENDOR_ORIGIN_MISMATCH`) before any tx.
- `KERB_ALLOW_PRIVATE_HOSTS=1` disables the private-address check. **Demo only** (local merchants on 127.0.0.1); never set it in production. Tested in `test/11-mcp-zero-leak.test.ts` and `test/12-integration.test.ts`.

## Setup (about 5 minutes once the vault is deployed)

1. `npm install` in the repo root (Node >=22.23.4, matching `engines` in the root `package.json`; it runs the TypeScript sources directly).
2. Create a vendor book outside the repo, e.g. `~/.kerb/vendors.json`:
   ```json
   [{ "recipient": "0xMerchant...", "catId": 1, "salt": "0x<32 random bytes>", "origins": ["https://api.merchant.example"] }]
   ```
   The same `(k, recipient, catId, salt)` commitment must be registered on-chain by the owner with a Passkey (`setVendorCommitments`).
   `origins` is optional (required by the `enterprise` profile): the `scheme://host[:port]` origins this vendor serves
   invoices from. With it, an invoice that names this vendor but comes from any other site is not paid.
3. Add the server to your MCP client. Claude Desktop / Claude Code (`claude_desktop_config.json` or `.mcp.json`):
   ```json
   {
     "mcpServers": {
       "kerb": {
         "command": "node",
         "args": ["/absolute/path/to/Kerb/packages/mcp/src/main.ts"],
         "env": {
           "AGENT_PRIVATE_KEY": "0x<testnet agent key, gas only>",
           "KERB_VAULT_ADDRESS": "0x<from deployments/bsc-testnet.json>",
           "KERB_COMPARTMENT": "0x<bytes32 compartment id>",
           "KERB_VENDOR_BOOK": "/absolute/path/to/.kerb/vendors.json",
           "KERB_MAX_PRICE_JUMP_BPS": "2500",
           "BSC_TESTNET_RPC_URL": "https://bsc-testnet.bnbchain.org",
           "KERB_PROFILE": "retail",
           "KERB_API_URL": "http://127.0.0.1:8787",
           "KERB_ADAPTER_API_TOKEN": "<same value as packages/api; optional>"
         }
       }
     }
   }
   ```
4. Ask the agent: "Call kerb_status for compartment 0x…". It should answer `active: true`.

Status: the stdio entry point is exercised end to end by `scripts/demo-unprotected-vs-kerb.ts` (MCP `StdioClientTransport`, real Chain 97). Results are in `deployments/bsc-testnet-proof.json` once that script has run; until then treat the live path as untested.

## Profiles, RPC failover, gas sponsorship

- **`KERB_PROFILE`** (`retail` default, `enterprise`): loaded from `config/profiles/<name>.json` and enforced at
  startup. `enterprise` requires `KERB_API_URL` + `KERB_ADAPTER_API_TOKEN`, refuses `KERB_ALLOW_PRIVATE_HOSTS=1` and
  `KERB_SKIP_WARMUP=1`, caps `KERB_MAX_PRICE_JUMP_BPS` at 1000, needs two or more RPC URLs and needs `origins` on every
  vendor book entry. A violation stops
  kerb-mcp and names the rule, never the value. It is an agent-side hardening profile, not RBAC: on-chain admin is
  still one Passkey.
- **RPC failover:** `BSC_TESTNET_RPC_URLS=url1,url2` (tried in order). This is endpoint failover, not multi-region routing.
- **Gas sponsorship (BEP-414):** with `KERB_PAYMASTER_RPC_URL` the spend tx is signed with `gasPrice 0` and sent to the
  paymaster when `pm_isSponsorable` says a sponsor policy covers it (register a policy for `to = KerbVault`, method
  `spend`, e.g. with NodeReal MegaFuel). Otherwise the agent pays its own gas, or with `KERB_SPONSOR_ONLY=1` the call
  returns `DEFERRED` before anything is broadcast. If the paymaster send fails after signing, the outcome is
  `APPROVAL_NEEDED` with the tx hash: it is never re-sent or re-paid. Tested with a fake paymaster
  (`test/15-config-paymaster.test.ts`); not yet exercised on chain 97.

## Trust boundary (A_mem)
The agent key and vendor salts live in the kerb-mcp process. The LLM sees neither. Someone with full OS or container access to that process can read them, so run kerb-mcp outside the agent's tool sandbox (separate user or container). The agent key holds gas only; it cannot change policy, since policy changes need the owner's Passkey.

## What kerb-mcp never loads
`src/main.ts` reads only `AGENT_PRIVATE_KEY`. At startup it deletes `OWNER_VIEWER_PRIVATE_KEY`, `OWNER_PRIVATE_KEY`, `DEPLOYER_PRIVATE_KEY`, `MERCHANT_PRIVATE_KEY` and `OWNER_API_TOKEN` from its environment, and it builds no Decryptor, so it cannot decrypt any policy handle (the agent address also holds no ACL). A unit test checks the source for this.

## Owner watcher / API

**Escalations.** With `KERB_API_URL` and `KERB_ADAPTER_API_TOKEN` set (both or neither), every `APPROVAL_NEEDED` outcome (price guard, unknown vendor, wrong chain, unconfirmed tx, merchant refusal after payment) is POSTed to the owner API as `{compartment, reason, reqId, txHash?}`. Run `npm run api` with the same `KERB_ADAPTER_API_TOKEN`; the owner reads them at `GET /api/escalations` (owner token). They persist in `KERB_API_STORE_FILE`. A failed POST is logged to stderr and does not change the tool output.

`packages/api` (decrypt of frozen/paused flags, escalations, SSE) needs the owner-viewer key and decrypt permit. It is an **owner self-hosted service**: run it on the owner's machine, never in the agent's process or sandbox, and never expose it without `OWNER_API_TOKEN`.
