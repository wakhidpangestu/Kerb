import { randomUUID } from 'node:crypto';

import {
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseEventLogs,
  toHex,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from 'viem';

import { ConfidentialKerbGatewayAbi } from './abi/ConfidentialKerbGateway.ts';
import { KerbVaultAbi } from './abi/KerbVault.ts';
import { HEADER_INVOICE, HEADER_TX, invoiceHash, parseInvoice, type Invoice } from './b402.ts';
import type { Encryptor } from './crypto.ts';
import type { Bep414Paymaster } from './paymaster.ts';
import { SerialQueue } from './nonceQueue.ts';
import { PriceGuard } from './priceGuard.ts';
import type { JsonStore } from './store.ts';
import { fetch as undiciFetch, type Dispatcher } from 'undici';

import { assertSafeUrl, clipUtf8, safeDispatcher, UrlRejected } from './urlGuard.ts';
import type { VendorBook } from './vendorBook.ts';

export type SpendStatus = 'SETTLED' | 'APPROVAL_NEEDED' | 'DEFERRED';

/** The only shape that ever leaves the adapter toward an LLM-facing caller. */
export interface SpendOutcome {
  status: SpendStatus;
  txHash?: Hex;
  reqId?: string;
  resource?: string;
}

export interface StatusOutcome {
  active: boolean;
  cooldownSec: number;
  nextNonce: number;
}

export interface EscalationSink {
  notify(e: { reqId: string; compartment: Hex; reason: string; txHash?: Hex }): Promise<void>;
}

export interface KerbAgentOptions {
  vault: Address;
  compartment: Hex;
  publicClient: PublicClient;
  walletClient: WalletClient<Transport, Chain, Account>;
  encryptor: Encryptor;
  vendors: VendorBook;
  store: JsonStore;
  priceGuard?: PriceGuard;
  escalation?: EscalationSink;
  fetchImpl?: typeof fetch;
  deadlineSec?: number;
  receiptTimeoutMs?: number;
  /** Per-request timeout for merchant HTTP calls (both the 402 probe and the post-payment confirmation). */
  httpTimeoutMs?: number;
  maxResourceBytes?: number;
  /** Local demo only: allow http://127.0.0.1 merchants. Never enable for a real agent. */
  allowPrivateHosts?: boolean;
  /** Optional BEP-414 paymaster: the spend tx is signed with gasPrice 0 and sent there when a sponsor policy covers it. */
  paymaster?: Bep414Paymaster;
  /** With a paymaster: refuse (DEFERRED) instead of paying gas from the agent key when the tx is not sponsorable. */
  sponsorOnly?: boolean;
  /** Optional ConfidentialKerbGateway for pay-on-delivery escrow (kerb_open_escrow). Its compartment's agentSigner is the gateway. */
  escrow?: { gateway: Address; compartment: Hex; ttlSec: number };
  log?: (msg: string, detail?: unknown) => void;
}

const queue = new SerialQueue();

/** Max bytes of a 402 invoice body we are willing to parse. */
const MAX_INVOICE_BYTES = 16_384;

/** Read at most maxBytes of a response body, then cancel the stream (a hostile merchant cannot stream forever). */
async function readCapped(r: Response, maxBytes: number): Promise<string> {
  if (!r.body) return '';
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  try {
    while (n < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = value.subarray(0, Math.min(value.length, maxBytes - n));
      chunks.push(take);
      n += take.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * @kerb/bnb-adapter execution agent. Holds the agent signer key and vendor salts; exposes only coarse outcomes.
 * It never reads or returns L_tx, L_day, S_k, frozen/softPaused, salts, or the vendor list.
 */
export class KerbAgent {
  private readonly o: Required<Omit<KerbAgentOptions, 'escalation' | 'paymaster' | 'escrow'>> & {
    escalation?: EscalationSink;
    paymaster?: Bep414Paymaster;
    escrow?: KerbAgentOptions['escrow'];
  };
  /** Re-checks the resolved address on every merchant connection (DNS rebinding). Absent with allowPrivateHosts. */
  private readonly dispatcher: Dispatcher | undefined;

  constructor(opts: KerbAgentOptions) {
    this.dispatcher = opts.allowPrivateHosts ? undefined : safeDispatcher();
    this.o = {
      priceGuard: new PriceGuard(),
      // undici's own fetch, so the `dispatcher` option above is the same undici version that runs the request
      fetchImpl: undiciFetch as unknown as typeof fetch,
      deadlineSec: 300,
      receiptTimeoutMs: 120_000,
      httpTimeoutMs: 30_000,
      maxResourceBytes: 8_192,
      allowPrivateHosts: false,
      sponsorOnly: false,
      log: () => undefined,
      ...opts,
    } as KerbAgent['o'];
  }

  get hasEscrow(): boolean {
    return this.o.escrow !== undefined;
  }

  get account(): Address {
    return this.o.walletClient.account.address;
  }

  async status(): Promise<StatusOutcome> {
    const s = (await this.o.publicClient.readContract({
      address: this.o.vault,
      abi: KerbVaultAbi,
      functionName: 'getSession',
      args: [this.o.compartment],
    })) as readonly [Address, Address, Hex, bigint, bigint, number, bigint, boolean, Address];
    const [, , , , lastTxAt, minCooldownSec, nonce, active] = s;
    const block = await this.o.publicClient.getBlock();
    const readyAt = lastTxAt + BigInt(minCooldownSec);
    const remaining = readyAt > block.timestamp ? Number(readyAt - block.timestamp) : 0;
    const paused = (await this.o.publicClient.readContract({
      address: this.o.vault,
      abi: KerbVaultAbi,
      functionName: 'emergencyPaused',
    })) as boolean;
    return { active: active && !paused, cooldownSec: remaining, nextNonce: Number(nonce) };
  }

  /** Low-level: pay `amount` to an allowlisted vendor through KerbVault.spend. */
  async spendOnChain(p: { recipient: Address; catId: number; amount: bigint; h402: Hex }): Promise<{ txHash: Hex; settledHandle: Hex }> {
    const vendor = this.o.vendors.get(p.recipient, p.catId);
    if (!vendor) throw new KerbAdapterError('UNKNOWN_VENDOR');
    return queue.run(this.account, async () => {
      const sess = (await this.o.publicClient.readContract({
        address: this.o.vault,
        abi: KerbVaultAbi,
        functionName: 'getSession',
        args: [this.o.compartment],
      })) as readonly unknown[];
      const nonce = sess[6] as bigint;
      const block = await this.o.publicClient.getBlock();
      const enc = await this.o.encryptor.encryptU64(p.amount, this.o.vault, this.account);
      const intent = {
        recipient: p.recipient,
        catId: p.catId,
        h402: p.h402,
        deadline: block.timestamp + BigInt(this.o.deadlineSec),
        nonce,
      };
      const txHash = await this.sendTx({
        to: this.o.vault,
        abi: KerbVaultAbi,
        functionName: 'spend',
        args: [this.o.compartment, intent, enc.handle, enc.inputProof, encodeAbiParameters([{ type: 'bytes32' }], [vendor.salt])],
      });
      let receipt;
      try {
        receipt = await this.o.publicClient.waitForTransactionReceipt({ hash: txHash, timeout: this.o.receiptTimeoutMs });
      } catch {
        throw new KerbAdapterError('TX_UNCONFIRMED', txHash);
      }
      if (receipt.status !== 'success') throw new KerbAdapterError('TX_REVERTED', txHash);
      const [ev] = parseEventLogs({ abi: KerbVaultAbi, eventName: 'SpendSettled', logs: receipt.logs });
      if (!ev) throw new KerbAdapterError('NO_EVENT', txHash);
      return { txHash, settledHandle: (ev.args as { settledHandle: Hex }).settledHandle };
    });
  }

  /**
   * Broadcast exactly one spend, escrow-open, or escrow-release tx. With a paymaster that sponsors it: gasPrice 0,
   * nonce from the paymaster, sent to the paymaster RPC. If that send fails the tx may still land, so it surfaces as
   * TX_UNCONFIRMED (never re-sent, never re-paid from the agent key). Sponsorship is decided before anything is
   * signed; if it is unavailable the agent pays its own gas, or with sponsorOnly the call is refused before any broadcast.
   */
  private async sendTx(tx: { to: Address; abi: typeof KerbVaultAbi | typeof ConfidentialKerbGatewayAbi; functionName: 'spend' | 'openEscrow' | 'release'; args: readonly unknown[] }): Promise<Hex> {
    const wc = this.o.walletClient;
    const pm = this.o.paymaster;
    const selfPaid = () =>
      wc.writeContract({ address: tx.to, abi: tx.abi, functionName: tx.functionName, args: tx.args as never, chain: wc.chain, account: wc.account } as never);
    if (!pm) return selfPaid();

    const data = encodeFunctionData({ abi: tx.abi, functionName: tx.functionName, args: tx.args as never } as never);
    let plan: { gas: bigint; nonce: number } | undefined;
    try {
      const est = await this.o.publicClient.estimateGas({ account: wc.account.address, to: tx.to, data, gasPrice: 0n });
      const gas = (est * 12n) / 10n; // FHE ops make gas vary a little between estimate and inclusion
      if (await pm.isSponsorable({ from: wc.account.address, to: tx.to, data, value: '0x0', gas: toHex(gas) })) {
        plan = { gas, nonce: await pm.nonce(wc.account.address) };
      }
    } catch (e) {
      this.o.log('paymaster unavailable', e);
    }
    if (!plan) {
      if (this.o.sponsorOnly) throw new KerbAdapterError('NOT_SPONSORED');
      return selfPaid();
    }
    const raw = await wc.signTransaction({
      account: wc.account,
      chain: wc.chain,
      to: tx.to,
      data,
      value: 0n,
      gas: plan.gas,
      gasPrice: 0n,
      nonce: plan.nonce,
      type: 'legacy',
    } as never);
    const txHash = keccak256(raw);
    try {
      await pm.sendRaw(raw);
    } catch {
      throw new KerbAdapterError('TX_UNCONFIRMED', txHash);
    }
    return txHash;
  }

  /**
   * High-level b402 flow used by kerb_spend_b402.
   * At most ONE on-chain spend per call. After a spend tx is broadcast, this method never pays again and never
   * mints a new h402 for the same request: any merchant refusal, network error, or unconfirmed receipt is handed
   * to the human as APPROVAL_NEEDED with the txHash.
   */
  async payB402(url: string, purposeHash: Hex, maxExpectedPrice: bigint): Promise<SpendOutcome> {
    return this.flow(url, purposeHash, maxExpectedPrice, 'direct');
  }

  /**
   * Pay-on-delivery variant used by kerb_open_escrow: the single payment goes into ConfidentialKerbGateway escrow
   * (compartment `escrow.compartment`), the merchant verifies the escrow, and the agent releases it only after the
   * resource arrived (HTTP 200). Without delivery the escrow stays open: refundable to the vault after its TTL, or
   * released/refunded early by the owner's Passkey. Same guards and the same one-attempt rule as payB402.
   */
  async openEscrowB402(url: string, purposeHash: Hex, maxExpectedPrice: bigint): Promise<SpendOutcome> {
    if (!this.o.escrow) return { status: 'DEFERRED' };
    return this.flow(url, purposeHash, maxExpectedPrice, 'escrow');
  }

  private async flow(url: string, purposeHash: Hex, maxExpectedPrice: bigint, mode: 'direct' | 'escrow'): Promise<SpendOutcome> {
    const reqId = randomUUID();
    const compartment = mode === 'escrow' ? this.o.escrow!.compartment : this.o.compartment;
    const record = async (status: SpendStatus, extra: { reason?: string; txHash?: Hex; settledHandle?: Hex } = {}) => {
      // a local log write failure must never change the outcome (e.g. turn a broadcast payment into DEFERRED)
      await this.o.store
        .addSpend({ reqId, createdAt: new Date().toISOString(), url, purposeHash, status, ...extra })
        .catch((e) => this.o.log('spend log write failed', e));
    };
    const escalate = async (reason: string, txHash?: Hex, resource?: string) => {
      await record('APPROVAL_NEEDED', { reason, ...(txHash ? { txHash } : {}) });
      await this.o.escalation?.notify({ reqId, compartment, reason, ...(txHash ? { txHash } : {}) }).catch((e) => this.o.log('escalation failed', e));
      return { status: 'APPROVAL_NEEDED' as const, reqId, ...(txHash ? { txHash } : {}), ...(resource !== undefined ? { resource } : {}) };
    };
    const deferred = async (reason: string) => {
      await record('DEFERRED', { reason }).catch(() => undefined);
      return { status: 'DEFERRED' as const, reqId };
    };

    // ---- before any payment: everything here may fail safely (no money moved)
    let inv: Invoice;
    let target: string; // the exact checked URL, used for both merchant requests
    let endpoint: string; // origin+path, only the PriceGuard key
    let price: bigint;
    try {
      const safe = await assertSafeUrl(url, { allowPrivateHosts: this.o.allowPrivateHosts });
      target = safe.href;
      endpoint = PriceGuard.endpointKey(target);
      const first = await this.o.fetchImpl(target, this.httpInit({}));
      if (first.status === 200) {
        await record('SETTLED', { reason: 'NO_PAYMENT_REQUIRED' });
        return { status: 'SETTLED', reqId, resource: await this.clip(first) };
      }
      if (first.status !== 402) return await deferred(first.status >= 300 && first.status < 400 ? 'REDIRECT_REFUSED' : `HTTP_${first.status}`);
      inv = parseInvoice(JSON.parse(await readCapped(first, MAX_INVOICE_BYTES)));
      price = BigInt(inv.price);
    } catch (e) {
      this.o.log('payB402 pre-payment failure', e);
      return await deferred(e instanceof UrlRejected ? e.code : 'PRE_PAYMENT_ERROR');
    }
    const verdict = this.o.priceGuard.check(endpoint, price, maxExpectedPrice);
    if (!verdict.ok) return await escalate(`PRICE_GUARD_${verdict.reason}`);
    if (mode === 'escrow' && inv.recipient.toLowerCase() === this.o.escrow!.gateway.toLowerCase()) return await escalate('INVALID_MERCHANT');
    const vendor = this.o.vendors.get(inv.recipient, inv.catId);
    if (!vendor) return await escalate('UNKNOWN_VENDOR');
    // an invoice naming an allowlisted vendor is honoured only from that vendor's own origin(s), when the book lists them
    if (vendor.origins && !vendor.origins.includes(new URL(target).origin)) return await escalate('VENDOR_ORIGIN_MISMATCH');
    if (mode === 'escrow' && !this.o.vendors.get(this.o.escrow!.gateway, inv.catId)) return await escalate('GATEWAY_NOT_IN_VENDOR_BOOK');
    try {
      if (inv.chainId !== (await this.o.publicClient.getChainId())) return await escalate('WRONG_CHAIN');
    } catch {
      return await deferred('RPC_ERROR');
    }

    // ---- the single payment attempt
    let txHash: Hex;
    let settledHandle: Hex;
    let escrowId: Hex | undefined;
    try {
      const p = { recipient: inv.recipient, catId: inv.catId, amount: price, h402: invoiceHash(inv) };
      if (mode === 'escrow') ({ txHash, amountHandle: settledHandle, escrowId } = await this.openEscrowOnChain(p));
      else ({ txHash, settledHandle } = await this.spendOnChain(p));
    } catch (e) {
      this.o.log('payB402 spend failure', e);
      if (e instanceof KerbAdapterError && e.txHash) {
        // reverted (no money moved, h402 not consumed) or unconfirmed (outcome unknown): never retry automatically
        if (e.code === 'TX_REVERTED') return await deferred('TX_REVERTED');
        return await escalate(e.code === 'ESCROW_REJECTED' ? 'ESCROW_REJECTED' : 'TX_UNCONFIRMED', e.txHash);
      }
      return await deferred(e instanceof KerbAdapterError ? e.code : 'SEND_ERROR');
    }

    // ---- after payment: one confirmation request, no retry, no second spend
    let resource: string;
    try {
      const second = await this.o.fetchImpl(target, this.httpInit({ headers: { [HEADER_INVOICE]: inv.invoiceId, [HEADER_TX]: txHash } }));
      if (second.status !== 200) return await escalate(mode === 'escrow' ? 'NOT_DELIVERED' : 'NOT_SETTLED', txHash);
      resource = await this.clip(second);
    } catch (e) {
      this.o.log('payB402 confirmation failure', e);
      return await escalate(mode === 'escrow' ? 'MERCHANT_UNREACHABLE_ESCROW_OPEN' : 'MERCHANT_UNREACHABLE_AFTER_PAYMENT', txHash);
    }
    this.o.priceGuard.accept(endpoint, price);
    await this.o.store.setPriceGuard(this.o.priceGuard.snapshot()).catch((e) => this.o.log('price guard write failed', e));
    if (mode === 'escrow') {
      // delivery confirmed: release the escrow to the merchant (one attempt; the owner can release otherwise)
      try {
        await this.releaseEscrow(escrowId!);
      } catch (e) {
        this.o.log('escrow release failure', e);
        return await escalate('RELEASE_FAILED', txHash, resource);
      }
    }
    await record('SETTLED', { txHash, settledHandle });
    return { status: 'SETTLED', txHash, reqId, resource };
  }

  /** Escrow payment: ConfidentialKerbGateway.openEscrow, which calls KerbVault.spend as the compartment's agentSigner. */
  async openEscrowOnChain(p: { recipient: Address; catId: number; amount: bigint; h402: Hex }): Promise<{ txHash: Hex; amountHandle: Hex; escrowId: Hex }> {
    const esc = this.o.escrow;
    if (!esc) throw new KerbAdapterError('NO_ESCROW_GATEWAY');
    if (p.recipient.toLowerCase() === esc.gateway.toLowerCase()) throw new KerbAdapterError('INVALID_MERCHANT');
    const merchant = this.o.vendors.get(p.recipient, p.catId);
    const gw = this.o.vendors.get(esc.gateway, p.catId);
    if (!merchant || !gw) throw new KerbAdapterError('UNKNOWN_VENDOR');
    return queue.run(this.account, async () => {
      const sess = (await this.o.publicClient.readContract({ address: this.o.vault, abi: KerbVaultAbi, functionName: 'getSession', args: [esc.compartment] })) as readonly unknown[];
      const block = await this.o.publicClient.getBlock();
      // KerbVault.spend runs FHE.fromExternal with msg.sender = gateway, so the input is encrypted for the gateway
      const enc = await this.o.encryptor.encryptU64(p.amount, this.o.vault, esc.gateway);
      const req = {
        k: esc.compartment,
        merchant: p.recipient,
        catId: p.catId,
        h402: p.h402,
        deadline: block.timestamp + BigInt(this.o.deadlineSec),
        nonce: sess[6] as bigint,
        ttl: BigInt(esc.ttlSec),
      };
      const salt = (s: Hex) => encodeAbiParameters([{ type: 'bytes32' }], [s]);
      const txHash = await this.sendTx({
        to: esc.gateway,
        abi: ConfidentialKerbGatewayAbi,
        functionName: 'openEscrow',
        args: [req, enc.handle, enc.inputProof, salt(gw.salt), salt(merchant.salt)],
      });
      const receipt = await this.o.publicClient.waitForTransactionReceipt({ hash: txHash, timeout: this.o.receiptTimeoutMs }).catch(() => undefined);
      if (!receipt) throw new KerbAdapterError('TX_UNCONFIRMED', txHash);
      if (receipt.status !== 'success') throw new KerbAdapterError('TX_REVERTED', txHash);
      const logs = parseEventLogs({ abi: ConfidentialKerbGatewayAbi, logs: receipt.logs });
      const opened = logs.find((l) => l.eventName === 'EscrowOpened');
      if (!opened) throw new KerbAdapterError(logs.some((l) => l.eventName === 'EscrowRejected') ? 'ESCROW_REJECTED' : 'NO_EVENT', txHash);
      const a = opened.args as { escrowId: Hex; amountHandle: Hex };
      return { txHash, amountHandle: a.amountHandle, escrowId: a.escrowId };
    });
  }

  async releaseEscrow(escrowId: Hex): Promise<Hex> {
    const esc = this.o.escrow;
    if (!esc) throw new KerbAdapterError('NO_ESCROW_GATEWAY');
    return queue.run(this.account, async () => {
      const txHash = await this.sendTx({
        to: esc.gateway,
        abi: ConfidentialKerbGatewayAbi,
        functionName: 'release',
        args: [escrowId],
      });
      const r = await this.o.publicClient.waitForTransactionReceipt({ hash: txHash, timeout: this.o.receiptTimeoutMs }).catch(() => undefined);
      if (!r || r.status !== 'success') throw new KerbAdapterError('RELEASE_FAILED', txHash);
      return txHash;
    });
  }

  /** Options for every merchant request: no redirects, a timeout, and the connect-time address check. */
  private httpInit(extra: { headers?: Record<string, string> }): RequestInit {
    return {
      ...extra,
      redirect: 'manual',
      signal: AbortSignal.timeout(this.o.httpTimeoutMs),
      ...(this.dispatcher ? { dispatcher: this.dispatcher } : {}),
    } as RequestInit;
  }

  /** Merchant body only (UNTRUSTED external data), at most maxResourceBytes UTF-8 bytes. */
  private async clip(r: Response): Promise<string> {
    // +4 bytes so a code point cut at the read boundary is dropped by clipUtf8, never kept as U+FFFD
    return clipUtf8(await readCapped(r, this.o.maxResourceBytes + 4), this.o.maxResourceBytes);
  }
}

export class KerbAdapterError extends Error {
  readonly code: string;
  readonly txHash: Hex | undefined;
  constructor(code: string, txHash?: Hex) {
    super(code);
    this.code = code;
    this.txHash = txHash;
  }
}
