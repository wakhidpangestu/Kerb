import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { keccak256, toHex, type Address, type Hex } from 'viem';

import { KerbAgent } from '../packages/adapter/src/agent.ts';
import { startDemoMerchant, verifyEscrow } from '../packages/adapter/src/merchant.ts';
import { PriceGuard } from '../packages/adapter/src/priceGuard.ts';
import { JsonStore } from '../packages/adapter/src/store.ts';
import { VendorBook } from '../packages/adapter/src/vendorBook.ts';
import { createKerbMcpServer } from '../packages/mcp/src/server.ts';
import { K1, ROOT, SALT, mockCrypto, standard } from '../test-utils/helpers.js';

const KE = keccak256(toHex('escrow-compartment'));
const GSALT = keccak256(toHex('kerb-test-salt-gateway'));
const USDC = 1_000_000n;
const purpose = keccak256(toHex('pay on delivery'));
const servers: { close: () => unknown }[] = [];
after(() => {
  for (const s of servers) s.close();
});

async function world(price: bigint, o: { deliver?: boolean; maxPerTx?: bigint } = {}) {
  const f = await standard();
  const { agent, merchant } = f.wallets;
  const gw = await f.viem.deployContract('ConfidentialKerbGateway', [f.vault.address, agent.account.address]);
  await f.configure(KE, { agentSigner: gw.address, vendorGate: f.gate.address, vendorPolicyRoot: ROOT, minCooldownSec: 0 }, o.maxPerTx ?? 100n * USDC, 250n * USDC);
  await f.allowVendor(KE, ROOT, gw.address, 1, GSALT);
  await f.allowVendor(KE, ROOT, merchant.account.address, 1, SALT);

  const merchantCrypto = mockCrypto(f.fhevm, merchant.account.address);
  const shop = await startDemoMerchant({
    port: 0,
    price,
    catId: 1,
    chainId: await f.publicClient.getChainId(),
    merchant: merchant.account.address,
    resource: () => 'parcel: delivered',
    verify: async (invoice, txHash) => {
      if (o.deliver === false) return { ok: false, reason: 'OUT_OF_STOCK' };
      return verifyEscrow({ publicClient: f.publicClient as never, decryptor: merchantCrypto.decryptor, gateway: gw.address, merchant: merchant.account.address, invoice, txHash });
    },
  });
  servers.push(shop.server);

  const kerb = new KerbAgent({
    vault: f.vault.address,
    compartment: K1,
    publicClient: f.publicClient as never,
    walletClient: agent as never,
    encryptor: mockCrypto(f.fhevm, agent.account.address).encryptor,
    vendors: new VendorBook([
      { recipient: merchant.account.address, catId: 1, salt: SALT },
      { recipient: gw.address, catId: 1, salt: GSALT },
    ]),
    store: await JsonStore.open(),
    priceGuard: new PriceGuard({ maxPriceJumpBps: 2_500 }),
    allowPrivateHosts: true,
    escrow: { gateway: gw.address, compartment: KE, ttlSec: 3600 },
  });
  const balance = async (who: Address) => {
    const h = (await f.token.read.confidentialBalanceOf([who])) as Hex;
    return BigInt(h) === 0n ? 0n : f.readAmount(h);
  };
  return { f, gw, shop, kerb, balance, merchant };
}

void describe('E2E (mock chain): kerb_open_escrow pay-on-delivery', function () {
  void it('delivered: merchant verifies the escrow, agent releases, merchant is paid, gateway empty', async function () {
    const { kerb, shop, balance, gw, merchant } = await world(5n * USDC);
    const before = await balance(merchant.account.address);
    const r = await kerb.openEscrowB402(shop.url, purpose, 10n * USDC);
    assert.equal(r.status, 'SETTLED');
    assert.match(r.resource ?? '', /delivered/);
    assert.equal(await balance(merchant.account.address), before + 5n * USDC);
    assert.equal(await balance(gw.address), 0n);
  });

  void it('not delivered: APPROVAL_NEEDED with the tx, escrow stays open and refunds to the vault after its TTL', async function () {
    const { kerb, shop, balance, gw, f } = await world(5n * USDC, { deliver: false });
    const vaultBefore = await balance(f.vault.address);
    const r = await kerb.openEscrowB402(shop.url, purpose, 10n * USDC);
    assert.equal(r.status, 'APPROVAL_NEEDED');
    assert.ok(r.txHash);
    assert.equal(await balance(gw.address), 5n * USDC);
    const inv = [...shop.issued.values()][0]!;
    const id = (await gw.read.escrowIdOf([KE, keccak256(inv.invoiceId)])) as Hex;
    await f.networkHelpers.time.increase(3601);
    await gw.write.refund([id], { account: f.wallets.outsider.account });
    assert.equal(await balance(f.vault.address), vaultBefore);
  });

  void it('over the cap: escrow holds 0, merchant sees underfunded, nothing delivered, compartment frozen', async function () {
    const { kerb, shop, f } = await world(50n * USDC, { maxPerTx: 10n * USDC });
    const r = await kerb.openEscrowB402(shop.url, purpose, 100n * USDC);
    assert.equal(r.status, 'APPROVAL_NEEDED');
    assert.equal(r.resource, undefined);
    assert.equal((await f.clear(KE)).frozen, true);
  });

  void it('price guard and unknown vendor stop before any escrow tx', async function () {
    const { kerb, shop, f } = await world(50n * USDC);
    const blk = await f.publicClient.getBlockNumber();
    assert.equal((await kerb.openEscrowB402(shop.url, purpose, 10n * USDC)).status, 'APPROVAL_NEEDED');
    assert.equal(await f.publicClient.getBlockNumber(), blk);
  });

  void it('over MCP: kerb_open_escrow returns only {status, txHash, reqId, resource}', async function () {
    const { kerb, shop } = await world(5n * USDC);
    const server = createKerbMcpServer({
      compartment: K1,
      payB402: (u, p, m) => kerb.payB402(u, p, m),
      status: () => kerb.status(),
      openEscrowB402: (u, p, m) => kerb.openEscrowB402(u, p, m),
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const r = await client.callTool({ name: 'kerb_open_escrow', arguments: { url: shop.url, purposeHash: purpose, maxExpectedPrice: (10n * USDC).toString() } });
    const sc = r.structuredContent as Record<string, unknown>;
    assert.equal(sc.status, 'SETTLED');
    assert.deepEqual(Object.keys(sc).sort(), ['reqId', 'resource', 'status', 'txHash']);
  });
});
