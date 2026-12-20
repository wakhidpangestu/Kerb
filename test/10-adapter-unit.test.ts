import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { parseInvoice } from '../packages/adapter/src/b402.ts';
import { SerialQueue } from '../packages/adapter/src/nonceQueue.ts';
import { PriceGuard } from '../packages/adapter/src/priceGuard.ts';
import { JsonStore, assertNoSecrets } from '../packages/adapter/src/store.ts';
import { VendorBook } from '../packages/adapter/src/vendorBook.ts';
import { pickHandle } from '../packages/adapter/src/crypto.ts';
import { assertSafeUrl, clipUtf8, guardedLookup, isPrivateIp, safeDispatcher, type HostResolver } from '../packages/adapter/src/urlGuard.ts';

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
  void it('serializes concurrent flushes with unique temp files and leaves no .tmp artifacts', async function () {
    const dir = await mkdtemp(join(tmpdir(), 'kerb-conc-'));
    const file = join(dir, 'store.json');
    const s = await JsonStore.open(file);
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        s.addSpend({ reqId: `r-${i}`, createdAt: 'now', url: 'https://x/y', purposeHash: '0x00', status: 'SETTLED' }),
      ),
    );
    const again = await JsonStore.open(file);
    assert.equal(again.spends.length, 12);
    const files = await readdir(dir);
    assert.deepEqual(files, ['store.json']);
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
    assert.equal(parseInvoice({ ...good, price: '18446744073709551615', catId: 0xffffffff }).catId, 0xffffffff);
    assert.throws(() => parseInvoice({ ...good, price: '-1' }));
    assert.throws(() => parseInvoice({ ...good, price: '1e9' }));
    assert.throws(() => parseInvoice({ ...good, price: '18446744073709551616' }));
    assert.throws(() => parseInvoice({ ...good, catId: -1 }));
    assert.throws(() => parseInvoice({ ...good, catId: 1.5 }));
    assert.throws(() => parseInvoice({ ...good, catId: 0x100000000 }));
    assert.throws(() => parseInvoice({ ...good, chainId: 0 }));
    assert.throws(() => parseInvoice({ ...good, chainId: -1 }));
    assert.throws(() => parseInvoice({ ...good, chainId: 1.5 }));
    assert.throws(() => parseInvoice({ ...good, chainId: Number.MAX_SAFE_INTEGER + 1 }));
    assert.throws(() => parseInvoice({ ...good, invoiceId: '0x12' }));
  });
  void it('vendor book rejects non-32-byte salts and is case-insensitive on recipient', function () {
    const r = `0x${'ab'.repeat(20)}` as const;
    const b = new VendorBook([{ recipient: r, catId: 1, salt: `0x${'01'.repeat(32)}` }]);
    // optional origins: normalised to scheme://host[:port]; bad values rejected
    const withOrigins = new VendorBook([{ recipient: r, catId: 2, salt: `0x${'01'.repeat(32)}`, origins: ['https://Shop.Example:443/pay?x=1'] }]);
    assert.deepEqual(withOrigins.get(r, 2)!.origins, ['https://shop.example']);
    assert.equal(withOrigins.allHaveOrigins(), true);
    assert.equal(b.allHaveOrigins(), false);
    for (const bad of [[], ['ftp://x.example'], ['not a url'], ['https://u:p@x.example']]) {
      assert.throws(() => new VendorBook([{ recipient: r, catId: 3, salt: `0x${'01'.repeat(32)}`, origins: bad }]), /origin/);
    }
    assert.ok(b.get(r.toUpperCase().replace('0X', '0x') as `0x${string}`, 1));
    assert.throws(() => b.add({ recipient: r, catId: 2, salt: '0x01' }));
    for (const badCat of [-1, 1.5, 0x100000000, Number.NaN]) {
      assert.throws(() => b.add({ recipient: r, catId: badCat, salt: `0x${'01'.repeat(32)}` }), /catId/);
    }
  });
});

void describe('adapter: Phase 3 hardening units', function () {
  void it('decrypt result lookup is case-insensitive', function () {
    const h = `0x${'Ab'.repeat(32)}` as const;
    assert.equal(pickHandle({ [h.toUpperCase().replace('0X', '0x')]: 5n }, h), 5n);
    assert.equal(pickHandle({ [h.toLowerCase()]: true }, h), true);
    assert.equal(pickHandle({}, h), undefined);
  });
  void it('private ranges are detected', function () {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      assert.equal(isPrivateIp(ip), true, ip);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
  });
  void it('IPv6 forms that embed a private IPv4 (hex-mapped, compatible, NAT64, 6to4) and reserved ranges are private', function () {
    for (const ip of ['::ffff:7f00:1', '::ffff:127.0.0.1', '::7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::a9fe:a9fe', '2002:7f00:1::1', 'fe80::1%eth0', 'fec0::1', '192.0.2.1']) {
      assert.equal(isPrivateIp(ip), true, ip);
    }
    assert.equal(isPrivateIp('::ffff:8.8.8.8'), false);
  });
  void it('connect-time lookup (DNS rebinding): a host whose answer is now 127.0.0.1 is refused at connect', async function () {
    const answers: Record<string, { address: string; family: number }[]> = {
      'rebind.example': [{ address: '127.0.0.1', family: 4 }],
      'mixed.example': [
        { address: '93.184.216.34', family: 4 },
        { address: '::ffff:10.0.0.1', family: 6 },
      ],
      'public.example': [{ address: '93.184.216.34', family: 4 }],
    };
    const resolve: HostResolver = (h, cb) => cb(null, answers[h] ?? []);
    const look = (host: string, options: Record<string, unknown>) =>
      new Promise<{ err: Error | null; addr: unknown }>((res) =>
        guardedLookup(resolve)(host, options as never, ((err: Error | null, addr: unknown) => res({ err, addr })) as never),
      );
    assert.match(String((await look('rebind.example', {})).err), /private address at connect/);
    assert.match(String((await look('mixed.example', { all: true })).err), /private address at connect/);
    assert.match(String((await look('nowhere.example', {})).err), /private address at connect/);
    assert.deepEqual(await look('public.example', {}), { err: null, addr: '93.184.216.34' });
    assert.deepEqual(await look('public.example', { all: true }), { err: null, addr: [{ address: '93.184.216.34', family: 4 }] });
    // end to end through undici: the request never connects to the rebound address
    const dispatcher = safeDispatcher({ resolve });
    const { fetch: uf } = await import('undici');
    await assert.rejects(uf('http://rebind.example:9/x', { dispatcher }));
    await dispatcher.close();
  });
  void it('assertSafeUrl rejects IPv4-mapped IPv6 loopback and metadata URLs (WHATWG URL rewrites them to hex)', async function () {
    await assert.rejects(assertSafeUrl('http://[::ffff:127.0.0.1]:8787/api/trace/recent'));
    await assert.rejects(assertSafeUrl('http://[::ffff:169.254.169.254]/latest/meta-data/'));
  });
  void it('assertSafeUrl: scheme, credentials, literal private IPs; public IP literal passes', async function () {
    await assert.rejects(assertSafeUrl('ftp://8.8.8.8/x'));
    await assert.rejects(assertSafeUrl('https://a:b@8.8.8.8/x'));
    await assert.rejects(assertSafeUrl('http://127.0.0.1/x'));
    assert.equal((await assertSafeUrl('https://8.8.8.8/x')).hostname, '8.8.8.8');
    assert.equal((await assertSafeUrl('http://127.0.0.1/x', { allowPrivateHosts: true })).hostname, '127.0.0.1');
  });
  void it('resource clip is by UTF-8 bytes and never splits a code point', function () {
    const s = 'é'.repeat(5000); // 2 bytes each
    const c = clipUtf8(s, 8192);
    assert.ok(Buffer.byteLength(c, 'utf8') <= 8192);
    assert.equal(c, 'é'.repeat(4096));
    assert.equal(clipUtf8('😀😀', 5), '😀');
  });
  void it('kerb-mcp entry point never references owner/deployer/merchant keys or a decryptor', async function () {
    const src = (await readFile(new URL('../packages/mcp/src/main.ts', import.meta.url), 'utf8')).replace(/^.*FOREIGN_SECRETS.*$/gm, '');
    assert.equal(/OWNER|DEPLOYER|MERCHANT_PRIVATE|zamaDecryptor|decryptValues|Decryptor/.test(src), false);
  });
});
