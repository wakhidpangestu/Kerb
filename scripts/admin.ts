#!/usr/bin/env node
/**
 * Owner admin CLI for KerbVault on chain 97. Every action is authorised by the owner's Passkey (here the software
 * demo key in .kerb/demo-passkey.json) and submitted by a gas-only relayer (KERB_ADMIN_RELAYER_PRIVATE_KEY, else
 * DEPLOYER_PRIVATE_KEY). Never prints a value read from .env; only derived addresses, challenges and tx hashes.
 *
 *   node scripts/admin.ts info
 *   node scripts/admin.ts prepare '<action json>'      # read-only: the challenge the Passkey would sign
 *   node scripts/admin.ts submit  '<action json>'      # SENDS A TESTNET TX
 *
 * Actions: {"op":"unfreezeSession","k":"0x.."} | {"op":"setEmergencyPause","paused":true}
 *   | {"op":"grantAuditorAccess","k":"0x..","auditor":"0x.."} | {"op":"rotatePasskey","qx":"0x..","qy":"0x.."}
 *   | {"op":"setVendorCommitments","gate":"0x..","policyRoot":"0x..","commitments":["0x.."],"allowed":true}
 *   | {"op":"configureSession","k":"0x..","cfg":{...},"maxPerTx":"<base units>","dailyBudget":"<base units>"}
 *     (caps are encrypted here for userAddress = relayer, then sent as ciphertext)
 */
import { readFile } from 'node:fs/promises';

import { createWalletClient, getAddress, http, toHex, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { AdminError, AdminOp, AdminRelay } from '../packages/api/src/admin.ts';
import { RPC, ORIGIN, RP_ID, demoPasskey, json, publicClient, scan, zamaFor } from './lib/live.ts';
import { signAssertion } from './lib/webauthn.ts';

const [cmd, raw] = process.argv.slice(2);
if (!cmd || !['info', 'prepare', 'submit'].includes(cmd)) {
  console.error('usage: node scripts/admin.ts info | prepare <json> | submit <json>');
  process.exit(2);
}

async function vaultAddress(): Promise<Address> {
  if (process.env.KERB_VAULT_ADDRESS) return getAddress(process.env.KERB_VAULT_ADDRESS);
  const d = JSON.parse(await readFile('deployments/bsc-testnet.json', 'utf8')) as { contracts?: Record<string, string | { address: string }> };
  const v = d.contracts?.KerbVault;
  const a = typeof v === 'string' ? v : v?.address;
  if (!a) throw new Error('KerbVault address not found (set KERB_VAULT_ADDRESS)');
  return getAddress(a);
}

function relayerKey(): Hex {
  for (const n of ['KERB_ADMIN_RELAYER_PRIVATE_KEY', 'DEPLOYER_PRIVATE_KEY']) {
    const v = process.env[n];
    if (v && /^0x[0-9a-fA-F]{64}$/.test(v)) return v as Hex;
  }
  throw new Error('missing or malformed KERB_ADMIN_RELAYER_PRIVATE_KEY / DEPLOYER_PRIVATE_KEY (value not shown)');
}

const walletClient = createWalletClient({ account: privateKeyToAccount(relayerKey()), chain: bscTestnet, transport: http(RPC) });
const vault = await vaultAddress();
const relay = new AdminRelay({ publicClient: publicClient as never, walletClient, vault });
console.error(`[admin] vault ${vault} relayer ${relay.relayer} rp ${RP_ID} ${ORIGIN}`);

if (cmd === 'info') {
  console.log(json(await relay.info()));
  process.exit(0);
}

let input = JSON.parse(raw ?? '') as Record<string, unknown>;
if (input.op === 'configureSession' && 'maxPerTx' in input) {
  const sdk = zamaFor(walletClient as never);
  const enc = await sdk.encrypt({
    values: [
      { value: BigInt(String(input.maxPerTx)), type: 'euint64' },
      { value: BigInt(String(input.dailyBudget)), type: 'euint64' },
    ],
    contractAddress: vault,
    userAddress: relay.relayer,
  });
  const { maxPerTx: _a, dailyBudget: _b, ...rest } = input;
  input = { ...rest, extMaxPerTx: toHex(enc.encryptedValues[0]!), extDailyBudget: toHex(enc.encryptedValues[1]!), inputProof: toHex(enc.inputProof) };
  sdk.terminate();
}
const action = AdminOp.parse(input);
const prep = await relay.prepare(action);
console.log(json(prep));
if (cmd === 'prepare') process.exit(0);

const { key, qx, qy } = await demoPasskey();
const info = await relay.info();
if (info.passkey.qx.toLowerCase() !== qx.toLowerCase() || info.passkey.qy.toLowerCase() !== qy.toLowerCase()) {
  throw new Error('the local demo passkey is not the one registered on the vault');
}
try {
  const r = await relay.submit(action, signAssertion(key, prep.challenge, RP_ID, ORIGIN));
  console.log(json({ ok: true, ...r, bscscan: scan(r.txHash) }));
} catch (e) {
  if (e instanceof AdminError) {
    console.error(`[admin] ${e.code}${e.txHash ? ` ${scan(e.txHash)}` : ''}`);
    process.exit(1);
  }
  throw e;
}
