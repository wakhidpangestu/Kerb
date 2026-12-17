import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { parseInvoice } from '../packages/adapter/src/b402.ts';
import { SerialQueue } from '../packages/adapter/src/nonceQueue.ts';
import { PriceGuard } from '../packages/adapter/src/priceGuard.ts';
import { JsonStore, assertNoSecrets } from '../packages/adapter/src/store.ts';
import { VendorBook } from '../packages/adapter/src/vendorBook.ts';

void describe('adapter: deterministic price guard (Patch 6)', function () {
  const ep = PriceGuard.endpointKey('https://api.example.com/v1/data?q=1');
  void it('fixed-price API never trips (no MAD / zero-spread division)', function () {
    const g = new PriceGuard({ maxPriceJumpBps: 0 });
    for (let i = 0; i < 50; i++) {
      assert.deepEqual(g.check(ep, 10_000n, 20_000n), { ok: true });
      g.accept(ep, 10_000n);
    }
  });
  void it('price above maxExpectedPrice escalates', function () {
    assert.deepEqual(new PriceGuard().check(ep, 20_001n, 20_000n), { ok: false, reason: 'ABOVE_MAX' });
  });
  void it('jump beyond maxPriceJumpBps over last accepted escalates; within passes', function () {
    const g = new PriceGuard({ maxPriceJumpBps: 2_500 });
    g.accept(ep, 10_000n);
    assert.deepEqual(g.check(ep, 12_500n, 1_000_000n), { ok: true });
    assert.deepEqual(g.check(ep, 12_501n, 1_000_000n), { ok: false, reason: 'PRICE_JUMP' });
  });
  void it('endpoint key ignores query string', function () {
    assert.equal(ep, 'https://api.example.com/v1/data');
  });
});

void describe('adapter: zero-secret store', function () {
  void it('rejects secret-looking keys anywhere in a record', async function () {
    assert.throws(() => assertNoSecrets({ a: { vendorSalt: '0x' } }), /secret-looking/);
    assert.throws(() => assertNoSecrets({ privateKey: 'x' }), /secret-looking/);
    const s = await JsonStore.open();
    await assert.rejects(s.addSpend({ reqId: '1', createdAt: '', url: '', purposeHash: '', status: 'DEFERRED', salt: 'x' } as never));
  });
  void it('persists spend log + price-guard state without secrets', async function () {
    const dir = await mkdtemp(join(tmpdir(), 'kerb-'));
    const file = join(dir, 'store.json');
    const s = await JsonStore.open(file);
    await s.addSpend({ reqId: 'r1', createdAt: 'now', url: 'https://x/y', purposeHash: '0x00', status: 'SETTLED' });
    await s.setPriceGuard({ 'https://x/y': '5' });
    const raw = await readFile(file, 'utf8');
    assert.match(raw, /"r1"/);
    const again = await JsonStore.open(file);
    assert.equal(again.spends.length, 1);
  });
});

void describe('adapter: serialized per-wallet queue', function () {
  void it('runs jobs for one wallet strictly in order, even if one fails', async function () {
    const q = new SerialQueue();
    const order: number[] = [];
    const job = (n: number, ms: number, fail = false) => () =>
      new Promise<number>((res, rej) =>
        setTimeout(() => {
          order.push(n);
          fail ? rej(new Error('x')) : res(n);
        }, ms),
      );
    const a = q.run('0xA', job(1, 30));
    const b = q.run('0xa', job(2, 1, true));
    const c = q.run('0xA', job(3, 1));
    await a;
    await assert.rejects(b);
    await c;
    assert.deepEqual(order, [1, 2, 3]);
  });
});

void describe('adapter: b402 invoice + vendor book', function () {
  void it('parses only well-formed invoices', function () {
    const good = { invoiceId: `0x${'11'.repeat(32)}`, price: '10', recipient: `0x${'22'.repeat(20)}`, catId: 1, chainId: 97 };
    assert.equal(parseInvoice(good).price, '10');
    assert.throws(() => parseInvoice({ ...good, price: '-1' }));
    assert.throws(() => parseInvoice({ ...good, price: '1e9' }));
    assert.throws(() => parseInvoice({ ...good, invoiceId: '0x12' }));
  });
  void it('vendor book rejects non-32-byte salts and is case-insensitive on recipient', function () {
    const r = `0x${'ab'.repeat(20)}` as const;
    const b = new VendorBook([{ recipient: r, catId: 1, salt: `0x${'01'.repeat(32)}` }]);
    assert.ok(b.get(r.toUpperCase().replace('0X', '0x') as `0x${string}`, 1));
    assert.throws(() => b.add({ recipient: r, catId: 2, salt: '0x01' }));
  });
});
