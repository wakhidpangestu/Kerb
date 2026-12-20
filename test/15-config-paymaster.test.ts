import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createPublicClient, createWalletClient, custom, keccak256, parseTransaction, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { KerbAgent } from '../packages/adapter/src/agent.ts';
import { checkVendorBook, loadProfile, redactUrls, resolveAgentSettings, rpcTransport, rpcUrls } from '../packages/adapter/src/config.ts';
import { Bep414Paymaster } from '../packages/adapter/src/paymaster.ts';
import { JsonStore } from '../packages/adapter/src/store.ts';
import { VendorBook } from '../packages/adapter/src/vendorBook.ts';

const DEF = 'https://bsc-testnet.bnbchain.org';

void describe('KERB_PROFILE and RPC failover', function () {
  void it('redactUrls keeps only the origin of every URL in a log message', function () {
    const msg = 'HTTP request failed.\nURL: https://bsc-testnet.nodereal.io/v1/abcdef123456?x=1\nStatus: 429';
    const out = redactUrls(msg);
    assert.equal(out, 'HTTP request failed.\nURL: https://bsc-testnet.nodereal.io\nStatus: 429');
    assert.equal(out.includes('abcdef123456'), false);
    assert.equal(redactUrls('see "https://u:pw@rpc.example:8545/key#f" and http://a.b/c'), 'see "https://rpc.example:8545" and http://a.b');
  });
  void it('retail is the default and keeps the current behaviour', function () {
    const s = resolveAgentSettings({}, DEF);
    assert.equal(s.profile.name, 'retail');
    assert.deepEqual(s.rpcUrls, [DEF]);
    assert.equal(s.maxPriceJumpBps, 2500);
    assert.equal(s.escalation, undefined);
    assert.equal(s.warmup, true);
    assert.equal(resolveAgentSettings({ KERB_ALLOW_PRIVATE_HOSTS: '1' }, DEF).allowPrivateHosts, true);
  });

  void it('enterprise rejects every loosened setting and names the rule, never the value', function () {
    const env = { KERB_PROFILE: 'enterprise', KERB_ALLOW_PRIVATE_HOSTS: '1', KERB_MAX_PRICE_JUMP_BPS: '5000', KERB_SKIP_WARMUP: '1', BSC_TESTNET_RPC_URL: 'https://secret-rpc.example/KEY123' };
    assert.throws(
      () => resolveAgentSettings(env, DEF),
      (e: Error) =>
        /KERB_API_URL and KERB_ADAPTER_API_TOKEN are required/.test(e.message) &&
        /KERB_ALLOW_PRIVATE_HOSTS=1 is not allowed/.test(e.message) &&
        /above 1000/.test(e.message) &&
        /at least 2 RPC URLs/.test(e.message) &&
        /KERB_SKIP_WARMUP=1/.test(e.message) &&
        !/KEY123|5000/.test(e.message),
    );
  });

  void it('enterprise with escalation and two RPCs passes', function () {
    const s = resolveAgentSettings(
      { KERB_PROFILE: 'enterprise', KERB_API_URL: 'http://127.0.0.1:8787', KERB_ADAPTER_API_TOKEN: 't', BSC_TESTNET_RPC_URLS: `${DEF}, https://b.example` },
      DEF,
    );
    assert.equal(s.maxPriceJumpBps, 1000);
    assert.deepEqual(s.rpcUrls, [DEF, 'https://b.example']);
    assert.deepEqual(s.escalation, { apiUrl: 'http://127.0.0.1:8787', token: 't' });
  });

  void it('enterprise requires origins on every vendor book entry; retail does not; excludeAddresses skips escrow gateway (BE-03)', function () {
    const salt = `0x${'01'.repeat(32)}` as const;
    const r = `0x${'ab'.repeat(20)}` as const;
    const gw = `0x${'cc'.repeat(20)}` as const;
    const bare = new VendorBook([{ recipient: r, catId: 1, salt }]);
    const pinned = new VendorBook([{ recipient: r, catId: 1, salt, origins: ['https://shop.example'] }]);
    const withGateway = new VendorBook([
      { recipient: r, catId: 1, salt, origins: ['https://shop.example'] },
      { recipient: gw, catId: 1, salt },
    ]);
    assert.equal(loadProfile('retail').requireVendorOrigins, false);
    assert.equal(loadProfile('enterprise').requireVendorOrigins, true);
    assert.doesNotThrow(() => checkVendorBook(loadProfile('retail'), bare));
    assert.throws(() => checkVendorBook(loadProfile('enterprise'), bare), /enterprise: every KERB_VENDOR_BOOK entry needs "origins"/);
    assert.doesNotThrow(() => checkVendorBook(loadProfile('enterprise'), pinned));
    assert.throws(() => checkVendorBook(loadProfile('enterprise'), withGateway), /enterprise: every KERB_VENDOR_BOOK entry needs "origins"/);
    assert.doesNotThrow(() => checkVendorBook(loadProfile('enterprise'), withGateway, [gw]));
  });

  void it('unknown profiles, half escalation config and sponsor-only without paymaster are rejected', function () {
    assert.throws(() => loadProfile('../../etc'), /retail or enterprise/);
    assert.throws(() => loadProfile('gold'), /retail or enterprise/);
    assert.throws(() => resolveAgentSettings({ KERB_API_URL: 'http://127.0.0.1:1' }, DEF), /both KERB_API_URL/);
    assert.throws(() => resolveAgentSettings({ KERB_SPONSOR_ONLY: '1' }, DEF), /needs KERB_PAYMASTER_RPC_URL/);
    assert.throws(() => rpcUrls({ BSC_TESTNET_RPC_URLS: 'ws://x' }, DEF), /http/);
  });

  void it('failover transport moves to the next RPC when the first is down', async function () {
    const calls: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = String(input instanceof Request ? input.url : input);
      calls.push(u);
      if (u.startsWith('https://down.example')) throw new TypeError('fetch failed');
      const { id } = JSON.parse(String(init?.body)) as { id: number };
      return new Response(JSON.stringify({ jsonrpc: '2.0', id, result: '0x61' }), { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const c = createPublicClient({ chain: bscTestnet, transport: rpcTransport(['https://down.example/', 'https://up.example/']) });
      assert.equal(await c.getChainId(), 97);
      assert.ok(calls.some((u) => u.startsWith('https://down.example')));
      assert.ok(calls.some((u) => u.startsWith('https://up.example')));
    } finally {
      globalThis.fetch = real;
    }
  });
});

// ---------------- BEP-414 paymaster (fake paymaster, fake chain) ----------------

const AGENT_KEY = `0x${'59'.repeat(32)}` as Hex;
const VAULT = '0x00000000000000000000000000000000000000aa' as Address;
const GATEWAY = '0x00000000000000000000000000000000000000cc' as Address;
const MERCHANT = '0x00000000000000000000000000000000000000bb' as Address;
const K = `0x${'11'.repeat(32)}` as Hex;
const KE = `0x${'12'.repeat(32)}` as Hex;
const SALT = `0x${'22'.repeat(32)}` as Hex;
const GSALT = `0x${'23'.repeat(32)}` as Hex;

function fakePaymaster(opts: { sponsorable?: boolean; sendFails?: boolean; down?: boolean }) {
  const seen: { method: string; params: unknown[] }[] = [];
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    if (opts.down) throw new TypeError('fetch failed');
    const { id, method, params } = JSON.parse(String(init.body)) as { id: number; method: string; params: unknown[] };
    seen.push({ method, params });
    const reply = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { status: 200 });
    if (method === 'pm_isSponsorable') return reply({ sponsorable: opts.sponsorable ?? true });
    if (method === 'eth_getTransactionCount') return reply('0x7');
    if (method === 'eth_sendRawTransaction') {
      if (opts.sendFails) return new Response('bad gateway', { status: 502 });
      return reply(keccak256(params[0] as Hex));
    }
    return reply(null);
  }) as unknown as typeof fetch;
  return { pm: new Bep414Paymaster({ rpcUrl: 'https://paymaster.example/KEY', fetchImpl }), seen };
}

/** Fake chain RPC: answers just what spendOnChain needs; counts self-paid sends. */
function fakeChain() {
  const sent: string[] = [];
  const estimateGasParams: Record<string, unknown>[] = [];
  const request = async ({ method, params }: { method: string; params?: unknown }) => {
    switch (method) {
      case 'eth_chainId':
        return '0x61';
      case 'eth_call':
        // getSession(k): nonce 0, active
        return `0x${'0'.repeat(64 * 6)}${'0'.repeat(63)}1${'0'.repeat(64 * 2)}`;
      case 'eth_getBlockByNumber':
        return { number: '0x1', timestamp: '0x64', hash: `0x${'00'.repeat(32)}`, transactions: [], baseFeePerGas: '0x0' };
      case 'eth_estimateGas':
        estimateGasParams.push(((params as unknown[])?.[0] ?? {}) as Record<string, unknown>);
        return '0x100000';
      case 'eth_getTransactionCount':
        return '0x0';
      case 'eth_gasPrice':
        return '0x3b9aca00';
      case 'eth_sendRawTransaction':
        sent.push(method);
        return `0x${'cd'.repeat(32)}`;
      case 'eth_getTransactionReceipt':
        return null;
      case 'eth_blockNumber':
        return '0x1';
      default:
        throw new Error(`unexpected ${method}`);
    }
  };
  return { transport: custom({ request }), sent, estimateGasParams };
}

async function agentWith(pmOpts: Parameters<typeof fakePaymaster>[0], sponsorOnly = false, extra: { fetchImpl?: typeof fetch; allowPrivateHosts?: boolean } = {}) {
  const chain = fakeChain();
  const { pm, seen } = fakePaymaster(pmOpts);
  const account = privateKeyToAccount(AGENT_KEY);
  const publicClient = createPublicClient({ chain: bscTestnet, transport: chain.transport });
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport: chain.transport });
  const escalations: { reason: string }[] = [];
  const agent = new KerbAgent({
    vault: VAULT,
    compartment: K,
    publicClient: publicClient as never,
    walletClient,
    encryptor: { encryptU64: async () => ({ handle: `0x${'33'.repeat(32)}` as Hex, inputProof: '0x01' as Hex }) },
    vendors: new VendorBook([
      { recipient: MERCHANT, catId: 1, salt: SALT },
      { recipient: GATEWAY, catId: 1, salt: GSALT },
    ]),
    store: await JsonStore.open(),
    escalation: {
      notify: async (e) => {
        escalations.push({ reason: e.reason });
      },
    },
    paymaster: pm,
    sponsorOnly,
    escrow: { gateway: GATEWAY, compartment: KE, ttlSec: 3600 },
    receiptTimeoutMs: 200,
    ...extra,
  });
  const spend = () => agent.spendOnChain({ recipient: MERCHANT, catId: 1, amount: 5n, h402: `0x${'44'.repeat(32)}` as Hex });
  const openEscrow = () => agent.openEscrowOnChain({ recipient: MERCHANT, catId: 1, amount: 5n, h402: `0x${'45'.repeat(32)}` as Hex });
  const releaseEscrow = () => agent.releaseEscrow(`0x${'46'.repeat(32)}` as Hex);
  return { agent, seen, chain, spend, openEscrow, releaseEscrow, escalations };
}

void describe('BEP-414 paymaster: sponsored spend gas', function () {
  void it('sponsored: gasPrice 0, paymaster nonce, sent to the paymaster only, public RPC untouched', async function () {
    const { seen, chain, spend } = await agentWith({ sponsorable: true });
    // receipt never arrives in the fake chain, so the outcome is TX_UNCONFIRMED with the locally computed hash
    await assert.rejects(spend(), (e: { code: string; txHash: Hex }) => e.code === 'TX_UNCONFIRMED' && /^0x[0-9a-f]{64}$/.test(e.txHash));
    assert.deepEqual(seen.map((s) => s.method), ['pm_isSponsorable', 'eth_getTransactionCount', 'eth_sendRawTransaction']);
    const tx = parseTransaction(seen[2]!.params[0] as Hex);
    assert.equal(tx.type, 'legacy');
    assert.equal(tx.gasPrice ?? 0n, 0n);
    assert.equal('maxFeePerGas' in tx && tx.maxFeePerGas !== undefined, false);
    assert.equal(tx.nonce, 7);
    assert.equal(tx.to?.toLowerCase(), VAULT);
    assert.equal(chain.sent.length, 0, 'never also broadcast on the public RPC');
    const q = seen[0]!.params[0] as Record<string, string>;
    assert.deepEqual(Object.keys(q).sort(), ['data', 'from', 'gas', 'to', 'value']);
  });

  void it('paymaster send fails: TX_UNCONFIRMED with the tx hash, never re-sent or self-paid', async function () {
    const { seen, chain, spend } = await agentWith({ sponsorable: true, sendFails: true });
    await assert.rejects(spend(), (e: { code: string; txHash?: Hex }) => e.code === 'TX_UNCONFIRMED' && !!e.txHash);
    assert.equal(seen.filter((s) => s.method === 'eth_sendRawTransaction').length, 1);
    assert.equal(chain.sent.length, 0);
  });

  void it('not sponsorable: agent pays its own gas; with sponsorOnly: refused before any broadcast', async function () {
    const a = await agentWith({ sponsorable: false });
    await assert.rejects(a.spend(), (e: { code: string }) => e.code === 'TX_UNCONFIRMED');
    assert.equal(a.chain.sent.length, 1, 'self-paid on the public RPC');
    assert.equal(a.seen.some((s) => s.method === 'eth_sendRawTransaction'), false);

    const b = await agentWith({ sponsorable: false }, true);
    await assert.rejects(b.spend(), (e: { code: string }) => e.code === 'NOT_SPONSORED');
    assert.equal(b.chain.sent.length, 0);
  });

  void it('paymaster unreachable: falls back to self-paid, or refuses with sponsorOnly', async function () {
    const a = await agentWith({ down: true });
    await assert.rejects(a.spend(), (e: { code: string }) => e.code === 'TX_UNCONFIRMED');
    assert.equal(a.chain.sent.length, 1);
    const b = await agentWith({ down: true }, true);
    await assert.rejects(b.spend(), (e: { code: string }) => e.code === 'NOT_SPONSORED');
    assert.equal(b.chain.sent.length, 0);
  });

  void it('openEscrowOnChain routes through the paymaster and respects sponsorOnly', async function () {
    const a = await agentWith({ sponsorable: true });
    await assert.rejects(a.openEscrow(), (e: { code: string; txHash: Hex }) => e.code === 'TX_UNCONFIRMED' && /^0x[0-9a-f]{64}$/.test(e.txHash));
    assert.deepEqual(a.seen.map((s) => s.method), ['pm_isSponsorable', 'eth_getTransactionCount', 'eth_sendRawTransaction']);
    const tx = parseTransaction(a.seen[2]!.params[0] as Hex);
    assert.equal(tx.gasPrice ?? 0n, 0n);
    assert.equal(tx.to?.toLowerCase(), GATEWAY);
    assert.equal(a.chain.sent.length, 0);

    const b = await agentWith({ sponsorable: false }, true);
    await assert.rejects(b.openEscrow(), (e: { code: string }) => e.code === 'NOT_SPONSORED');
    assert.equal(b.chain.sent.length, 0);
  });

  void it('releaseEscrow routes through the paymaster, respects sponsorOnly, and passes gasPrice 0 to estimateGas (BE-02, BE-07)', async function () {
    const a = await agentWith({ sponsorable: true });
    await assert.rejects(a.releaseEscrow(), (e: { code: string; txHash?: Hex }) => e.code === 'RELEASE_FAILED' && !!e.txHash);
    assert.deepEqual(a.seen.map((s) => s.method), ['pm_isSponsorable', 'eth_getTransactionCount', 'eth_sendRawTransaction']);
    assert.equal(a.chain.estimateGasParams.length, 1);
    assert.equal(a.chain.estimateGasParams[0]!.gasPrice, '0x0');
    const tx = parseTransaction(a.seen[2]!.params[0] as Hex);
    assert.equal(tx.gasPrice ?? 0n, 0n);
    assert.equal(tx.to?.toLowerCase(), GATEWAY);
    assert.equal(a.chain.sent.length, 0);

    const b = await agentWith({ sponsorable: false }, true);
    await assert.rejects(b.releaseEscrow(), (e: { code: string }) => e.code === 'NOT_SPONSORED');
    assert.equal(b.chain.sent.length, 0);
  });

  void it('openEscrowOnChain and openEscrowB402 reject recipient === escrow.gateway with INVALID_MERCHANT (BE-03)', async function () {
    const a = await agentWith({ sponsorable: true });
    await assert.rejects(
      a.agent.openEscrowOnChain({ recipient: GATEWAY, catId: 1, amount: 5n, h402: `0x${'47'.repeat(32)}` as Hex }),
      (e: { code: string }) => e.code === 'INVALID_MERCHANT',
    );
    assert.equal(a.seen.length, 0);

    const b = await agentWith(
      { sponsorable: true },
      false,
      {
        allowPrivateHosts: true,
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              invoiceId: `0x${'48'.repeat(32)}`,
              price: '5',
              recipient: GATEWAY,
              catId: 1,
              chainId: 97,
            }),
            { status: 402, headers: { 'content-type': 'application/json' } },
          )) as unknown as typeof fetch,
      },
    );
    const out = await b.agent.openEscrowB402('http://127.0.0.1:9999/item', `0x${'99'.repeat(32)}` as Hex, 100n);
    assert.equal(out.status, 'APPROVAL_NEEDED');
    assert.deepEqual(b.escalations, [{ reason: 'INVALID_MERCHANT' }]);
    assert.equal(b.seen.length, 0);
    assert.equal(b.chain.sent.length, 0);
  });
});
