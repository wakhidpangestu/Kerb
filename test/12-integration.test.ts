import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { keccak256, toHex, type Address, type Hex } from 'viem';

import { KerbAgent } from '../packages/adapter/src/agent.ts';
import { startDemoMerchant, verifySettlement } from '../packages/adapter/src/merchant.ts';
import { PriceGuard } from '../packages/adapter/src/priceGuard.ts';
import { JsonStore } from '../packages/adapter/src/store.ts';
import { VendorBook } from '../packages/adapter/src/vendorBook.ts';
import { KerbApi } from '../packages/api/src/server.ts';
import { createKerbMcpServer } from '../packages/mcp/src/server.ts';
import { K1, LOCAL_ACL, SALT, mockCrypto, standard } from '../test-utils/helpers.js';

const USDC = 1_000_000n;
const servers: { close: () => unknown }[] = [];
after(() => {
  for (const s of servers) s.close();
});

async function world(
  price: bigint,
  opts: { maxPerTx?: bigint; daily?: bigint; merchantVerify?: 'real' | 'reject'; fetchImpl?: typeof fetch; origins?: 'match' | 'mismatch' } = {},
) {
  const f = await standard(opts);
  const { agent, merchant, owner } = f.wallets;
  const merchantAddr = merchant.account.address;
  const chainId = await f.publicClient.getChainId();
  const merchantCrypto = mockCrypto(f.fhevm, merchantAddr);
  const ownerCrypto = mockCrypto(f.fhevm, owner.account.address);
  const agentCrypto = mockCrypto(f.fhevm, agent.account.address);

  const shop = await startDemoMerchant({
    port: 0,
    price,
    catId: 1,
    chainId,
    merchant: merchantAddr,
    resource: () => 'weather: sunny',
    verify: (invoice, txHash) =>
      opts.merchantVerify === 'reject' ? Promise.resolve({ ok: false, reason: 'MERCHANT_SAYS_NO' }) : verifySettlement({
        publicClient: f.publicClient as never,
        decryptor: merchantCrypto.decryptor,
        vault: f.vault.address,
        token: f.token.address,
        merchant: merchantAddr,
        invoice,
        txHash,
      }),
  });
  servers.push(shop.server);

  const api = new KerbApi({
    publicClient: f.publicClient as never,
    vault: f.vault.address,
    token: f.token.address,
    acl: LOCAL_ACL,
    ownerDecryptor: ownerCrypto.decryptor,
    merchant: { address: merchantAddr, decryptor: merchantCrypto.decryptor },
    ownerApiToken: 'owner-test-token',
    adapterApiToken: 'adapter-test-token',
  });

  const kerb = new KerbAgent({
    vault: f.vault.address,
    compartment: K1,
    publicClient: f.publicClient as never,
    walletClient: agent as never,
    encryptor: agentCrypto.encryptor,
    vendors: new VendorBook([
      {
        recipient: merchantAddr,
        catId: 1,
        salt: SALT,
        ...(opts.origins ? { origins: opts.origins === 'match' ? [new URL(shop.url).origin] : ['https://other-shop.example'] } : {}),
      },
    ]),
    store: await JsonStore.open(),
    priceGuard: new PriceGuard({ maxPriceJumpBps: 2_500 }),
    allowPrivateHosts: true, // local demo merchant on 127.0.0.1
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
    escalation: { notify: async (e) => api.addEscalation({ compartment: e.compartment, reason: e.reason, reqId: e.reqId, ...(e.txHash ? { txHash: e.txHash } : {}) }) },
  });
  return { f, shop, api, kerb, merchantAddr };
}

const purpose = keccak256(toHex('fetch weather for trip planning'));

void describe('E2E (mock chain): adapter + b402 merchant + API + kerb-mcp', function () {
  void it('within policy: SETTLED, merchant verified payment by decrypting with its own key', async function () {
    const { shop, kerb, f, merchantAddr } = await world(5n * USDC);
    const r = await kerb.payB402(shop.url, purpose, 10n * USDC);
    assert.equal(r.status, 'SETTLED');
    assert.match(r.resource ?? '', /sunny/);
    assert.match(r.txHash ?? '', /^0x[0-9a-f]{64}$/);
    const bal = (await f.token.read.confidentialBalanceOf([merchantAddr])) as Hex;
    assert.equal(await f.readAmount(bal), 5n * USDC);
  });

  void it('price guard: above maxExpectedPrice -> APPROVAL_NEEDED, no transaction sent', async function () {
    const { shop, kerb, f } = await world(50n * USDC);
    const before = await f.publicClient.getBlockNumber();
    const r = await kerb.payB402(shop.url, purpose, 10n * USDC);
    assert.equal(r.status, 'APPROVAL_NEEDED');
    assert.equal(r.txHash, undefined);
    assert.equal(await f.publicClient.getBlockNumber(), before);
  });

  void it('injected over-limit price (agent agrees, policy does not): on-chain pays 0, freezes, escalates FROZEN', async function () {
    const { shop, kerb, api, f } = await world(150n * USDC); // L_tx = 100
    const r = await kerb.payB402(shop.url, purpose, 1_000n * USDC); // prompt-injected agent accepts any price
    assert.equal(r.status, 'APPROVAL_NEEDED');
    assert.ok(r.txHash, 'a real tx was sent and settled 0');
    assert.equal((await f.clear(K1)).frozen, true);
    await api.sync();
    assert.ok(api.escalations.some((e) => e.reason === 'FROZEN' && e.txHash === r.txHash));
    assert.ok(api.escalations.some((e) => e.reason === 'NOT_SETTLED'));
    const ev = api.trace.find((t) => t.txHash === r.txHash && t.event === 'SpendSettled');
    assert.ok(ev && BigInt(ev.gasUsed) > 0n);
  });

  void it('ACL inspector: public/agent/merchant see no policy plaintext; owner (token) sees all', async function () {
    const { shop, kerb, api } = await world(5n * USDC);
    await kerb.payB402(shop.url, purpose, 10n * USDC);
    await api.sync();
    const base = await api.listen(0);
    servers.push({ close: () => void api.close() });
    const get = async (role: string, token?: string) => {
      const res = await fetch(`${base}/api/acl/${K1}?role=${role}`, token ? { headers: { authorization: `Bearer ${token}` } } : {});
      return { code: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    for (const role of ['public', 'agent']) {
      const { body } = await get(role);
      assert.equal(body.decrypted, null);
      assert.equal(/"(amount|policy)"/.test(JSON.stringify(body)), false);
    }
    const m = await get('merchant');
    assert.equal(m.body.policyAccess, 'NONE');
    assert.equal(/maxPerTx"\s*:\s*"\d|dailyBudget"\s*:\s*"\d/.test(JSON.stringify((m.body as { decrypted: unknown }).decrypted)), false);
    // without the owner token the API never decrypts on a party's behalf: handle only, amount null
    const mSettled = (m.body.decrypted as { settled: { amount: string | null; handle: string }[] }).settled[0]!;
    assert.equal(mSettled.amount, null);
    assert.match(mSettled.handle, /^0x[0-9a-fA-F]{64}$/);
    const mo = await get('merchant', 'owner-test-token');
    assert.equal(((mo.body.decrypted as { settled: { amount: string }[] }).settled[0]!).amount, (5n * USDC).toString());
    assert.equal((await get('owner')).code, 401);
    const o = await get('owner', 'owner-test-token');
    const pol = (o.body.decrypted as { policy: Record<string, string | boolean> }).policy;
    assert.equal(pol.maxPerTx, (100n * USDC).toString());
    assert.equal(pol.spentInWindow, (5n * USDC).toString());
    assert.equal(pol.frozen, false);

    const sse = await fetch(`${base}/api/trace`);
    const reader = sse.body!.getReader();
    const { value } = await reader.read();
    assert.match(new TextDecoder().decode(value), /event: kerb[\s\S]*"gasUsed":"\d+"/);
    await reader.cancel();
  });

  void it('kerb-mcp over the real adapter: SETTLED with only {status, txHash, reqId, resource}', async function () {
    const { shop, kerb } = await world(5n * USDC);
    const server = createKerbMcpServer({ compartment: K1, payB402: (u, p, m) => kerb.payB402(u, p, m), status: () => kerb.status() });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'agent', version: '0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const r = await client.callTool({ name: 'kerb_spend_b402', arguments: { url: shop.url, purposeHash: purpose, maxExpectedPrice: (10n * USDC).toString() } });
    const sc = r.structuredContent as Record<string, unknown>;
    assert.equal(sc.status, 'SETTLED');
    assert.deepEqual(Object.keys(sc).sort(), ['reqId', 'resource', 'status', 'txHash']);
    const s = await client.callTool({ name: 'kerb_status', arguments: { compartmentId: K1 } });
    assert.deepEqual(s.structuredContent, { active: true, cooldownSec: 0, nextNonce: 1 });
  });
});
void describe('Phase 3 hardening: no auto-retry, SSRF/redirect guard', function () {
  const nonceOf = async (f: Awaited<ReturnType<typeof standard>>) => ((await f.vault.read.getSession([K1])) as readonly unknown[])[6] as bigint;

  void it('merchant refuses after payment: APPROVAL_NEEDED with txHash, exactly one spend, no new h402', async function () {
    const { shop, kerb, f } = await world(5n * USDC, { merchantVerify: 'reject' });
    const r = await kerb.payB402(shop.url, purpose, 10n * USDC);
    assert.equal(r.status, 'APPROVAL_NEEDED');
    assert.ok(r.txHash);
    assert.equal(await nonceOf(f), 1n);
    assert.equal(shop.issued.size, 1, 'only one invoice was ever requested');
  });

  void it('merchant unreachable after payment: APPROVAL_NEEDED with txHash, no retry', async function () {
    let calls = 0;
    const flaky: typeof fetch = async (input, init) => {
      calls++;
      if (calls >= 2) throw new Error('ECONNRESET');
      return fetch(input, init);
    };
    const { shop, kerb, f } = await world(5n * USDC, { fetchImpl: flaky });
    const r = await kerb.payB402(shop.url, purpose, 10n * USDC);
    assert.equal(r.status, 'APPROVAL_NEEDED');
    assert.ok(r.txHash);
    assert.equal(calls, 2);
    assert.equal(await nonceOf(f), 1n);
  });

  void it('post-payment confirmation goes to the exact checked URL, query string included', async function () {
    const seen: string[] = [];
    const recording: typeof fetch = async (input, init) => {
      seen.push(String(input));
      return fetch(input, init);
    };
    const { shop, kerb } = await world(5n * USDC, { fetchImpl: recording });
    const url = `${shop.url}?city=jakarta&units=metric`;
    const r = await kerb.payB402(url, purpose, 10n * USDC);
    assert.equal(r.status, 'SETTLED');
    assert.deepEqual(seen, [url, url]);
  });

  void it('vendor origins: an invoice from a non-listed origin escalates before any tx; a listed origin settles', async function () {
    const off = await world(5n * USDC, { origins: 'mismatch' });
    const before = await off.f.publicClient.getBlockNumber();
    const r1 = await off.kerb.payB402(off.shop.url, purpose, 10n * USDC);
    assert.equal(r1.status, 'APPROVAL_NEEDED');
    assert.equal(r1.txHash, undefined);
    assert.equal(await nonceOf(off.f), 0n);
    assert.equal(await off.f.publicClient.getBlockNumber(), before);
    assert.ok(off.api.escalations.some((e) => e.reason === 'VENDOR_ORIGIN_MISMATCH'));

    const on = await world(5n * USDC, { origins: 'match' });
    const r2 = await on.kerb.payB402(on.shop.url, purpose, 10n * USDC);
    assert.equal(r2.status, 'SETTLED');
    assert.equal(await nonceOf(on.f), 1n);
  });

  void it('redirect from the merchant is refused before any payment', async function () {
    const redirecting: typeof fetch = async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } });
    const { kerb, f } = await world(5n * USDC, { fetchImpl: redirecting });
    const r = await kerb.payB402('http://127.0.0.1:9/x', purpose, 10n * USDC);
    assert.equal(r.status, 'DEFERRED');
    assert.equal(await nonceOf(f), 0n);
  });

  void it('private / loopback / non-http URLs are refused when allowPrivateHosts is off', async function () {
    const f = await standard();
    const kerb = new KerbAgent({
      vault: f.vault.address,
      compartment: K1,
      publicClient: f.publicClient as never,
      walletClient: f.wallets.agent as never,
      encryptor: mockCrypto(f.fhevm, f.wallets.agent.account.address).encryptor,
      vendors: new VendorBook(),
      store: await JsonStore.open(),
      fetchImpl: async () => {
        throw new Error('fetch must not be called');
      },
    });
    for (const u of ['http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://169.254.169.254/latest', 'http://[::1]/x', 'file:///etc/passwd', 'https://user:pw@8.8.8.8/x']) {
      const r = await kerb.payB402(u, purpose, 1n);
      assert.equal(r.status, 'DEFERRED', u);
    }
  });
});
void (null as unknown as Address);
