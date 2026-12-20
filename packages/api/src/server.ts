import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { getAddress, type Address, type Hex, type PublicClient } from 'viem';
import { z } from 'zod';

import { KerbVaultAbi } from '../../adapter/src/abi/KerbVault.ts';
import { redactUrls } from '../../adapter/src/config.ts';
import type { Decryptor } from '../../adapter/src/crypto.ts';
import { SerialQueue } from '../../adapter/src/nonceQueue.ts';
import { AdminError, AdminOp, SubmitBody, type AdminRelay } from './admin.ts';

export const EscalationBody = z
  .object({
    compartment: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
    reason: z.string().regex(/^[A-Z_]{1,40}$/),
    reqId: z.string().min(1).max(64).optional(),
    txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional(),
  })
  .strict();

const ACL_ABI = [
  {
    type: 'function',
    name: 'isAllowed',
    stateMutability: 'view',
    inputs: [{ type: 'bytes32' }, { type: 'address' }],
    outputs: [{ type: 'bool' }],
  },
] as const;

export type Role = 'public' | 'agent' | 'owner' | 'merchant' | 'auditor';

export interface TraceEvent {
  id: string;
  event: string;
  txHash: Hex;
  blockNumber: string;
  gasUsed: string;
  compartment?: Hex;
  recipient?: Address;
  h402?: Hex;
  settledHandle?: Hex;
  extra?: Record<string, string | boolean>;
}

export interface Escalation {
  id: string;
  at: string;
  compartment: Hex;
  reason: string;
  txHash?: Hex;
  reqId?: string;
}

export interface KerbApiOptions {
  publicClient: PublicClient;
  vault: Address;
  token: Address;
  acl: Address;
  /** Owner-side decryptor (holds the OWNER's permit). Used only for owner views and escalation detection. */
  ownerDecryptor?: Decryptor;
  merchant?: { address: Address; decryptor?: Decryptor };
  auditor?: { address: Address; decryptor?: Decryptor };
  ownerApiToken?: string;
  adapterApiToken?: string;
  webhookUrl?: string;
  /** Optional shared secret: webhook POSTs then carry x-kerb-timestamp and x-kerb-signature (HMAC-SHA256). */
  webhookSecret?: string;
  /**
   * Extra Host header hostnames to accept (e.g. a reverse-proxy name). 127.0.0.1, localhost and [::1] are always
   * accepted; any other Host gets 421, which blocks DNS-rebinding pages from talking to this local API.
   */
  allowedHosts?: string[];
  fetchImpl?: typeof fetch;
  fromBlock?: bigint;
  pollMs?: number;
  /** Max blocks queried per getContractEvents call in sync() (default 5000). */
  maxLogBlockRange?: bigint;
  /** Max concurrent SSE clients on /api/trace (default 32). */
  maxSseClients?: number;
  /** Max HTTP requests per minute per client IP (default 120). */
  maxRequestsPerMinute?: number;
  /** Structured logger for sync/runtime errors (must never receive secrets or raw URLs with keys). */
  log?: (msg: string, detail?: string) => void;
  /** Optional JSON file that keeps escalations across restarts (no secrets: ids, reasons, tx hashes only). */
  escalationFile?: string;
  /** Optional write path for owner actions (Passkey-authorised, relayer-paid). All routes need the owner token. */
  admin?: AdminRelay;
}

const POLICY_KEYS = ['maxPerTx', 'dailyBudget', 'spentInWindow', 'frozen', 'softPaused'] as const;
const MAX_RATE_KEYS = 10_000;

class BodyTooLargeError extends Error {
  constructor() {
    super('body too large');
  }
}

/**
 * Lightweight Kerb API:
 *  GET  /health
 *  GET  /api/trace                       SSE: real vault events with txHash, blockNumber, gasUsed, handles
 *  GET  /api/trace/recent                JSON: same, last 200
 *  GET  /api/acl/:k?role=public|agent|owner|merchant|auditor   ACL perspective inspector
 *  GET  /api/escalations                 owner token required
 *  POST /api/escalations                 adapter token required (price-guard / unknown-vendor escalations)
 *  GET  /api/admin/info                  owner token: relayer address, adminNonce, registered passkey, pause flag
 *  POST /api/admin/prepare               owner token: {op,...} -> Passkey challenge for that exact action
 *  POST /api/admin/submit                owner token: {action, passkey} -> relayed tx (simulated first)
 */
export class KerbApi {
  readonly trace: TraceEvent[] = [];
  readonly escalations: Escalation[] = [];
  private readonly o: KerbApiOptions;
  private readonly sse = new Set<ServerResponse>();
  private nextBlock: bigint;
  private readonly hosts: Set<string>;
  private readonly rateHits = new Map<string, { count: number; resetAt: number }>();
  private readonly persistQueue = new SerialQueue();
  private syncInFlight: Promise<number> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private server: Server | undefined;
  private readonly log: (msg: string, detail?: string) => void;

  constructor(o: KerbApiOptions) {
    if (o.maxRequestsPerMinute !== undefined && (!Number.isFinite(o.maxRequestsPerMinute) || o.maxRequestsPerMinute <= 0)) {
      throw new Error('maxRequestsPerMinute must be a positive finite number');
    }
    if (o.webhookUrl !== undefined) {
      let u: URL;
      try {
        u = new URL(o.webhookUrl);
      } catch {
        throw new Error('webhookUrl must be a valid http(s) URL');
      }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('webhookUrl must be http(s)');
      if (u.username || u.password) throw new Error('webhookUrl must not carry credentials');
    }
    this.o = o;
    this.nextBlock = o.fromBlock ?? 0n;
    this.hosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
    this.log = o.log ?? ((msg, detail) => console.error(`[kerb-api] ${msg}${detail ? `: ${detail}` : ''}`));
    for (const h of o.allowedHosts ?? []) {
      const v = h.trim().toLowerCase();
      if (v) this.hosts.add(v.includes(':') && !v.startsWith('[') ? `[${v}]` : v);
    }
  }

  private rateAllowed(req: IncomingMessage): boolean {
    const limit = this.o.maxRequestsPerMinute ?? 120;
    const now = Date.now();
    const key = req.socket.remoteAddress ?? 'unknown';
    const cur = this.rateHits.get(key);
    if (!cur || now >= cur.resetAt) {
      if (cur) this.rateHits.delete(key);
      if (this.rateHits.size > 1000) {
        for (const [k, v] of this.rateHits) if (now >= v.resetAt) this.rateHits.delete(k);
      }
      if (this.rateHits.size >= MAX_RATE_KEYS) {
        for (const k of this.rateHits.keys()) {
          this.rateHits.delete(k);
          if (this.rateHits.size < MAX_RATE_KEYS) break;
        }
      }
      this.rateHits.set(key, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    if (cur.count >= limit) return false;
    cur.count++;
    return true;
  }

  /** Host header check (hostname only, port ignored). Missing or unknown Host is refused. */
  private hostAllowed(host: string | undefined): boolean {
    if (!host) return false;
    try {
      return this.hosts.has(new URL(`http://${host}`).hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  /** Pull new vault logs since the last sync in bounded chunks. Deterministic, used by the poller and by tests. */
  sync(): Promise<number> {
    if (this.syncInFlight) return this.syncInFlight;
    const p = this.runSync().finally(() => {
      if (this.syncInFlight === p) this.syncInFlight = undefined;
    });
    this.syncInFlight = p;
    return p;
  }

  private async runSync(): Promise<number> {
    const latest = await this.o.publicClient.getBlockNumber();
    if (latest < this.nextBlock) return 0;
    const chunk = this.o.maxLogBlockRange ?? 5_000n;
    const step = chunk > 0n ? chunk : 5_000n;
    let total = 0;
    const gasCache = new Map<Hex, bigint>();
    while (this.nextBlock <= latest) {
      const toBlock = this.nextBlock + step - 1n < latest ? this.nextBlock + step - 1n : latest;
      const logs = await this.o.publicClient.getContractEvents({
        address: this.o.vault,
        abi: KerbVaultAbi,
        fromBlock: this.nextBlock,
        toBlock,
      });
      for (const l of logs) {
        const txHash = l.transactionHash as Hex;
        // a failed earlier pass is retried from the same block; skip what it already handled
        if (this.trace.some((t) => t.id === `${txHash}:${l.logIndex}`)) continue;
        if (!gasCache.has(txHash)) gasCache.set(txHash, (await this.o.publicClient.getTransactionReceipt({ hash: txHash })).gasUsed);
        const a = (l as unknown as { args: Record<string, unknown> }).args;
        const ev: TraceEvent = {
          id: `${txHash}:${l.logIndex}`,
          event: (l as unknown as { eventName: string }).eventName,
          txHash,
          blockNumber: l.blockNumber!.toString(),
          gasUsed: gasCache.get(txHash)!.toString(),
        };
        if (typeof a.k === 'string') ev.compartment = a.k as Hex;
        if (typeof a.recipient === 'string') ev.recipient = a.recipient as Address;
        if (typeof a.h402 === 'string') ev.h402 = a.h402 as Hex;
        if (typeof a.settledHandle === 'string') ev.settledHandle = a.settledHandle as Hex;
        if (typeof a.paused === 'boolean') ev.extra = { paused: a.paused };
        // escalation check first: if it throws, the event is not marked handled and the next pass retries it
        if (ev.event === 'SpendSettled' && ev.compartment) await this.checkEscalation(ev.compartment, txHash);
        this.push(ev);
      }
      total += logs.length;
      // advance only after every log in the chunk was handled, so a mid-loop failure never drops events
      this.nextBlock = toBlock + 1n;
    }
    return total;
  }

  private push(ev: TraceEvent) {
    this.trace.push(ev);
    if (this.trace.length > 200) this.trace.shift();
    const frame = `id: ${ev.id}\nevent: kerb\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const res of this.sse) res.write(frame);
  }

  /** Owner-side: after each spend, decrypt the compartment's freeze flags with the owner's permit. */
  private async checkEscalation(k: Hex, txHash: Hex) {
    if (!this.o.ownerDecryptor) return;
    const h = await this.policyHandles(k);
    const frozen = BigInt(h.frozen) !== 0n && (await this.o.ownerDecryptor.decryptBool(h.frozen, this.o.vault));
    const soft = BigInt(h.softPaused) !== 0n && (await this.o.ownerDecryptor.decryptBool(h.softPaused, this.o.vault));
    if (frozen || soft) await this.addEscalation({ compartment: k, reason: frozen ? 'FROZEN' : 'SOFT_PAUSED', txHash });
  }

  /** Load escalations persisted by an earlier run. Missing file = empty list. */
  async loadEscalations(): Promise<number> {
    if (!this.o.escalationFile) return 0;
    let raw: string;
    try {
      raw = await readFile(this.o.escalationFile, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      throw e;
    }
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) throw new Error('escalation file is not a JSON array');
    for (const x of list as Escalation[]) {
      if (typeof x?.id !== 'string' || typeof x.reason !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(String(x.compartment))) continue;
      this.escalations.push(x);
    }
    if (this.escalations.length > 1000) this.escalations.splice(0, this.escalations.length - 1000);
    return this.escalations.length;
  }

  private persistEscalations(): Promise<void> {
    const file = this.o.escalationFile;
    if (!file) return Promise.resolve();
    return this.persistQueue.run(file, async () => {
      await mkdir(dirname(file), { recursive: true });
      const tmp = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(tmp, JSON.stringify(this.escalations.slice(-1000), null, 2), { mode: 0o600 });
        await rename(tmp, file);
      } catch (e) {
        await unlink(tmp).catch(() => undefined);
        throw e;
      }
    });
  }

  async addEscalation(e: Omit<Escalation, 'id' | 'at'>) {
    if (this.escalations.some((x) => x.txHash && x.txHash === e.txHash && x.reason === e.reason)) return;
    if (e.reqId && this.escalations.some((x) => x.reqId === e.reqId && x.reason === e.reason)) return;
    const full: Escalation = { id: randomUUID(), at: new Date().toISOString(), ...e };
    this.escalations.push(full);
    if (this.escalations.length > 1000) this.escalations.shift();
    await this.persistEscalations().catch((err: unknown) => {
      const msg = err instanceof Error ? redactUrls(err.message) : 'unknown error';
      this.log('escalation persist failed', msg);
    });
    if (this.o.webhookUrl) {
      const body = JSON.stringify({ type: 'KERB_APPROVAL_NEEDED', id: full.id, compartment: full.compartment, txHash: full.txHash });
      const origin = new URL(this.o.webhookUrl).origin;
      try {
        const r = await (this.o.fetchImpl ?? fetch)(this.o.webhookUrl, {
          method: 'POST',
          redirect: 'manual',
          headers: { 'content-type': 'application/json', ...webhookSignature(this.o.webhookSecret, body) },
          body,
          signal: AbortSignal.timeout(5_000),
        });
        if (!r.ok) this.log('webhook failed', `${origin} HTTP ${r.status}`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? redactUrls(err.message) : 'unknown error';
        this.log('webhook failed', `${origin} ${msg}`);
      }
    }
  }

  async policyHandles(k: Hex): Promise<Record<(typeof POLICY_KEYS)[number], Hex>> {
    const r = (await this.o.publicClient.readContract({ address: this.o.vault, abi: KerbVaultAbi, functionName: 'getPolicyHandles', args: [k] })) as readonly Hex[];
    return Object.fromEntries(POLICY_KEYS.map((key, i) => [key, r[i]!])) as Record<(typeof POLICY_KEYS)[number], Hex>;
  }

  private async isAllowed(handle: Hex, who: Address): Promise<boolean> {
    if (BigInt(handle) === 0n) return false;
    return (await this.o.publicClient.readContract({ address: this.o.acl, abi: ACL_ABI, functionName: 'isAllowed', args: [handle, who] })) as boolean;
  }

  /**
   * ACL perspective inspector. Unauthorized roles get raw 256-bit handles only. Merchant/auditor amounts are
   * decrypted only when the caller holds the owner token (`decryptParty`); otherwise `amount` is null.
   */
  async aclView(k: Hex, role: Role, opts: { decryptParty?: boolean } = {}) {
    const policy = await this.policyHandles(k);
    const settled = this.trace.filter((t) => t.event === 'SpendSettled' && t.compartment?.toLowerCase() === k.toLowerCase() && t.settledHandle);
    const base = { role, compartment: k, policyHandles: policy };

    if (role === 'public' || role === 'agent') {
      return { ...base, settled: settled.map((s) => ({ txHash: s.txHash, recipient: s.recipient, handle: s.settledHandle })), decrypted: null };
    }
    if (role === 'owner') {
      const d = this.o.ownerDecryptor;
      if (!d) return { ...base, decrypted: null, note: 'owner decryptor not configured' };
      const out: Record<string, string | boolean> = {};
      for (const key of POLICY_KEYS) {
        const h = policy[key];
        if (BigInt(h) === 0n) continue;
        out[key] = key === 'frozen' || key === 'softPaused' ? await d.decryptBool(h, this.o.vault) : (await d.decryptU64(h, this.o.vault)).toString();
      }
      const paid = [];
      for (const s of settled) {
        if (BigInt(s.settledHandle!) === 0n) continue;
        paid.push({ txHash: s.txHash, recipient: s.recipient, amount: (await d.decryptU64(s.settledHandle!, this.o.vault)).toString() });
      }
      return { ...base, decrypted: { policy: out, settled: paid } };
    }
    const party = role === 'merchant' ? this.o.merchant : this.o.auditor;
    if (!party) return { ...base, decrypted: null, note: `${role} not configured` };
    const visible = [];
    for (const s of settled) {
      if (!(await this.isAllowed(s.settledHandle!, party.address))) continue;
      visible.push({
        txHash: s.txHash,
        recipient: s.recipient,
        handle: s.settledHandle,
        amount: opts.decryptParty && party.decryptor ? (await party.decryptor.decryptU64(s.settledHandle!, role === 'merchant' ? this.o.token : this.o.vault)).toString() : null,
      });
    }
    return { ...base, policyAccess: 'NONE', decrypted: { settled: visible } };
  }

  private authed(req: IncomingMessage, token: string | undefined): boolean {
    if (!token) return false;
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) return false;
    const got = createHash('sha256').update(auth.slice(7)).digest();
    const want = createHash('sha256').update(token).digest();
    return timingSafeEqual(got, want);
  }

  async handle(req: IncomingMessage, res: ServerResponse) {
    const json = (code: number, body: unknown) => {
      res.writeHead(code, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
      });
      res.end(JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
    };
    try {
      if (!this.hostAllowed(req.headers.host)) return json(421, { error: 'host not allowed' });
      if (!this.rateAllowed(req)) return json(429, { error: 'rate limit' });
      let url: URL;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
      } catch (e) {
        if (e instanceof TypeError) return json(400, { error: 'bad url' });
        throw e;
      }
      if (req.method === 'GET' && url.pathname === '/health') return json(200, { ok: true, vault: getAddress(this.o.vault) });
      if (req.method === 'GET' && url.pathname === '/api/trace/recent') return json(200, this.trace);
      if (req.method === 'GET' && url.pathname === '/api/trace') {
        const maxSse = this.o.maxSseClients ?? 32;
        if (this.sse.size >= maxSse) return json(503, { error: 'too many streams' });
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
          connection: 'keep-alive',
        });
        res.flushHeaders();
        for (const ev of this.trace) res.write(`id: ${ev.id}\nevent: kerb\ndata: ${JSON.stringify(ev)}\n\n`);
        this.sse.add(res);
        req.on('close', () => this.sse.delete(res));
        return;
      }
      const m = url.pathname.match(/^\/api\/acl\/(0x[0-9a-fA-F]{64})$/);
      if (req.method === 'GET' && m) {
        const role = (url.searchParams.get('role') ?? 'public') as Role;
        if (!['public', 'agent', 'owner', 'merchant', 'auditor'].includes(role)) return json(400, { error: 'bad role' });
        const owner = this.authed(req, this.o.ownerApiToken);
        if (role === 'owner' && !owner) return json(401, { error: 'owner token required' });
        return json(200, await this.aclView(m[1] as Hex, role, { decryptParty: owner }));
      }
      if (url.pathname === '/api/escalations') {
        if (req.method === 'GET') {
          if (!this.authed(req, this.o.ownerApiToken)) return json(401, { error: 'owner token required' });
          return json(200, this.escalations);
        }
        if (req.method === 'POST') {
          if (!this.authed(req, this.o.adapterApiToken)) return json(401, { error: 'adapter token required' });
          let raw: unknown;
          try {
            raw = JSON.parse(await readBody(req));
          } catch (e) {
            if (e instanceof BodyTooLargeError) return json(413, { error: 'body too large' });
            return json(400, { error: 'bad json' });
          }
          const parsed = EscalationBody.safeParse(raw);
          if (!parsed.success) return json(400, { error: 'bad escalation' });
          await this.addEscalation({
            compartment: parsed.data.compartment as Hex,
            reason: parsed.data.reason,
            ...(parsed.data.reqId ? { reqId: parsed.data.reqId } : {}),
            ...(parsed.data.txHash ? { txHash: parsed.data.txHash as Hex } : {}),
          });
          return json(202, { ok: true });
        }
      }
      if (url.pathname.startsWith('/api/admin/')) return await this.handleAdmin(req, url.pathname, json);
      return json(404, { error: 'not found' });
    } catch {
      return json(500, { error: 'internal' });
    }
  }

  private async handleAdmin(req: IncomingMessage, path: string, json: (code: number, body: unknown) => void) {
    const admin = this.o.admin;
    if (!admin) return json(404, { error: 'admin relay not configured' });
    if (!this.authed(req, this.o.ownerApiToken)) return json(401, { error: 'owner token required' });
    if (req.method === 'GET' && path === '/api/admin/info') return json(200, await admin.info());
    if (req.method !== 'POST' || (path !== '/api/admin/prepare' && path !== '/api/admin/submit')) return json(404, { error: 'not found' });
    let raw: unknown;
    try {
      raw = JSON.parse(await readBody(req, 65_536));
    } catch (e) {
      if (e instanceof BodyTooLargeError) return json(413, { error: 'body too large' });
      return json(400, { error: 'bad json' });
    }
    if (path === '/api/admin/prepare') {
      const a = AdminOp.safeParse(raw);
      if (!a.success) return json(400, { error: 'bad action' });
      return json(200, await admin.prepare(a.data));
    }
    const b = SubmitBody.safeParse(raw);
    if (!b.success) return json(400, { error: 'bad submit' });
    try {
      return json(200, { ok: true, ...(await admin.submit(b.data.action, b.data.passkey)) });
    } catch (e) {
      if (e instanceof AdminError) return json(e.code === 'PASSKEY_INVALID' ? 403 : 409, { error: e.code, ...(e.txHash ? { txHash: e.txHash } : {}) });
      throw e;
    }
  }

  listen(port: number, host = '127.0.0.1'): Promise<string> {
    this.server = createServer((q, s) => {
      void this.handle(q, s).catch(() => {
        if (!s.headersSent) s.writeHead(500).end();
      });
    });
    this.timer = setInterval(
      () =>
        void this.sync().catch((e: unknown) => {
          const msg = e instanceof Error ? redactUrls(e.message) : 'unknown error';
          this.log('sync failed', msg);
        }),
      this.o.pollMs ?? 3_000,
    );
    return new Promise((resolve) =>
      this.server!.listen(port, host, () => {
        const a = this.server!.address();
        resolve(`http://${host}:${typeof a === 'object' && a ? a.port : port}`);
      }),
    );
  }

  async close() {
    if (this.timer) clearInterval(this.timer);
    for (const r of this.sse) r.end();
    await new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
  }
}

/**
 * Webhook signature headers. Receivers recompute HMAC-SHA256(secret, `${timestamp}.${body}`) over the raw body,
 * compare in constant time, and reject stale timestamps.
 */
export function webhookSignature(secret: string | undefined, body: string, now = Date.now()): Record<string, string> {
  if (!secret) return {};
  const ts = Math.floor(now / 1000).toString();
  return { 'x-kerb-timestamp': ts, 'x-kerb-signature': `sha256=${createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex')}` };
}

function readBody(req: IncomingMessage, limit = 16_384): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const onData = (c: Buffer | string) => {
      if (settled) return;
      const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
      if (total + buf.length > limit) {
        settled = true;
        chunks.length = 0;
        req.off('data', onData);
        req.resume();
        reject(new BodyTooLargeError());
        return;
      }
      chunks.push(buf);
      total += buf.length;
    };
    req.on('data', onData);
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total).toString('utf8'));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}
