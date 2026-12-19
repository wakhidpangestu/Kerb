import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { getAddress, type Address, type Hex, type PublicClient } from 'viem';

import { KerbVaultAbi } from '../../adapter/src/abi/KerbVault.ts';
import type { Decryptor } from '../../adapter/src/crypto.ts';
import { AdminError, AdminOp, SubmitBody, type AdminRelay } from './admin.ts';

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
  fetchImpl?: typeof fetch;
  fromBlock?: bigint;
  pollMs?: number;
  /** Optional JSON file that keeps escalations across restarts (no secrets: ids, reasons, tx hashes only). */
  escalationFile?: string;
  /** Optional write path for owner actions (Passkey-authorised, relayer-paid). All routes need the owner token. */
  admin?: AdminRelay;
}

const POLICY_KEYS = ['maxPerTx', 'dailyBudget', 'spentInWindow', 'frozen', 'softPaused'] as const;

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
  private timer: NodeJS.Timeout | undefined;
  private server: Server | undefined;

  constructor(o: KerbApiOptions) {
    this.o = o;
    this.nextBlock = o.fromBlock ?? 0n;
  }

  /** Pull new vault logs since the last sync. Deterministic, used by the poller and by tests. */
  async sync(): Promise<number> {
    const latest = await this.o.publicClient.getBlockNumber();
    if (latest < this.nextBlock) return 0;
    const logs = await this.o.publicClient.getContractEvents({ address: this.o.vault, abi: KerbVaultAbi, fromBlock: this.nextBlock, toBlock: latest });
    this.nextBlock = latest + 1n;
    const gasCache = new Map<Hex, bigint>();
    for (const l of logs) {
      const txHash = l.transactionHash as Hex;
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
      this.push(ev);
      if (ev.event === 'SpendSettled' && ev.compartment) await this.checkEscalation(ev.compartment, txHash);
    }
    return logs.length;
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
    return this.escalations.length;
  }

  private async persistEscalations() {
    const file = this.o.escalationFile;
    if (!file) return;
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.escalations.slice(-1000), null, 2), { mode: 0o600 });
    await rename(tmp, file);
  }

  async addEscalation(e: Omit<Escalation, 'id' | 'at'>) {
    if (this.escalations.some((x) => x.txHash && x.txHash === e.txHash && x.reason === e.reason)) return;
    if (e.reqId && this.escalations.some((x) => x.reqId === e.reqId && x.reason === e.reason)) return;
    const full: Escalation = { id: randomUUID(), at: new Date().toISOString(), ...e };
    this.escalations.push(full);
    if (this.escalations.length > 1000) this.escalations.shift();
    await this.persistEscalations().catch(() => undefined);
    if (this.o.webhookUrl) {
      await (this.o.fetchImpl ?? fetch)(this.o.webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'KERB_APPROVAL_NEEDED', id: full.id, compartment: full.compartment, txHash: full.txHash }),
      }).catch(() => undefined);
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

  /** ACL perspective inspector. Unauthorized roles get raw 256-bit handles only. */
  async aclView(k: Hex, role: Role) {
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
        amount: party.decryptor ? (await party.decryptor.decryptU64(s.settledHandle!, role === 'merchant' ? this.o.token : this.o.vault)).toString() : null,
      });
    }
    return { ...base, policyAccess: 'NONE', decrypted: { settled: visible } };
  }

  private authed(req: IncomingMessage, token: string | undefined): boolean {
    if (!token) return false;
    const got = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    const want = Buffer.from(token);
    return got.length === want.length && timingSafeEqual(got, want);
  }

  async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const json = (code: number, body: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return json(200, { ok: true, vault: getAddress(this.o.vault) });
      if (req.method === 'GET' && url.pathname === '/api/trace/recent') return json(200, this.trace);
      if (req.method === 'GET' && url.pathname === '/api/trace') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        for (const ev of this.trace) res.write(`id: ${ev.id}\nevent: kerb\ndata: ${JSON.stringify(ev)}\n\n`);
        this.sse.add(res);
        req.on('close', () => this.sse.delete(res));
        return;
      }
      const m = url.pathname.match(/^\/api\/acl\/(0x[0-9a-fA-F]{64})$/);
      if (req.method === 'GET' && m) {
        const role = (url.searchParams.get('role') ?? 'public') as Role;
        if (!['public', 'agent', 'owner', 'merchant', 'auditor'].includes(role)) return json(400, { error: 'bad role' });
        if (role === 'owner' && !this.authed(req, this.o.ownerApiToken)) return json(401, { error: 'owner token required' });
        return json(200, await this.aclView(m[1] as Hex, role));
      }
      if (url.pathname === '/api/escalations') {
        if (req.method === 'GET') {
          if (!this.authed(req, this.o.ownerApiToken)) return json(401, { error: 'owner token required' });
          return json(200, this.escalations);
        }
        if (req.method === 'POST') {
          if (!this.authed(req, this.o.adapterApiToken)) return json(401, { error: 'adapter token required' });
          const body = JSON.parse(await readBody(req)) as { compartment?: string; reason?: string; reqId?: string; txHash?: string };
          if (!body.compartment || !/^0x[0-9a-fA-F]{64}$/.test(body.compartment) || !body.reason || !/^[A-Z_]{1,40}$/.test(body.reason)) {
            return json(400, { error: 'bad escalation' });
          }
          await this.addEscalation({
            compartment: body.compartment as Hex,
            reason: body.reason,
            ...(body.reqId ? { reqId: String(body.reqId).slice(0, 64) } : {}),
            ...(body.txHash && /^0x[0-9a-fA-F]{64}$/.test(body.txHash) ? { txHash: body.txHash as Hex } : {}),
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
    } catch {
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
    this.server = createServer((q, s) => void this.handle(q, s));
    this.timer = setInterval(() => void this.sync().catch(() => undefined), this.o.pollMs ?? 3_000);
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

function readBody(req: IncomingMessage, limit = 16_384): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c: Buffer) => {
      s += c.toString();
      if (s.length > limit) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}
