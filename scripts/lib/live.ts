/**
 * Shared helpers for live Chain 97 scripts.
 * HARD RULE: never print, log, or write any value read from .env. Only addresses derived from keys are printed.
 */
import { generateKeyPairSync, createPrivateKey, createHash, type JsonWebKey, type KeyObject } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { ZamaSDK, memoryStorage } from '@zama-fhe/sdk';
import { bscTestnet as zamaBscTestnet, type FheChain } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, http, toHex, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) process.loadEnvFile('.env');

export const RPC = process.env.BSC_TESTNET_RPC_URL || zamaBscTestnet.network;
export const CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78' as Address;
export const USDC = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC' as Address;
export const EXECUTOR = '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08' as Address;
export const ACL = '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36' as Address;
export const RP_ID = process.env.KERB_RP_ID || 'localhost';
export const ORIGIN = process.env.KERB_ORIGIN || 'http://localhost:5173';
export const scan = (tx: Hex) => `https://testnet.bscscan.com/tx/${tx}`;

export const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });

function keyFor(role: 'DEPLOYER' | 'OWNER' | 'AGENT' | 'MERCHANT'): Hex {
  const names = role === 'OWNER' ? ['OWNER_VIEWER_PRIVATE_KEY', 'OWNER_PRIVATE_KEY'] : [`${role}_PRIVATE_KEY`];
  for (const n of names) {
    const v = process.env[n];
    if (v && /^0x[0-9a-fA-F]{64}$/.test(v)) return v as Hex;
  }
  throw new Error(`missing or malformed ${names.join(' / ')} in .env (value not shown)`);
}

export function wallet(role: 'DEPLOYER' | 'OWNER' | 'AGENT' | 'MERCHANT') {
  const account = privateKeyToAccount(keyFor(role));
  return createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
}

const fheChain = {
  ...zamaBscTestnet,
  network: RPC,
  ...(process.env.ZAMA_RELAYER_API_KEY ? { auth: { __type: 'ApiKeyHeader' as const, value: process.env.ZAMA_RELAYER_API_KEY } } : {}),
} as const satisfies FheChain;

/** One Zama SDK per wallet; each can only decrypt what that wallet is on the ACL for. */
export function zamaFor(w: ReturnType<typeof wallet>) {
  return new ZamaSDK(createConfig({ chains: [fheChain], publicClient, walletClient: w, storage: memoryStorage, relayers: { [fheChain.id]: node() } }));
}

export async function artifact(path: string): Promise<{ abi: unknown[]; bytecode: Hex }> {
  const a = JSON.parse(await readFile(`artifacts/contracts/${path}`, 'utf8'));
  return { abi: a.abi, bytecode: a.bytecode };
}

/**
 * SOFTWARE passkey for the scripted demo: a P-256 key in .kerb/demo-passkey.json (gitignored), signing real
 * WebAuthn-format assertions. It exercises the same on-chain verifier as a hardware/platform passkey, but it is
 * NOT a hardware authenticator. The browser flow (navigator.credentials.get) is the frontend's job.
 */
export async function demoPasskey(): Promise<{ key: KeyObject; qx: Hex; qy: Hex }> {
  const file = '.kerb/demo-passkey.json';
  await mkdir('.kerb', { recursive: true });
  let jwk: JsonWebKey;
  if (existsSync(file)) jwk = JSON.parse(await readFile(file, 'utf8'));
  else {
    jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
    await writeFile(file, JSON.stringify(jwk), { mode: 0o600 });
  }
  const key = createPrivateKey({ key: jwk, format: 'jwk' });
  return { key, qx: toHex(Buffer.from(jwk.x!, 'base64url')), qy: toHex(Buffer.from(jwk.y!, 'base64url')) };
}

export const rpIdHash = () => toHex(createHash('sha256').update(RP_ID).digest());

export async function timedTx<T extends Hex>(label: string, send: () => Promise<T>) {
  const t0 = performance.now();
  const hash = await send();
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  const ms = Math.round(performance.now() - t0);
  const fheLogs = receipt.logs.filter((l) => l.address.toLowerCase() === EXECUTOR.toLowerCase()).length;
  const row = {
    label,
    txHash: hash,
    bscscan: scan(hash),
    status: receipt.status,
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: receipt.gasUsed.toString(),
    sendToReceiptMs: ms,
    fheExecutorLogs: fheLogs,
  };
  console.log(`  ${receipt.status === 'success' ? 'ok ' : 'REV'} ${label.padEnd(44)} gas=${row.gasUsed.padStart(9)}  ${ms} ms  ${row.bscscan}`);
  return { receipt, row };
}

/** Retry a decrypt until the coprocessor has produced the ciphertext; returns value + wall time. */
export async function timedDecrypt<T>(fn: () => Promise<T>, maxMs = 180_000): Promise<{ value: T; ms: number; attempts: number }> {
  const t0 = performance.now();
  let attempts = 0;
  let wait = 1_000;
  for (;;) {
    attempts++;
    try {
      return { value: await fn(), ms: Math.round(performance.now() - t0), attempts };
    } catch (e) {
      if (performance.now() - t0 > maxMs) throw e;
      await new Promise((r) => setTimeout(r, wait));
      wait = Math.min(wait * 2, 10_000);
    }
  }
}

export const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2);
