import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import type { Address, Hex } from 'viem';

import { request } from 'node:http';
import { createHmac } from 'node:crypto';

import { HEADER_INVOICE, HEADER_TX, type Invoice } from '../packages/adapter/src/b402.ts';
import { HttpEscalationSink } from '../packages/adapter/src/escalation.ts';
import { startDemoMerchant } from '../packages/adapter/src/merchant.ts';
import { KerbApi, webhookSignature } from '../packages/api/src/server.ts';

const K = `0x${'11'.repeat(32)}` as Hex;
const TX = `0x${'ab'.repeat(32)}` as Hex;
const ZERO = '0x0000000000000000000000000000000000000001' as Address;
const open: KerbApi[] = [];
after(async () => {
  for (const a of open) await a.close();
});

async function api(
  opts: {
    escalationFile?: string;
    allowedHosts?: string[];
    webhookUrl?: string;
    webhookSecret?: string;
    fetchImpl?: typeof fetch;
    maxLogBlockRange?: bigint;
    maxSseClients?: number;
    maxRequestsPerMinute?: number;
    fromBlock?: bigint;
    publicClient?: Record<string, unknown>;
    log?: (msg: string, detail?: string) => void;
  } = {},
) {
  const { publicClient, ...rest } = opts;
  const a = new KerbApi({
    publicClient: (publicClient ?? { getBlockNumber: async () => 0n, getContractEvents: async () => [] }) as never,
    vault: ZERO,
    token: ZERO,
    acl: ZERO,
    ownerApiToken: 'owner-tok',
    adapterApiToken: 'adapter-tok',
    pollMs: 60_000,
    ...rest,
  });
  await a.loadEscalations();
  const base = await a.listen(0);
  open.push(a);
  return { a, base };
}

void describe('escalation path: adapter sink -> owner API', function () {
  void it('a sink with the adapter token lands an escalation the owner can read', async function () {
    const { a, base } = await api();
    await new HttpEscalationSink({ apiUrl: base, token: 'adapter-tok' }).notify({ reqId: 'r-1', compartment: K, reason: 'PRICE_GUARD_ABOVE_MAX' });
    assert.equal(a.escalations.length, 1);
    assert.equal(a.escalations[0]!.reason, 'PRICE_GUARD_ABOVE_MAX');
    const res = await fetch(`${base}/api/escalations`, { headers: { authorization: 'Bearer owner-tok' } });
    const list = (await res.json()) as { reason: string; reqId: string }[];
    assert.equal(list[0]!.reqId, 'r-1');
    assert.equal((await fetch(`${base}/api/escalations`)).status, 401);
  });

  void it('wrong token: the sink throws and nothing is stored', async function () {
    const { a, base } = await api();
    await assert.rejects(new HttpEscalationSink({ apiUrl: base, token: 'owner-tok' }).notify({ reqId: 'r-2', compartment: K, reason: 'UNKNOWN_VENDOR' }), /HTTP 401/);
    assert.equal(a.escalations.length, 0);
  });

  void it('the body carries only compartment, reason, reqId and txHash', async function () {
    let body = '';
    let auth = '';
    const fake = (async (_u: string, init: RequestInit) => {
      body = String(init.body);
      auth = String((init.headers as Record<string, string>).authorization);
      return new Response('{}', { status: 202 });
    }) as unknown as typeof fetch;
    await new HttpEscalationSink({ apiUrl: 'http://127.0.0.1:1', token: 't', fetchImpl: fake }).notify({ reqId: 'r', compartment: K, reason: 'NOT_SETTLED', txHash: TX });
    assert.deepEqual(Object.keys(JSON.parse(body) as object).sort(), ['compartment', 'reason', 'reqId', 'txHash']);
    assert.equal(auth, 'Bearer t');
  });

  void it('rejects non-http URLs, URL credentials and an empty token', function () {
    assert.throws(() => new HttpEscalationSink({ apiUrl: 'file:///etc/passwd', token: 't' }));
    assert.throws(() => new HttpEscalationSink({ apiUrl: 'http://u:p@127.0.0.1:8787', token: 't' }));
    assert.throws(() => new HttpEscalationSink({ apiUrl: 'http://127.0.0.1:8787', token: '' }));
  });

  void it('duplicates by reqId+reason are dropped; escalations survive an API restart', async function () {
    const file = join(await mkdtemp(join(tmpdir(), 'kerb-esc-')), 'esc.json');
    const first = await api({ escalationFile: file });
    const sink = new HttpEscalationSink({ apiUrl: first.base, token: 'adapter-tok' });
    await sink.notify({ reqId: 'r-3', compartment: K, reason: 'TX_UNCONFIRMED', txHash: TX });
    await sink.notify({ reqId: 'r-3', compartment: K, reason: 'TX_UNCONFIRMED', txHash: TX });
    assert.equal(first.a.escalations.length, 1);
    assert.doesNotMatch(await readFile(file, 'utf8'), /tok/);
    const second = await api({ escalationFile: file });
    assert.equal(second.a.escalations.length, 1);
    assert.equal(second.a.escalations[0]!.txHash, TX);
  });

  void it('POST /api/escalations returns 400 on malformed JSON, extra fields, or non-string reqId', async function () {
    const { a, base } = await api();
    const hdr = { 'content-type': 'application/json', authorization: 'Bearer adapter-tok' };
    const rBadJson = await fetch(`${base}/api/escalations`, { method: 'POST', headers: hdr, body: '{broken' });
    assert.equal(rBadJson.status, 400);
    assert.deepEqual(await rBadJson.json(), { error: 'bad json' });

    const rExtra = await fetch(`${base}/api/escalations`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ compartment: K, reason: 'UNKNOWN_VENDOR', extra: 'nope' }),
    });
    assert.equal(rExtra.status, 400);
    assert.deepEqual(await rExtra.json(), { error: 'bad escalation' });

    const rObjReqId = await fetch(`${base}/api/escalations`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ compartment: K, reason: 'UNKNOWN_VENDOR', reqId: { leak: 1 } }),
    });
    assert.equal(rObjReqId.status, 400);
    assert.equal(a.escalations.length, 0);
  });
});

void describe('owner API hardening: sync chunking, rate limit, SSE cap', function () {
  void it('sync() chunks block ranges and advances nextBlock only after each chunk succeeds', async function () {
    const ranges: [bigint, bigint][] = [];
    let failOn = 2;
    const { a } = await api({
      fromBlock: 10n,
      maxLogBlockRange: 5n,
      publicClient: {
        getBlockNumber: async () => 22n,
        getContractEvents: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
          ranges.push([fromBlock, toBlock]);
          if (ranges.length === failOn) throw new Error('rpc busy');
          return [];
        },
      },
    });
    await assert.rejects(a.sync(), /rpc busy/);
    assert.deepEqual(ranges, [
      [10n, 14n],
      [15n, 19n],
    ]);
    failOn = 99;
    await a.sync();
    assert.deepEqual(ranges, [
      [10n, 14n],
      [15n, 19n],
      [15n, 19n],
      [20n, 22n],
    ]);
  });

  void it('enforces per-IP rate limit (429) and SSE client cap (503)', async function () {
    const { base } = await api({ maxRequestsPerMinute: 2, maxSseClients: 1 });
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal((await fetch(`${base}/health`)).status, 429);

    const sseApi = await api({ maxRequestsPerMinute: 10, maxSseClients: 1 });
    const ac1 = new AbortController();
    const s1 = await fetch(`${sseApi.base}/api/trace`, { signal: ac1.signal });
    assert.equal(s1.status, 200);
    const s2 = await fetch(`${sseApi.base}/api/trace`);
    assert.equal(s2.status, 503);
    ac1.abort();
    await s1.body?.cancel().catch(() => undefined);
  });
});

/** Raw GET with an explicit Host header (fetch does not allow overriding Host). */
function getWithHost(base: string, path: string, host: string | undefined): Promise<number> {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = request({ host: u.hostname, port: u.port, path, method: 'GET', headers: host === undefined ? {} : { host } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    if (host === undefined) req.removeHeader('host');
    req.end();
  });
}

void describe('owner API hardening: Host check, signed webhooks', function () {
  void it('only 127.0.0.1 / localhost / [::1] (plus allowedHosts) may reach the API; others get 421', async function () {
    const { base } = await api();
    const port = new URL(base).port;
    assert.equal(await getWithHost(base, '/health', `127.0.0.1:${port}`), 200);
    assert.equal(await getWithHost(base, '/health', `localhost:${port}`), 200);
    assert.equal(await getWithHost(base, '/health', '[::1]'), 200);
    assert.equal(await getWithHost(base, '/health', 'attacker.example'), 421);
    assert.equal(await getWithHost(base, '/api/escalations', `rebind.attacker.example:${port}`), 421);
    const proxied = await api({ allowedHosts: ['kerb.internal'] });
    assert.equal(await getWithHost(proxied.base, '/health', 'kerb.internal'), 200);
    assert.equal(await getWithHost(proxied.base, '/health', 'attacker.example'), 421);
  });

  void it('webhook POSTs carry x-kerb-timestamp and an HMAC-SHA256 signature over "timestamp.body"', async function () {
    const calls: { headers: Record<string, string>; body: string }[] = [];
    const fetchImpl = (async (_u: unknown, init: RequestInit) => {
      calls.push({ headers: init.headers as Record<string, string>, body: String(init.body) });
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    const { a } = await api({ webhookUrl: 'https://hooks.example/kerb', webhookSecret: 'whsec-test', fetchImpl });
    await a.addEscalation({ compartment: K, reason: 'FROZEN', txHash: TX });
    assert.equal(calls.length, 1);
    const { headers, body } = calls[0]!;
    const ts = headers['x-kerb-timestamp']!;
    assert.match(ts, /^\d+$/);
    assert.equal(headers['x-kerb-signature'], `sha256=${createHmac('sha256', 'whsec-test').update(`${ts}.${body}`).digest('hex')}`);
    assert.deepEqual(webhookSignature(undefined, body), {});

    const unsigned: Record<string, string>[] = [];
    const plain = await api({
      webhookUrl: 'https://hooks.example/kerb',
      fetchImpl: (async (_u: unknown, init: RequestInit) => {
        unsigned.push(init.headers as Record<string, string>);
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch,
    });
    await plain.a.addEscalation({ compartment: K, reason: 'FROZEN', txHash: TX });
    assert.equal(unsigned[0]!['x-kerb-signature'], undefined);
  });

  void it('malformed request URL returns 400 without crashing the server (BE-01)', async function () {
    const { base } = await api();
    const u = new URL(base);
    const bad = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request({ host: u.hostname, port: u.port, path: '//foo:bar', method: 'GET', headers: { host: `${u.hostname}:${u.port}` } }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(bad.status, 400);
    assert.deepEqual(JSON.parse(bad.body), { error: 'bad url' });
    assert.equal((await fetch(`${base}/health`)).status, 200);
  });

  void it('concurrent sync() calls coalesce onto a single in-flight run (BE-04)', async function () {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { a } = await api({
      fromBlock: 1n,
      publicClient: {
        getBlockNumber: async () => {
          calls++;
          await gate;
          return 1n;
        },
        getContractEvents: async () => [],
      },
    });
    const p1 = a.sync();
    const p2 = a.sync();
    assert.equal(p1, p2);
    release();
    await Promise.all([p1, p2]);
    assert.equal(calls, 1);
    await a.sync();
    assert.equal(calls, 2);
  });

  void it('oversized multi-byte UTF-8 body returns 413 cleanly (BE-05)', async function () {
    const { base } = await api();
    const body = JSON.stringify({ compartment: K, reason: 'UNKNOWN_VENDOR', reqId: 'é'.repeat(10_000) });
    assert.ok(body.length < 16_384, 'character length under limit');
    assert.ok(Buffer.byteLength(body, 'utf8') > 16_384, 'UTF-8 byte length over limit');
    const res = await fetch(`${base}/api/escalations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer adapter-tok' },
      body,
    });
    assert.equal(res.status, 413);
    assert.deepEqual(await res.json(), { error: 'body too large' });
  });

  void it('validates webhookUrl and logs redacted webhook failures (BE-06)', async function () {
    assert.throws(
      () => new KerbApi({ publicClient: {} as never, vault: ZERO, token: ZERO, acl: ZERO, webhookUrl: 'ftp://hooks.example/x' }),
      /http/,
    );
    assert.throws(
      () => new KerbApi({ publicClient: {} as never, vault: ZERO, token: ZERO, acl: ZERO, webhookUrl: 'https://user:pass@hooks.example/x' }),
      /credentials/,
    );
    const logs: string[] = [];
    const { a } = await api({
      webhookUrl: 'https://hooks.example/secret-path?key=TOPSECRET',
      webhookSecret: 'whsec-never-log',
      fetchImpl: (async () => new Response('err', { status: 502 })) as unknown as typeof fetch,
      log: (m, d) => logs.push(`${m}:${d ?? ''}`),
    });
    await a.addEscalation({ compartment: K, reason: 'FROZEN', txHash: TX });
    assert.equal(logs.length, 1);
    assert.match(logs[0]!, /webhook failed:https:\/\/hooks\.example HTTP 502/);
    assert.equal(/TOPSECRET|secret-path|whsec-never-log/.test(logs[0]!), false);
  });

  void it('sets security headers on JSON and SSE and requires Bearer prefix on auth (BE-08)', async function () {
    const { base } = await api();
    const h = await fetch(`${base}/health`);
    assert.equal(h.headers.get('cache-control'), 'no-store');
    assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(h.headers.get('x-frame-options'), 'DENY');

    const ac = new AbortController();
    const sse = await fetch(`${base}/api/trace`, { signal: ac.signal });
    assert.equal(sse.headers.get('x-content-type-options'), 'nosniff');
    ac.abort();
    await sse.body?.cancel().catch(() => undefined);

    const noBearer = await fetch(`${base}/api/escalations`, { headers: { authorization: 'owner-tok' } });
    assert.equal(noBearer.status, 401);
    const withBearer = await fetch(`${base}/api/escalations`, { headers: { authorization: 'Bearer owner-tok' } });
    assert.equal(withBearer.status, 200);
  });

  void it('rejects non-positive maxRequestsPerMinute and caps loadEscalations at 1000 (BE-11)', async function () {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () => new KerbApi({ publicClient: {} as never, vault: ZERO, token: ZERO, acl: ZERO, maxRequestsPerMinute: bad }),
        /maxRequestsPerMinute/,
      );
    }
    const file = join(await mkdtemp(join(tmpdir(), 'kerb-cap-')), 'esc.json');
    const entries = Array.from({ length: 1200 }, (_, i) => ({
      id: `id-${i}`,
      at: new Date().toISOString(),
      compartment: K,
      reason: 'UNKNOWN_VENDOR',
    }));
    await writeFile(file, JSON.stringify(entries));
    const { a } = await api({ escalationFile: file });
    assert.equal(a.escalations.length, 1000);
    assert.equal(a.escalations[0]!.id, 'id-200');
    assert.equal(a.escalations[999]!.id, 'id-1199');
  });
});

void describe('demo merchant: one redemption per invoice', function () {
  void it('a concurrent second redemption gets 409 while the first is verified; a failed verify can be retried', async function () {
    let release: () => void = () => undefined;
    let verdict = true;
    const shop = await startDemoMerchant({
      port: 0,
      price: 5n,
      catId: 1,
      chainId: 97,
      merchant: ZERO,
      resource: () => 'ok',
      verify: () =>
        new Promise((res) => {
          release = () => res({ ok: verdict });
        }),
    });
    try {
      const inv = (await (await fetch(shop.url)).json()) as Invoice;
      const headers = { [HEADER_INVOICE]: inv.invoiceId, [HEADER_TX]: TX };
      verdict = false;
      const first = fetch(shop.url, { headers });
      await new Promise((r) => setTimeout(r, 50));
      assert.equal((await fetch(shop.url, { headers })).status, 409);
      release();
      assert.equal((await first).status, 402, 'verify failed: not redeemed');
      verdict = true;
      const retry = fetch(shop.url, { headers });
      await new Promise((r) => setTimeout(r, 50));
      release();
      assert.equal((await retry).status, 200);
      assert.equal((await fetch(shop.url, { headers })).status, 402, 'already redeemed');
    } finally {
      shop.server.close();
    }
  });
});
