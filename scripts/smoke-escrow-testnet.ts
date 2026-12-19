/**
 * Live smoke test on BSC Testnet (97) for the post-proof features. SENDS TESTNET TXS.
 *   npm run compile && node scripts/deploy-gateway-testnet.ts && node scripts/smoke-escrow-testnet.ts
 * Exercises, against the live KerbVault + the deployed ConfidentialKerbGateway:
 *   - owner admin relay over HTTP (packages/api /api/admin/*): configureSession + setVendorCommitments, Passkey-signed,
 *     relayer (DEPLOYER) pays the gas
 *   - kerb_open_escrow path (KerbAgent.openEscrowB402): delivered -> released to the merchant
 *   - undelivered escrow -> APPROVAL_NEEDED, escalation delivered to the owner API over HTTP, owner Passkey refund
 * Writes deployments/bsc-testnet-smoke.json. Prints only derived addresses, tx hashes and pass/fail; never a .env value.
 */
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { getAbiItem, keccak256, toFunctionSelector, toHex, type Address, type Hex } from 'viem';

import { ConfidentialKerbGatewayAbi } from '../packages/adapter/src/abi/ConfidentialKerbGateway.ts';
import { KerbAgent } from '../packages/adapter/src/agent.ts';
import { zamaDecryptor, zamaEncryptor, type ZamaSdkLike } from '../packages/adapter/src/crypto.ts';
import { HttpEscalationSink } from '../packages/adapter/src/escalation.ts';
import { startDemoMerchant, verifyEscrow } from '../packages/adapter/src/merchant.ts';
import { PriceGuard } from '../packages/adapter/src/priceGuard.ts';
import { JsonStore } from '../packages/adapter/src/store.ts';
import { VendorBook } from '../packages/adapter/src/vendorBook.ts';
import { AdminRelay } from '../packages/api/src/admin.ts';
import { KerbApi } from '../packages/api/src/server.ts';
import { ACL, CUSDC, ORIGIN, RP_ID, demoPasskey, json, publicClient, scan, timedDecrypt, timedTx, wallet, zamaFor } from './lib/live.ts';
import { signAssertion } from './lib/webauthn.ts';

type Row = Record<string, unknown>;
const out: { meta: Row; txs: Row[]; checks: Row[] } = { meta: {}, txs: [], checks: [] };
const check = (name: string, pass: boolean, detail: Row = {}) => {
  out.checks.push({ name, pass, ...detail });
  console.log(`  ${pass ? 'PASS' : 'FAIL'} ${name}`);
  if (!pass) process.exitCode = 1;
};
const txRow = async (label: string, hash: Hex | undefined) => {
  if (!hash) return;
  const r = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  out.txs.push({ label, txHash: hash, bscscan: scan(hash), status: r.status, blockNumber: r.blockNumber.toString(), gasUsed: r.gasUsed.toString() });
  console.log(`  ${r.status === 'success' ? 'ok ' : 'REV'} ${label.padEnd(48)} gas=${r.gasUsed.toString().padStart(9)}  ${scan(hash)}`);
};

const chainId = await publicClient.getChainId();
if (chainId !== 97) throw new Error(`expected chain 97, got ${chainId}`);
const dep = JSON.parse(await readFile('deployments/bsc-testnet.json', 'utf8'));
const VAULT = dep.contracts.KerbVault.address as Address;
const GATE = dep.contracts.SaltedVendorGate.address as Address;
const GATEWAY = (JSON.parse(await readFile('deployments/bsc-testnet-gateway.json', 'utf8')) as { ConfidentialKerbGateway: { address: Address } }).ConfidentialKerbGateway.address;

const relayer = wallet('DEPLOYER');
const agent = wallet('AGENT');
const merchant = wallet('MERCHANT');
const sdkRelayer = zamaFor(relayer) as unknown as ZamaSdkLike & { terminate(): void };
const sdkAgent = zamaFor(agent) as unknown as ZamaSdkLike & { terminate(): void };
const sdkMerchant = zamaFor(merchant) as unknown as ZamaSdkLike & { terminate(): void };
const pk = await demoPasskey();
const C = (n: number) => BigInt(Math.round(n * 1e6));
out.meta = { startedAt: new Date().toISOString(), chainId, vault: VAULT, gate: GATE, gateway: GATEWAY, relayer: relayer.account.address, agent: agent.account.address, merchant: merchant.account.address };
console.log(`vault ${VAULT}\ngateway ${GATEWAY}\nrelayer ${relayer.account.address}\nagent ${agent.account.address}\nmerchant ${merchant.account.address}`);

// ------------------------------------------------------------------ owner API with admin relay + escalation intake
const ownerToken = toHex(randomBytes(24));
const adapterToken = toHex(randomBytes(24));
const relay = new AdminRelay({ publicClient: publicClient as never, walletClient: relayer as never, vault: VAULT });
const api = new KerbApi({ publicClient: publicClient as never, vault: VAULT, token: CUSDC, acl: ACL, ownerApiToken: ownerToken, adapterApiToken: adapterToken, admin: relay, fromBlock: await publicClient.getBlockNumber(), pollMs: 600_000 });
const base = await api.listen(0);
const call = async (path: string, body: unknown) => {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` }, body: JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)) });
  return { code: res.status, body: (await res.json()) as Record<string, unknown> };
};
const admin = async (label: string, action: Record<string, unknown>) => {
  const prep = await call('/api/admin/prepare', action);
  if (prep.code !== 200) throw new Error(`prepare ${label}: HTTP ${prep.code}`);
  const sub = await call('/api/admin/submit', { action, passkey: signAssertion(pk.key, prep.body.challenge as Hex, RP_ID, ORIGIN) });
  check(`admin relay over HTTP: ${label}`, sub.code === 200, { http: sub.code });
  await txRow(`admin relay: ${label}`, sub.body.txHash as Hex | undefined);
};

console.log('\n[setup] escrow compartment via the admin relay (Passkey-signed, relayer pays gas)');
const KE = keccak256(toHex(`kerb-escrow-smoke-${Date.now()}`));
const ROOT = keccak256(toHex('kerb-escrow-smoke-policy-v1'));
{
  const enc = await sdkRelayer.encrypt({
    values: [
      { value: C(2), type: 'euint64' },
      { value: C(5), type: 'euint64' },
    ],
    contractAddress: VAULT,
    userAddress: relayer.account.address,
  });
  const hx = (v: Hex | Uint8Array) => (typeof v === 'string' ? v : toHex(v));
  await admin('configureSession (escrow k, agentSigner = gateway, L_tx=2 L_day=5)', {
    op: 'configureSession',
    k: KE,
    cfg: { agentSigner: GATEWAY, vendorGate: GATE, vendorPolicyRoot: ROOT, minCooldownSec: 0 },
    extMaxPerTx: hx(enc.encryptedValues[0]!),
    extDailyBudget: hx(enc.encryptedValues[1]!),
    inputProof: hx(enc.inputProof),
  });
}
const salts = { gateway: toHex(randomBytes(32)), merchant: toHex(randomBytes(32)) };
await admin('setVendorCommitments (gateway + merchant)', {
  op: 'setVendorCommitments',
  gate: GATE,
  policyRoot: ROOT,
  commitments: [VendorBook.commitment(KE, GATEWAY, 1, salts.gateway), VendorBook.commitment(KE, merchant.account.address, 1, salts.merchant)],
  allowed: true,
});
await mkdir('.kerb', { recursive: true });
const vendorFile = '.kerb/vendors-escrow-smoke.json';
await writeFile(vendorFile, JSON.stringify([{ recipient: GATEWAY, catId: 1, salt: salts.gateway }, { recipient: merchant.account.address, catId: 1, salt: salts.merchant }]), { mode: 0o600 });

// ------------------------------------------------------------------ merchants + agent
const merchantDec = zamaDecryptor(sdkMerchant);
const verify = (invoice: Parameters<typeof verifyEscrow>[0]['invoice'], txHash: Hex) =>
  timedDecrypt(() =>
    verifyEscrow({ publicClient: publicClient as never, decryptor: merchantDec, gateway: GATEWAY, merchant: merchant.account.address, invoice, txHash }).then((r) => {
      if (!r.ok && r.reason !== 'UNDERFUNDED' && r.reason !== 'NO_MATCHING_ESCROW') throw new Error(r.reason);
      return r;
    }),
  ).then((t) => t.value);
const shopOk = await startDemoMerchant({ port: 0, price: C(1), catId: 1, chainId, merchant: merchant.account.address, resource: () => 'escrow delivery: ok', verify });
const shopNo = await startDemoMerchant({ port: 0, price: C(1), catId: 1, chainId, merchant: merchant.account.address, resource: () => 'never sent', verify: async () => ({ ok: false, reason: 'OUT_OF_STOCK' }) });

const kerb = new KerbAgent({
  vault: VAULT,
  compartment: KE,
  publicClient: publicClient as never,
  walletClient: agent as never,
  encryptor: zamaEncryptor(sdkAgent),
  vendors: await VendorBook.fromFile(vendorFile),
  store: await JsonStore.open('.kerb/adapter-store-escrow-smoke.json'),
  priceGuard: new PriceGuard({ maxPriceJumpBps: 50_000 }),
  allowPrivateHosts: true, // local demo merchants on 127.0.0.1 only
  escalation: new HttpEscalationSink({ apiUrl: base, token: adapterToken }),
  escrow: { gateway: GATEWAY, compartment: KE, ttlSec: 3600 },
  receiptTimeoutMs: 180_000,
});
const purpose = keccak256(toHex('escrow smoke: pay on delivery'));
const escrowState = async (h402: Hex) => {
  const id = (await publicClient.readContract({ address: GATEWAY, abi: ConfidentialKerbGatewayAbi, functionName: 'escrowIdOf', args: [KE, h402] })) as Hex;
  const e = (await publicClient.readContract({ address: GATEWAY, abi: ConfidentialKerbGatewayAbi, functionName: 'getEscrow', args: [id] })) as readonly unknown[];
  return { id, state: Number(e[3]) };
};
const lastInvoiceH402 = (shop: Awaited<ReturnType<typeof startDemoMerchant>>) => keccak256([...shop.issued.values()].at(-1)!.invoiceId);

console.log('\n[escrow] delivered -> agent releases to the merchant');
const t1 = performance.now();
const r1 = await kerb.openEscrowB402(shopOk.url, purpose, C(1));
console.log(`  ${r1.status} in ${Math.round(performance.now() - t1)} ms`);
await txRow('gateway.openEscrow -> KerbVault.spend (delivered)', r1.txHash);
const s1 = await escrowState(lastInvoiceH402(shopOk));
check('kerb_open_escrow delivered: SETTLED with the resource', r1.status === 'SETTLED' && /delivery: ok/.test(r1.resource ?? ''));
check('escrow released to the merchant (state Released)', s1.state === 2, { escrowId: s1.id });

console.log('\n[escrow] not delivered -> APPROVAL_NEEDED, escalation to the owner API, owner Passkey refund');
const r2 = await kerb.openEscrowB402(shopNo.url, purpose, C(1));
await txRow('gateway.openEscrow -> KerbVault.spend (undelivered)', r2.txHash);
const s2 = await escrowState(lastInvoiceH402(shopNo));
check('undelivered: APPROVAL_NEEDED with the tx hash', r2.status === 'APPROVAL_NEEDED' && !!r2.txHash);
check('undelivered escrow stays open', s2.state === 1, { escrowId: s2.id });
check('escalation NOT_DELIVERED reached the owner API over HTTP', api.escalations.some((e) => e.reason === 'NOT_DELIVERED' && e.txHash === r2.txHash));
{
  const sel = toFunctionSelector(getAbiItem({ abi: ConfidentialKerbGatewayAbi, name: 'ownerRefund' }) as never);
  const ch = (await publicClient.readContract({ address: GATEWAY, abi: ConfidentialKerbGatewayAbi, functionName: 'ownerChallenge', args: [sel, s2.id] })) as Hex;
  const { receipt, row } = await timedTx('gateway.ownerRefund (Passkey) -> vault', () =>
    relayer.writeContract({ address: GATEWAY, abi: ConfidentialKerbGatewayAbi, functionName: 'ownerRefund', args: [s2.id, signAssertion(pk.key, ch, RP_ID, ORIGIN)] }),
  );
  out.txs.push(row);
  check('owner Passkey refund returned the escrow to the vault (state Refunded)', receipt.status === 'success' && (await escrowState(lastInvoiceH402(shopNo))).state === 3);
}

out.meta.finishedAt = new Date().toISOString();
await writeFile('deployments/bsc-testnet-smoke.json', json(out));
console.log(`\n${out.checks.filter((c) => c.pass).length}/${out.checks.length} checks passed. wrote deployments/bsc-testnet-smoke.json`);
await api.close();
for (const s of [shopOk, shopNo]) s.server.close();
for (const s of [sdkRelayer, sdkAgent, sdkMerchant]) s.terminate();
process.exit();
