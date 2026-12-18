// Shared copy for Overview and Docs. Commands are the real npm scripts in package.json / web/package.json.
import envExample from '../../.env.example?raw';

export const NODE_REQ = '>=22.23.4';

export const quickstart = {
  install: `npm ci
cp .env.example .env      # placeholders only; never commit .env
npm run compile           # Hardhat build`,
  tests: `npm test                                              # full local suite, cleartext FHEVM mock
npx hardhat test nodejs test/10-adapter-unit.test.ts  # one file
npx hardhat test nodejs --grep "price guard"          # filter by name
npm run build:ts                                      # strict typecheck`,
  run: `npm run mcp     # kerb-mcp on stdio (agent side, env from your MCP client)
npm run api     # owner watcher on 127.0.0.1:8787 (reads .env)
cd web && npm install && npm run dev   # this portal, http://localhost:5173`,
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
  { cmd: 'npm run deploy:testnet', what: 'Deploys new contracts (new addresses)', sends: true },
  { cmd: 'npm run demo:testnet', what: 'Before/after run, rewrites deployments/bsc-testnet-proof.json', sends: true },
];

export type RoadmapItem = { item: string; note: string };
export const roadmap: RoadmapItem[] = [
  { item: 'ConfidentialKerbGateway', note: 'Planned contract. No file in the repo.' },
  {
    item: 'Write admin dashboard',
    note: 'Browser Passkey login, policy and vendor setup, MCP config generator. This portal is read-only.',
  },
  { item: 'Paymaster / gas sponsorship', note: 'Planned. The agent key pays its own testnet gas today.' },
  { item: 'Multi-region routing', note: 'Planned.' },
  {
    item: 'KERB_PROFILE (Enterprise / Retail)',
    note: 'Planned. Today: one Passkey admin plus per-compartment auditor access.',
  },
  { item: 'kerb_open_escrow', note: 'Planned MCP tool. Not registered.' },
  { item: 'Mainnet', note: 'Zama on BSC is testnet-only today.' },
];

export const live: { item: string; note: string }[] = [
  { item: 'KerbVault', note: 'Encrypted caps and latches (euint64 / ebool), ERC-7984 payments' },
  { item: 'RIP7212PasskeyVerifier', note: 'Passkey admin auth via the 0x100 precompile' },
  { item: 'SaltedVendorGate', note: 'Salted vendor commitments' },
  { item: 'kerb-mcp', note: '2 tools: kerb_spend_b402, kerb_status' },
  { item: 'Adapter guards', note: 'URL guard, price guard, vendor book, single payment attempt' },
  { item: 'Owner watcher', note: 'packages/api, self-hosted' },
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
