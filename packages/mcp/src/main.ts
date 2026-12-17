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
import { createPublicClient, createWalletClient, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { KerbAgent } from '../../adapter/src/agent.ts';
import { zamaEncryptor, type ZamaSdkLike } from '../../adapter/src/crypto.ts';
import { PriceGuard } from '../../adapter/src/priceGuard.ts';
import { JsonStore } from '../../adapter/src/store.ts';
import { VendorBook } from '../../adapter/src/vendorBook.ts';
import { createKerbMcpServer } from './server.ts';

// kerb-mcp is agent-side. It must never hold the owner's key, the owner's decrypt permit, or other parties' keys.
// If the launching environment carries them (e.g. a shared .env), drop them before anything else runs.
const FOREIGN_SECRETS = ['OWNER_VIEWER_PRIVATE_KEY', 'OWNER_PRIVATE_KEY', 'DEPLOYER_PRIVATE_KEY', 'MERCHANT_PRIVATE_KEY', 'OWNER_API_TOKEN'];
for (const k of FOREIGN_SECRETS) delete process.env[k];

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

const rpc = process.env.BSC_TESTNET_RPC_URL ?? zamaBscTestnet.network;
const account = privateKeyToAccount(need('AGENT_PRIVATE_KEY') as Hex);
const publicClient = createPublicClient({ chain: bscTestnet, transport: http(rpc) });
const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(rpc) });
const chain = {
  ...zamaBscTestnet,
  network: rpc,
  ...(process.env.ZAMA_RELAYER_API_KEY ? { auth: { __type: 'ApiKeyHeader' as const, value: process.env.ZAMA_RELAYER_API_KEY } } : {}),
} as const satisfies FheChain;
const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } }));

const store = await JsonStore.open(process.env.KERB_STORE_FILE ?? '.kerb/adapter-store.json');
const agent = new KerbAgent({
  vault: need('KERB_VAULT_ADDRESS') as Address,
  compartment: need('KERB_COMPARTMENT') as Hex,
  publicClient,
  walletClient,
  encryptor: zamaEncryptor(sdk as unknown as ZamaSdkLike),
  vendors: await VendorBook.fromFile(need('KERB_VENDOR_BOOK')),
  store,
  priceGuard: new PriceGuard({
    ...(process.env.KERB_MAX_PRICE_JUMP_BPS ? { maxPriceJumpBps: Number(process.env.KERB_MAX_PRICE_JUMP_BPS) } : {}),
    initial: Object.fromEntries(Object.entries(store.priceGuard).map(([k, v]) => [k, BigInt(v)])),
  }),
  // Demo only: lets the agent reach a merchant on 127.0.0.1. Never set for a real deployment.
  allowPrivateHosts: process.env.KERB_ALLOW_PRIVATE_HOSTS === '1',
  log: (m, d) => console.error(`[kerb-mcp] ${m}`, d instanceof Error ? d.message : ''),
});

const server = createKerbMcpServer({
  compartment: need('KERB_COMPARTMENT') as Hex,
  payB402: (u, p, m) => agent.payB402(u, p, m),
  status: () => agent.status(),
});
await server.connect(new StdioServerTransport());
process.on('SIGTERM', () => {
  sdk.terminate();
  process.exit(0);
});
