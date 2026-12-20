#!/usr/bin/env node
/**
 * kerb-mcp stdio entry point. All configuration comes from environment variables (see README).
 * Secrets (agent key, vendor book path) stay in this process; nothing secret is written to stdout except
 * MCP protocol frames, and logs go to stderr.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ZamaSDK, memoryStorage } from '@zama-fhe/sdk';
import { bscTestnet as zamaBscTestnet, type FheChain } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { KerbAgent } from '../../adapter/src/agent.ts';
import { checkVendorBook, redactUrls, resolveAgentSettings, rpcTransport } from '../../adapter/src/config.ts';
import { zamaEncryptor, type ZamaSdkLike } from '../../adapter/src/crypto.ts';
import { HttpEscalationSink } from '../../adapter/src/escalation.ts';
import { Bep414Paymaster } from '../../adapter/src/paymaster.ts';
import { PriceGuard } from '../../adapter/src/priceGuard.ts';
import { JsonStore } from '../../adapter/src/store.ts';
import { VendorBook } from '../../adapter/src/vendorBook.ts';
import { createKerbMcpServer } from './server.ts';

// kerb-mcp is agent-side. It must never hold the owner's key, the owner's decrypt permit, or other parties' keys.
// If the launching environment carries them (e.g. a shared .env), drop them before anything else runs.
const FOREIGN_SECRETS = ['OWNER_VIEWER_PRIVATE_KEY', 'OWNER_PRIVATE_KEY', 'DEPLOYER_PRIVATE_KEY', 'MERCHANT_PRIVATE_KEY', 'OWNER_API_TOKEN', 'KERB_ADMIN_RELAYER_PRIVATE_KEY', 'ESCALATION_WEBHOOK_SECRET', 'BSCSCAN_API_KEY', 'ETHERSCAN_API_KEY'];
for (const k of FOREIGN_SECRETS) delete process.env[k];

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

// KERB_PROFILE (retail | enterprise) is enforced here; a violation stops startup and names the rule, not the value.
const cfg = resolveAgentSettings(process.env, zamaBscTestnet.network);
const agentKey = need('AGENT_PRIVATE_KEY');
if (!/^0x[0-9a-fA-F]{64}$/.test(agentKey)) throw new Error('malformed AGENT_PRIVATE_KEY (value not shown)');
const vault = need('KERB_VAULT_ADDRESS');
if (!/^0x[0-9a-fA-F]{40}$/.test(vault)) throw new Error('KERB_VAULT_ADDRESS must be an address');
const compartment = need('KERB_COMPARTMENT');
if (!/^0x[0-9a-fA-F]{64}$/.test(compartment)) throw new Error('KERB_COMPARTMENT must be bytes32');
const account = privateKeyToAccount(agentKey as Hex);
const transport = rpcTransport(cfg.rpcUrls);
const publicClient = createPublicClient({ chain: bscTestnet, transport });
const walletClient = createWalletClient({ account, chain: bscTestnet, transport });
const chain = {
  ...zamaBscTestnet,
  network: cfg.rpcUrls[0]!,
  ...(process.env.ZAMA_RELAYER_API_KEY ? { auth: { __type: 'ApiKeyHeader' as const, value: process.env.ZAMA_RELAYER_API_KEY } } : {}),
} as const satisfies FheChain;
const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } }));

// Optional: forward APPROVAL_NEEDED escalations to the owner's self-hosted API (packages/api).
const escalation = cfg.escalation ? new HttpEscalationSink(cfg.escalation) : undefined;
// Optional: BEP-414 paymaster sponsors the agent's spend gas (the URL may hold the sponsor key: never logged).
const paymaster = cfg.paymasterUrl ? new Bep414Paymaster({ rpcUrl: cfg.paymasterUrl }) : undefined;

// Optional: ConfidentialKerbGateway escrow (kerb_open_escrow). Its compartment must have agentSigner = gateway.
const escrowGateway = process.env.KERB_ESCROW_GATEWAY;
const escrowCompartment = process.env.KERB_ESCROW_COMPARTMENT;
if (Boolean(escrowGateway) !== Boolean(escrowCompartment)) throw new Error('set both KERB_ESCROW_GATEWAY and KERB_ESCROW_COMPARTMENT, or neither');
const escrowTtl = Number(process.env.KERB_ESCROW_TTL_SEC ?? 3600);
if (!Number.isInteger(escrowTtl) || escrowTtl < 1 || escrowTtl > 7 * 86400) throw new Error('KERB_ESCROW_TTL_SEC must be 1..604800');
if (escrowGateway && !/^0x[0-9a-fA-F]{40}$/.test(escrowGateway)) throw new Error('KERB_ESCROW_GATEWAY must be an address');
if (escrowCompartment && !/^0x[0-9a-fA-F]{64}$/.test(escrowCompartment)) throw new Error('KERB_ESCROW_COMPARTMENT must be bytes32');

const vendors = await VendorBook.fromFile(need('KERB_VENDOR_BOOK'));
// enterprise: every vendor entry must name the origins it serves invoices from (stops off-origin invoices)
checkVendorBook(cfg.profile, vendors, escrowGateway ? [escrowGateway as Address] : undefined);
const store = await JsonStore.open(process.env.KERB_STORE_FILE ?? '.kerb/adapter-store.json');
const agent = new KerbAgent({
  vault: vault as Address,
  compartment: compartment as Hex,
  publicClient,
  walletClient,
  encryptor: zamaEncryptor(sdk as unknown as ZamaSdkLike),
  vendors,
  store,
  priceGuard: new PriceGuard({
    maxPriceJumpBps: cfg.maxPriceJumpBps,
    initial: Object.fromEntries(Object.entries(store.priceGuard).map(([k, v]) => [k, BigInt(v)])),
  }),
  // Demo only: lets the agent reach a merchant on 127.0.0.1. Never set for a real deployment.
  allowPrivateHosts: cfg.allowPrivateHosts,
  ...(escalation ? { escalation } : {}),
  ...(paymaster ? { paymaster, sponsorOnly: cfg.sponsorOnly } : {}),
  ...(escrowGateway && escrowCompartment ? { escrow: { gateway: escrowGateway as Address, compartment: escrowCompartment as Hex, ttlSec: escrowTtl } } : {}),
  // error messages (e.g. viem HTTP errors) can embed the RPC/paymaster URL and its API key: log origins only
  log: (m, d) => console.error(`[kerb-mcp] ${m}`, d instanceof Error ? redactUrls(d.message) : ''),
});

const server = createKerbMcpServer({
  compartment: compartment as Hex,
  payB402: (u, p, m) => agent.payB402(u, p, m),
  status: () => agent.status(),
  ...(agent.hasEscrow ? { openEscrowB402: (u: string, p: Hex, m: bigint) => agent.openEscrowB402(u, p, m) } : {}),
});
await server.connect(new StdioServerTransport());

// Cold start: the first FHE encrypt downloads the network's public key material (measured ~3 min on Chain 97),
// which would exceed a typical MCP client's 60 s tool timeout. Warm it in the background with an encrypt-only
// call (no transaction, nothing persisted); tool calls work meanwhile and simply wait on the same download.
console.error(
  `[kerb-mcp] profile ${cfg.profile.name}, rpc endpoints ${cfg.rpcUrls.length}, escalation ${escalation ? 'on' : 'off'}, paymaster ${paymaster ? (cfg.sponsorOnly ? 'only' : 'on') : 'off'}`,
);
if (cfg.warmup) {
  const t0 = performance.now();
  void sdk
    .encrypt({ values: [{ value: 0n, type: 'euint64' }], contractAddress: vault as Address, userAddress: account.address })
    .then(
      () => console.error(`[kerb-mcp] FHE key material ready in ${Math.round(performance.now() - t0)} ms`),
      (e: unknown) => console.error('[kerb-mcp] warm-up failed (first spend will retry the download)', e instanceof Error ? redactUrls(e.message) : ''),
    );
}
let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  sdk.terminate();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
