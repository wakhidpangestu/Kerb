#!/usr/bin/env node
/**
 * Owner-side entry point for KerbApi (self-hosted watcher). Wiring only: all behaviour lives in server.ts.
 * Run it on the owner's machine, never in the agent's process or sandbox.
 * Never logs a value read from the environment; only the listen address and derived addresses.
 */
import { readFile } from 'node:fs/promises';

import { ZamaSDK, memoryStorage } from '@zama-fhe/sdk';
import { bscTestnet as zamaBscTestnet, type FheChain } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, getAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { rpcTransport, rpcUrls } from '../../adapter/src/config.ts';
import { zamaDecryptor, type Decryptor, type ZamaSdkLike } from '../../adapter/src/crypto.ts';
import { AdminRelay } from './admin.ts';
import { KerbApi } from './server.ts';

// Zama ACL and cUSDCMock on BSC Testnet (same constants as scripts/lib/live.ts).
const ACL = '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36' as Address;
const DEFAULT_CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address;

// The owner API never needs agent, owner-admin, deployer, merchant or explorer keys. Drop them if a shared .env carried them in.
const FOREIGN_SECRETS = ['AGENT_PRIVATE_KEY', 'OWNER_PRIVATE_KEY', 'DEPLOYER_PRIVATE_KEY', 'MERCHANT_PRIVATE_KEY', 'BSCSCAN_API_KEY', 'ETHERSCAN_API_KEY'];
for (const k of FOREIGN_SECRETS) delete process.env[k];

async function vaultAddress(): Promise<Address> {
  if (process.env.KERB_VAULT_ADDRESS) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(process.env.KERB_VAULT_ADDRESS)) throw new Error('KERB_VAULT_ADDRESS must be an address');
    return getAddress(process.env.KERB_VAULT_ADDRESS);
  }
  const d = JSON.parse(await readFile('deployments/bsc-testnet.json', 'utf8')) as {
    contracts?: Record<string, string | { address: string }>;
  };
  const v = d.contracts?.KerbVault;
  const a = typeof v === 'string' ? v : v?.address;
  if (!a) throw new Error('KerbVault address not found (set KERB_VAULT_ADDRESS)');
  return getAddress(a);
}

const urls = rpcUrls(process.env, zamaBscTestnet.network);
const rpc = urls[0]!;
const transport = rpcTransport(urls);
const publicClient = createPublicClient({ chain: bscTestnet, transport });
const vault = await vaultAddress();
const port = Number(process.env.API_PORT ?? 8787);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('API_PORT must be an integer port');

// Optional owner decryptor: without OWNER_VIEWER_PRIVATE_KEY the API serves public trace data only.
let ownerDecryptor: Decryptor | undefined;
let sdk: ZamaSDK | undefined;
const ownerKey = process.env.OWNER_VIEWER_PRIVATE_KEY;
if (ownerKey) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(ownerKey)) throw new Error('malformed OWNER_VIEWER_PRIVATE_KEY (value not shown)');
  const walletClient = createWalletClient({
    account: privateKeyToAccount(ownerKey as Hex),
    chain: bscTestnet,
    transport,
  });
  const chain = {
    ...zamaBscTestnet,
    network: rpc,
    ...(process.env.ZAMA_RELAYER_API_KEY
      ? { auth: { __type: 'ApiKeyHeader' as const, value: process.env.ZAMA_RELAYER_API_KEY } }
      : {}),
  } as const satisfies FheChain;
  sdk = new ZamaSDK(
    createConfig({
      chains: [chain],
      publicClient,
      walletClient,
      storage: memoryStorage,
      relayers: { [chain.id]: node() },
    }),
  );
  ownerDecryptor = zamaDecryptor(sdk as unknown as ZamaSdkLike);
}

// Optional admin relay: a gas-only key that submits Passkey-signed owner actions. It cannot authorise anything
// itself; the Passkey assertion is checked on-chain. Admin routes also require OWNER_API_TOKEN.
let admin: AdminRelay | undefined;
const relayerKey = process.env.KERB_ADMIN_RELAYER_PRIVATE_KEY;
if (relayerKey) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(relayerKey)) throw new Error('malformed KERB_ADMIN_RELAYER_PRIVATE_KEY (value not shown)');
  if (!process.env.OWNER_API_TOKEN) throw new Error('KERB_ADMIN_RELAYER_PRIVATE_KEY needs OWNER_API_TOKEN (admin routes are owner-only)');
  admin = new AdminRelay({
    publicClient: publicClient as never,
    walletClient: createWalletClient({ account: privateKeyToAccount(relayerKey as Hex), chain: bscTestnet, transport }),
    vault,
  });
}

const api = new KerbApi({
  publicClient: publicClient as never,
  vault,
  token: getAddress(process.env.CUSDC_ADDRESS || DEFAULT_CUSDC),
  acl: ACL,
  ...(ownerDecryptor ? { ownerDecryptor } : {}),
  ...(process.env.OWNER_API_TOKEN ? { ownerApiToken: process.env.OWNER_API_TOKEN } : {}),
  ...(process.env.KERB_ADAPTER_API_TOKEN ? { adapterApiToken: process.env.KERB_ADAPTER_API_TOKEN } : {}),
  ...(admin ? { admin } : {}),
  escalationFile: process.env.KERB_API_STORE_FILE || '.kerb/api-escalations.json',
  ...(process.env.ESCALATION_WEBHOOK_URL ? { webhookUrl: process.env.ESCALATION_WEBHOOK_URL } : {}),
  ...(process.env.ESCALATION_WEBHOOK_SECRET ? { webhookSecret: process.env.ESCALATION_WEBHOOK_SECRET } : {}),
  // extra Host names to accept besides 127.0.0.1 / localhost / [::1] (e.g. behind a reverse proxy)
  ...(process.env.KERB_API_ALLOWED_HOSTS ? { allowedHosts: process.env.KERB_API_ALLOWED_HOSTS.split(',') } : {}),
  // Trace starts at the current block: public RPCs refuse log queries over the whole history.
  fromBlock: await publicClient.getBlockNumber(),
});

const restored = await api.loadEscalations();
const addr = await api.listen(port);
console.error(
  `[kerb-api] listening on ${addr} (owner decrypt: ${ownerDecryptor ? 'on' : 'off'}, owner token: ${process.env.OWNER_API_TOKEN ? 'set' : 'unset'}, adapter token: ${process.env.KERB_ADAPTER_API_TOKEN ? 'set' : 'unset'}, admin relay: ${admin ? admin.relayer : 'off'}, webhook signing: ${process.env.ESCALATION_WEBHOOK_SECRET ? 'on' : 'off'}, restored escalations: ${restored})`,
);

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  const force = setTimeout(() => process.exit(1), 5_000);
  force.unref();
  try {
    await api.close();
  } finally {
    sdk?.terminate();
    clearTimeout(force);
    process.exit(0);
  }
};
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
