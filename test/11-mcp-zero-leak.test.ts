import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { SpendOutput, StatusOutput, createKerbMcpServer, type KerbBackend } from '../packages/mcp/src/server.ts';

const K = `0x${'aa'.repeat(32)}` as const;
const FORBIDDEN = /(maxPerTx|dailyBudget|spent|L_tx|L_day|frozen|softPaused|salt|vendor|budget|limit|remaining|cap)/i;

async function connect(backend: KerbBackend) {
  const server = createKerbMcpServer(backend);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const spendArgs = { url: 'https://merchant.example/data', purposeHash: `0x${'01'.repeat(32)}`, maxExpectedPrice: '1000' };

void describe('kerb-mcp zero-leak contract', function () {
  void it('exposes exactly kerb_spend_b402 and kerb_status without an escrow gateway', async function () {
    const c = await connect({ compartment: K, payB402: async () => ({ status: 'DEFERRED' }), status: async () => ({ active: true, cooldownSec: 0, nextNonce: 0 }) });
    const tools = (await c.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ['kerb_spend_b402', 'kerb_status']);
  });

  void it('with an escrow gateway: exactly 3 tools, and kerb_open_escrow is cut to the same strict schema', async function () {
    const c = await connect({
      compartment: K,
      payB402: async () => ({ status: 'DEFERRED' }),
      status: async () => ({ active: true, cooldownSec: 0, nextNonce: 0 }),
      openEscrowB402: async () => ({ status: 'APPROVAL_NEEDED', reqId: '3f1c2a8e-1111-4222-8333-444455556666', escrowId: '0x01', maxPerTx: 100, frozen: true }) as never,
    });
    const tools = (await c.listTools()).tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ['kerb_open_escrow', 'kerb_spend_b402', 'kerb_status']);
    const r = await c.callTool({ name: 'kerb_open_escrow', arguments: spendArgs });
    assert.deepEqual(r.structuredContent, { status: 'APPROVAL_NEEDED', reqId: '3f1c2a8e-1111-4222-8333-444455556666' });
    assert.equal(FORBIDDEN.test(JSON.stringify(r).replace(/kerb_\w+/g, '')), false);
    const boom = await connect({
      compartment: K,
      payB402: async () => ({ status: 'DEFERRED' }),
      status: async () => ({ active: true, cooldownSec: 0, nextNonce: 0 }),
      openEscrowB402: async () => {
        throw new Error('dailyBudget 250000000 exceeded, salt 0xdead');
      },
    });
    const e = await boom.callTool({ name: 'kerb_open_escrow', arguments: spendArgs });
    assert.deepEqual(e.structuredContent, { status: 'DEFERRED' });
  });

  void it('a backend that tries to leak policy numbers is cut down to the strict schema', async function () {
    const leaky = {
      compartment: K,
      payB402: async () => ({ status: 'APPROVAL_NEEDED', reqId: '3f1c2a8e-1111-4222-8333-444455556666', dailyBudget: 250_000_000n, spent: 7, salt: '0xdead' }) as never,
      status: async () => ({ active: true, cooldownSec: 0, nextNonce: 3, maxPerTx: 100 }) as never,
    } satisfies KerbBackend;
    const c = await connect(leaky);
    const r = await c.callTool({ name: 'kerb_spend_b402', arguments: spendArgs });
    const s = await c.callTool({ name: 'kerb_status', arguments: { compartmentId: K } });
    for (const out of [r, s]) {
      const text = JSON.stringify(out);
      assert.equal(FORBIDDEN.test(text.replace(/kerb_\w+/g, '')), false, text);
    }
    // only whitelisted fields are forwarded; the extra keys are dropped
    assert.deepEqual(r.structuredContent, { status: 'APPROVAL_NEEDED', reqId: '3f1c2a8e-1111-4222-8333-444455556666' });
    assert.deepEqual(s.structuredContent, { active: true, cooldownSec: 0, nextNonce: 3 });
  });

  void it('errors carrying policy numbers never reach the LLM', async function () {
    const c = await connect({
      compartment: K,
      payB402: async () => {
        throw new Error('revert: amount 150000000 > L_tx 100000000, S_k=240000000 of L_day=250000000, salt 0xbeef');
      },
      status: async () => {
        throw new Error('frozen=true dailyBudget=250000000');
      },
    });
    const r = await c.callTool({ name: 'kerb_spend_b402', arguments: spendArgs });
    const s = await c.callTool({ name: 'kerb_status', arguments: { compartmentId: K } });
    assert.deepEqual(r.structuredContent, { status: 'DEFERRED' });
    assert.deepEqual(s.structuredContent, { active: false, cooldownSec: 0, nextNonce: 0 });
    assert.equal(/[0-9]{6,}|L_tx|L_day|salt|frozen/.test(JSON.stringify([r, s])), false);
  });

  void it('valid outputs conform exactly to the declared schemas', async function () {
    const c = await connect({
      compartment: K,
      payB402: async () => ({ status: 'SETTLED', txHash: `0x${'ab'.repeat(32)}`, reqId: '3f1c2a8e-1111-4222-8333-444455556666', resource: '{"data":"ok"}' }),
      status: async () => ({ active: true, cooldownSec: 12, nextNonce: 4 }),
    });
    const r = await c.callTool({ name: 'kerb_spend_b402', arguments: spendArgs });
    SpendOutput.parse(r.structuredContent);
    const s = await c.callTool({ name: 'kerb_status', arguments: { compartmentId: K } });
    StatusOutput.parse(s.structuredContent);
    assert.equal((r.structuredContent as { status: string }).status, 'SETTLED');
  });

  void it('input validation rejects non-http URLs, non-integer prices, and prices above uint64 max', async function () {
    const c = await connect({ compartment: K, payB402: async () => ({ status: 'SETTLED' }), status: async () => ({ active: true, cooldownSec: 0, nextNonce: 0 }) });
    const bad1 = await c.callTool({ name: 'kerb_spend_b402', arguments: { ...spendArgs, url: 'file:///etc/passwd' } });
    const bad2 = await c.callTool({ name: 'kerb_spend_b402', arguments: { ...spendArgs, maxExpectedPrice: '1.5' } });
    const bad3 = await c.callTool({ name: 'kerb_spend_b402', arguments: { ...spendArgs, maxExpectedPrice: '18446744073709551616' } });
    const okMax = await c.callTool({ name: 'kerb_spend_b402', arguments: { ...spendArgs, maxExpectedPrice: '18446744073709551615' } });
    assert.equal(bad1.isError, true);
    assert.equal(bad2.isError, true);
    assert.equal(bad3.isError, true);
    assert.equal(okMax.isError, undefined);
  });
});
