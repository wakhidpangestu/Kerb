import { randomUUID } from 'node:crypto';

import {
  encodeAbiParameters,
  parseEventLogs,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from 'viem';

import { KerbVaultAbi } from './abi/KerbVault.ts';
import { HEADER_INVOICE, HEADER_TX, invoiceHash, parseInvoice, type Invoice } from './b402.ts';
import type { Encryptor } from './crypto.ts';
import { SerialQueue } from './nonceQueue.ts';
import { PriceGuard } from './priceGuard.ts';
import type { JsonStore } from './store.ts';
import { assertSafeUrl, clipUtf8, UrlRejected } from './urlGuard.ts';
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
  maxResourceBytes?: number;
  /** Local demo only: allow http://127.0.0.1 merchants. Never enable for a real agent. */
  allowPrivateHosts?: boolean;
  log?: (msg: string, detail?: unknown) => void;
}

const queue = new SerialQueue();

/**
 * @kerb/bnb-adapter execution agent. Holds the agent signer key and vendor salts; exposes only coarse outcomes.
 * It never reads or returns L_tx, L_day, S_k, frozen/softPaused, salts, or the vendor list.
 */
export class KerbAgent {
  private readonly o: Required<Omit<KerbAgentOptions, 'escalation'>> & { escalation?: EscalationSink };

  constructor(opts: KerbAgentOptions) {
    this.o = {
      priceGuard: new PriceGuard(),
      fetchImpl: fetch,
      deadlineSec: 300,
      maxResourceBytes: 8_192,
      allowPrivateHosts: false,
      log: () => undefined,
      ...opts,
    } as KerbAgent['o'];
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
      const txHash = await this.o.walletClient.writeContract({
        address: this.o.vault,
        abi: KerbVaultAbi,
        functionName: 'spend',
        args: [this.o.compartment, intent, enc.handle, enc.inputProof, encodeAbiParameters([{ type: 'bytes32' }], [vendor.salt])],
        chain: this.o.walletClient.chain,
        account: this.o.walletClient.account,
      });
      let receipt;
      try {
        receipt = await this.o.publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
      } catch {
        throw new KerbAdapterError('TX_UNCONFIRMED', txHash);
      }
      if (receipt.status !== 'success') throw new KerbAdapterError('TX_REVERTED', txHash);
      const [ev] = parseEventLogs({ abi: KerbVaultAbi, eventName: 'SpendSettled', logs: receipt.logs });
      if (!ev) throw new KerbAdapterError('NO_EVENT', txHash);
      return { txHash, settledHandle: (ev.args as { settledHandle: Hex }).settledHandle };
    });
  }

  /** High-level b402 flow used by kerb_spend_b402. */
  /**
   * High-level b402 flow used by kerb_spend_b402.
   * At most ONE on-chain spend per call. After a spend tx is broadcast, this method never pays again and never
   * mints a new h402 for the same request: any merchant refusal, network error, or unconfirmed receipt is handed
   * to the human as APPROVAL_NEEDED with the txHash.
   */
  async payB402(url: string, purposeHash: Hex, maxExpectedPrice: bigint): Promise<SpendOutcome> {
    const reqId = randomUUID();
    const record = async (status: SpendStatus, extra: { reason?: string; txHash?: Hex; settledHandle?: Hex } = {}) => {
      await this.o.store.addSpend({ reqId, createdAt: new Date().toISOString(), url, purposeHash, status, ...extra });
    };
    const escalate = async (reason: string, txHash?: Hex) => {
      await record('APPROVAL_NEEDED', { reason, ...(txHash ? { txHash } : {}) });
      await this.o.escalation?.notify({ reqId, compartment: this.o.compartment, reason, ...(txHash ? { txHash } : {}) }).catch((e) => this.o.log('escalation failed', e));
      return { status: 'APPROVAL_NEEDED' as const, reqId, ...(txHash ? { txHash } : {}) };
    };
    const deferred = async (reason: string) => {
      await record('DEFERRED', { reason }).catch(() => undefined);
      return { status: 'DEFERRED' as const, reqId };
    };

    // ---- before any payment: everything here may fail safely (no money moved)
    let inv: Invoice;
    let endpoint: string;
    let price: bigint;
    try {
      const safe = await assertSafeUrl(url, { allowPrivateHosts: this.o.allowPrivateHosts });
      endpoint = PriceGuard.endpointKey(safe.href);
      const first = await this.o.fetchImpl(safe.href, { redirect: 'manual' });
      if (first.status === 200) {
        await record('SETTLED', { reason: 'NO_PAYMENT_REQUIRED' });
        return { status: 'SETTLED', reqId, resource: await this.clip(first) };
      }
      if (first.status !== 402) return await deferred(first.status >= 300 && first.status < 400 ? 'REDIRECT_REFUSED' : `HTTP_${first.status}`);
      inv = parseInvoice(await first.json());
      price = BigInt(inv.price);
    } catch (e) {
      this.o.log('payB402 pre-payment failure', e);
      return await deferred(e instanceof UrlRejected ? e.code : 'PRE_PAYMENT_ERROR');
    }
    const verdict = this.o.priceGuard.check(endpoint, price, maxExpectedPrice);
    if (!verdict.ok) return await escalate(`PRICE_GUARD_${verdict.reason}`);
    if (!this.o.vendors.get(inv.recipient, inv.catId)) return await escalate('UNKNOWN_VENDOR');
    try {
      if (inv.chainId !== (await this.o.publicClient.getChainId())) return await escalate('WRONG_CHAIN');
    } catch {
      return await deferred('RPC_ERROR');
    }

    // ---- the single payment attempt
    let txHash: Hex;
    let settledHandle: Hex;
    try {
      ({ txHash, settledHandle } = await this.spendOnChain({ recipient: inv.recipient, catId: inv.catId, amount: price, h402: invoiceHash(inv) }));
    } catch (e) {
      this.o.log('payB402 spend failure', e);
      if (e instanceof KerbAdapterError && e.txHash) {
        // reverted (no money moved, h402 not consumed) or unconfirmed (outcome unknown): never retry automatically
        return e.code === 'TX_REVERTED' ? await deferred('TX_REVERTED') : await escalate('TX_UNCONFIRMED', e.txHash);
      }
      return await deferred(e instanceof KerbAdapterError ? e.code : 'SEND_ERROR');
    }

    // ---- after payment: one confirmation request, no retry, no second spend
    try {
      const second = await this.o.fetchImpl(endpoint, { redirect: 'manual', headers: { [HEADER_INVOICE]: inv.invoiceId, [HEADER_TX]: txHash } });
      if (second.status === 200) {
        this.o.priceGuard.accept(endpoint, price);
        await this.o.store.setPriceGuard(this.o.priceGuard.snapshot());
        await record('SETTLED', { txHash, settledHandle });
        return { status: 'SETTLED', txHash, reqId, resource: await this.clip(second) };
      }
      return await escalate('NOT_SETTLED', txHash);
    } catch (e) {
      this.o.log('payB402 confirmation failure', e);
      return await escalate('MERCHANT_UNREACHABLE_AFTER_PAYMENT', txHash);
    }
  }

  /** Merchant body only (UNTRUSTED external data), at most maxResourceBytes UTF-8 bytes. */
  private async clip(r: Response): Promise<string> {
    return clipUtf8(await r.text(), this.o.maxResourceBytes);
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
