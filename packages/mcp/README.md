# kerb-mcp

MCP server that lets an AI agent pay for HTTP 402 resources through a `KerbVault` on BSC Testnet (97), without ever seeing the spending limits.

## Tools

| Tool | Input | Output (strict) |
|---|---|---|
| `kerb_spend_b402` | `url` (http/https), `purposeHash` (bytes32), `maxExpectedPrice` (integer base units, string) | `{ status: "SETTLED" \| "APPROVAL_NEEDED" \| "DEFERRED", txHash?, reqId?, resource? }` |
| `kerb_status` | `compartmentId` (bytes32) | `{ active, cooldownSec, nextNonce }` |

`kerb_open_escrow` is **CORE_EXT** (not built in this sprint) and is not registered.

What the LLM never receives, even on errors: per-tx cap, daily budget, spent counter, freeze/pause flags, vendor list, salts, keys. Each call returns one status value, so each call still tells the agent something (paid or not). That is bounded feedback, not zero bits. `resource` is the merchant's response body (max 8 KB), never Kerb policy data. Tested in `test/11-mcp-zero-leak.test.ts` and `test/12-integration.test.ts`.

## Setup (about 5 minutes once the vault is deployed)

1. `npm install` in the repo root (Node 22.18+ runs the TypeScript sources directly).
2. Create a vendor book outside the repo, e.g. `~/.kerb/vendors.json`:
   ```json
   [{ "recipient": "0xMerchant...", "catId": 1, "salt": "0x<32 random bytes>" }]
   ```
   The same `(k, recipient, catId, salt)` commitment must be registered on-chain by the owner with a Passkey (`setVendorCommitments`).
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
           "BSC_TESTNET_RPC_URL": "https://bsc-testnet.bnbchain.org"
         }
       }
     }
   }
   ```
4. Ask the agent: "Call kerb_status for compartment 0x…". It should answer `active: true`.

Status of this README: the stdio entry point (`src/main.ts`) typechecks against `@zama-fhe/sdk@3.9.2` but has **not yet been run against Chain 97** from a real MCP client. That end-to-end run is part of Phase 3; this note will be replaced with the tested result.

## Trust boundary (A_mem)
The agent key and vendor salts live in the kerb-mcp process. The LLM sees neither. Someone with full OS or container access to that process can read them, so run kerb-mcp outside the agent's tool sandbox (separate user or container). The agent key holds gas only; it cannot change policy, since policy changes need the owner's Passkey.
