/**
 * Read-only preflight before a Chain 97 redeploy + demo. Sends no transaction.
 *   node scripts/preflight-redeploy.ts
 * Prints tBNB balances (addresses only), the estimated deploy cost of the 3 contracts, and the real per-wallet cost
 * of the previous demo run (deployments/bsc-testnet-proof.json). Exits 1 if any wallet is short (with 25% buffer).
 */
import { readFile } from 'node:fs/promises';

import { encodeDeployData, formatEther, type Abi, type Address, type Hex } from 'viem';

import { CUSDC, ORIGIN, artifact, demoPasskey, publicClient, rpIdHash, wallet } from './lib/live.ts';

const BUFFER_NUM = 125n;
const roles = ['DEPLOYER', 'OWNER', 'AGENT', 'MERCHANT'] as const;
const addr = Object.fromEntries(roles.map((r) => [r, wallet(r).account.address])) as Record<(typeof roles)[number], Address>;

const chainId = await publicClient.getChainId();
if (chainId !== 97) throw new Error(`expected chain 97, got ${chainId}`);
const gasPrice = await publicClient.getGasPrice();
const pk = await demoPasskey();
const prev = JSON.parse(await readFile('deployments/bsc-testnet.json', 'utf8')) as { contracts: Record<string, { address: Address }> };

async function est(path: string, args: unknown[]) {
  const a = await artifact(path);
  const data = encodeDeployData({ abi: a.abi as Abi, bytecode: a.bytecode, args } as Parameters<typeof encodeDeployData>[0]);
  return publicClient.estimateGas({ account: addr.DEPLOYER, data });
}
const deployGas =
  (await est('auth/RIP7212PasskeyVerifier.sol/RIP7212PasskeyVerifier.json', [rpIdHash(), ORIGIN])) +
  (await est('KerbVault.sol/KerbVault.json', [CUSDC, prev.contracts.RIP7212PasskeyVerifier.address, addr.OWNER, pk.qx, pk.qy])) +
  (await est('gates/SaltedVendorGate.sol/SaltedVendorGate.json', [prev.contracts.KerbVault.address]));

const proof = JSON.parse(await readFile('deployments/bsc-testnet-proof.json', 'utf8')) as Record<string, unknown>;
const hashes = new Set<Hex>();
JSON.stringify(proof, (k, v) => {
  if (k === 'txHash' && typeof v === 'string' && /^0x[0-9a-f]{64}$/i.test(v)) hashes.add(v as Hex);
  return v;
});
const demoCost: Record<string, bigint> = Object.fromEntries(roles.map((r) => [r, 0n]));
const byAddr = Object.fromEntries(roles.map((r) => [addr[r].toLowerCase(), r]));
for (const h of hashes) {
  const [tx, rc] = await Promise.all([publicClient.getTransaction({ hash: h }), publicClient.getTransactionReceipt({ hash: h })]);
  const role = byAddr[tx.from.toLowerCase()];
  if (role) demoCost[role] += rc.gasUsed * rc.effectiveGasPrice;
}

const need: Record<string, bigint> = { ...demoCost, DEPLOYER: demoCost.DEPLOYER + deployGas * gasPrice };
let short = false;
console.log(`gasPrice ${formatEther(gasPrice, 'gwei')} gwei | deploy estimate ${deployGas} gas = ${formatEther(deployGas * gasPrice)} tBNB | previous demo txs ${hashes.size}`);
for (const r of roles) {
  const bal = await publicClient.getBalance({ address: addr[r] });
  const required = (need[r] * BUFFER_NUM) / 100n;
  const ok = bal >= required;
  if (!ok) short = true;
  console.log(`${r.padEnd(8)} ${addr[r]} balance ${formatEther(bal)} | needs ~${formatEther(required)} (incl. 25% buffer) ${ok ? 'OK' : `SHORT by ${formatEther(required - bal)} tBNB`}`);
}
process.exit(short ? 1 : 0);
