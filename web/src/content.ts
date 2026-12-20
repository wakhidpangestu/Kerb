// Shared copy for Overview and Docs. Commands are the real npm scripts in package.json / web/package.json.
import envExample from '../../.env.example?raw';

export const NODE_REQ = '>=22.23.4';

export const quickstart = {
  install: `npm ci
cp .env.example .env      # placeholders only; never commit .env
npm run compile           # Hardhat build`,
  tests: `npm test                               # full local suite (cleartext FHEVM mock)
npx hardhat test nodejs --no-compile   # contract + off-chain/E2E suites
node --test test/10-adapter-unit.test.ts  # pure Node unit test
npm run build:ts                       # strict typecheck`,
  run: `npm run mcp     # kerb-mcp on stdio (agent side, env from your MCP client)
npm run api     # owner watcher on 127.0.0.1:8787 (reads .env)
cd web && npm ci && npm run dev   # this portal, http://localhost:5173
# optional live events in Proofs: run npm run api, then start the portal with
cd web && KERB_API_TARGET=http://127.0.0.1:8787 npm run dev`,
};

export const mcpConfig = `{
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
}`;

export const chainScripts: { cmd: string; what: string; sends: boolean }[] = [
  { cmd: 'npm run probe', what: 'Read-only chain 97 checks', sends: false },
  { cmd: 'npm run preflight:testnet', what: 'Checks before a redeploy', sends: false },
  { cmd: 'npm run verify:testnet', what: 'BscScan source verification', sends: false },
  { cmd: 'npm run admin -- prepare <json>', what: 'Build Passkey challenge (read-only)', sends: false },
  { cmd: 'npm run deploy:testnet', what: 'Deploys new contracts (new addresses)', sends: true },
  { cmd: 'npm run deploy:gateway', what: 'Deploys ConfidentialKerbGateway', sends: true },
  { cmd: 'npm run demo:testnet', what: 'Before/after run, rewrites deployments/bsc-testnet-proof.json', sends: true },
  { cmd: 'npm run smoke:escrow', what: 'Gateway escrow smoke run, rewrites deployments/bsc-testnet-smoke.json', sends: true },
  { cmd: 'npm run admin -- submit <json>', what: 'Submits Passkey-signed admin tx', sends: true },
];

export type StatusKind = 'live' | 'partial' | 'roadmap';
export type RoadmapItem = { item: string; note: string; status: StatusKind };

export const live: { item: string; note: string }[] = [
  { item: 'KerbVault', note: 'Encrypted caps and latches (euint64 / ebool), ERC-7984 cUSDCMock payments' },
  {
    item: 'RIP7212PasskeyVerifier',
    note: 'WebAuthn P-256 via 0x100 precompile (this deployment pins localhost / http://localhost:5173)',
  },
  { item: 'SaltedVendorGate', note: 'O(1) salted keccak256 vendor commitments' },
  {
    item: 'ConfidentialKerbGateway',
    note: 'Deployed & BscScan-verified pay-on-delivery escrow; smoke run passed 8/8 checks',
  },
  { item: 'kerb-mcp', note: '2 tools default (kerb_spend_b402, kerb_status); kerb_open_escrow with gateway' },
  { item: 'PriceGuard & adapter guards', note: 'URL/SSRF guard, vendor book, DNS pinning, single attempt' },
  { item: 'Owner watcher & admin relay', note: 'packages/api (/api/escalations, /api/admin/*), self-hosted' },
];

export const partial: RoadmapItem[] = [
  {
    item: 'kerb_open_escrow (MCP tool)',
    note: 'Implemented & zero-leak tested; adapter path smoke-tested live, stdio MCP not run in smoke script.',
    status: 'partial',
  },
  {
    item: 'KERB_PROFILE & RPC failover',
    note: 'In repo (retail / enterprise agent-side hardening, test/15). Not on-chain RBAC or multisig.',
    status: 'partial',
  },
  {
    item: 'Bep414Paymaster (gas sponsorship)',
    note: 'In repo (spend + openEscrow). Mock/unit tested only; not yet exercised live on chain 97.',
    status: 'partial',
  },
  {
    item: 'B402 handshake & daily window',
    note: 'Custom HTTP 402 JSON (no EIP-712). Fixed tumbling 86,400 s epoch (up to 2x L_day across boundary).',
    status: 'partial',
  },
  {
    item: 'HCU measurement',
    note: 'Analytic estimate only; SDK/relayer do not report HCU per tx (logs count FHE ops).',
    status: 'partial',
  },
];

export const roadmap: RoadmapItem[] = [
  {
    item: 'Write admin dashboard',
    note: 'Browser Passkey login, wallet connect, policy/vendor setup, MCP config generator. This portal is read-only.',
    status: 'roadmap',
  },
  { item: 'Noir ZK Vendor Gate', note: 'Not implemented. Uses SaltedVendorGate commitments today.', status: 'roadmap' },
  { item: 'W-OTS+ PQC Guardian', note: 'Not implemented. Uses RIP-7212 WebAuthn P-256 today.', status: 'roadmap' },
  { item: 'ERC-8004 & MicroVoucher', note: 'Not implemented in this repo.', status: 'roadmap' },
  {
    item: 'Semantic / MAD Anomaly Gate',
    note: 'Not implemented. Replaced by deterministic PriceGuard.',
    status: 'roadmap',
  },
  { item: 'Multi-region routing & RBAC', note: 'Planned; today one Passkey admin and RPC endpoint failover.', status: 'roadmap' },
  { item: 'Mainnet', note: 'Zama on BSC is testnet-only today.', status: 'roadmap' },
];

// .env.example → names + comments only. Values are never shown, even though the file holds placeholders.
export type EnvVar = { name: string; group: string; note: string };
export const envVars: EnvVar[] = (() => {
  const out: EnvVar[] = [];
  let group = '';
  for (const raw of envExample.split(/\r?\n/)) {
    const line = raw.trim();
    const g = line.match(/^#\s*---\s*(.+?)\s*---$/);
    if (g) {
      group = g[1]!;
      continue;
    }
    const m = line.match(/^([A-Z0-9_]+)=.*?(?:\s#\s*(.*))?$/);
    if (m) out.push({ name: m[1]!, group, note: m[2] ?? '' });
  }
  return out;
})();
