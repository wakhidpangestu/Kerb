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
      const receipt = await this.o.publicClient.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== 'success') throw new KerbAdapterError('TX_REVERTED', txHash);
      const [ev] = parseEventLogs({ abi: KerbVaultAbi, eventName: 'SpendSettled', logs: receipt.logs });
      if (!ev) throw new KerbAdapterError('NO_EVENT', txHash);
      return { txHash, settledHandle: (ev.args as { settledHandle: Hex }).settledHandle };
    });
  }

  /** High-level b402 flow used by kerb_spend_b402. */
  async payB402(url: string, purposeHash: Hex, maxExpectedPrice: bigint): Promise<SpendOutcome> {
    const reqId = randomUUID();
    const endpoint = PriceGuard.endpointKey(url);
    const record = async (status: SpendStatus, extra: { reason?: string; txHash?: Hex; settledHandle?: Hex } = {}) => {
      await this.o.store.addSpend({ reqId, createdAt: new Date().toISOString(), url, purposeHash, status, ...extra });
    };
    const escalate = async (reason: string, txHash?: Hex) => {
      await record('APPROVAL_NEEDED', { reason, txHash });
      await this.o.escalation?.notify({ reqId, compartment: this.o.compartment, reason, txHash }).catch((e) => this.o.log('escalation failed', e));
      return { status: 'APPROVAL_NEEDED' as const, reqId, ...(txHash ? { txHash } : {}) };
    };

    try {
      const first = await this.o.fetchImpl(url);
      if (first.status !== 402) {
        await record('SETTLED', { reason: 'NO_PAYMENT_REQUIRED' });
        return { status: 'SETTLED', reqId, resource: await this.clip(first) };
      }
      const inv: Invoice = parseInvoice(await first.json());
      const price = BigInt(inv.price);
      const verdict = this.o.priceGuard.check(endpoint, price, maxExpectedPrice);
      if (!verdict.ok) return await escalate(`PRICE_GUARD_${verdict.reason}`);
      if (!this.o.vendors.get(inv.recipient, inv.catId)) return await escalate('UNKNOWN_VENDOR');
      if (inv.chainId !== (await this.o.publicClient.getChainId())) return await escalate('WRONG_CHAIN');

      const { txHash, settledHandle } = await this.spendOnChain({ recipient: inv.recipient, catId: inv.catId, amount: price, h402: invoiceHash(inv) });

      const second = await this.o.fetchImpl(url, { headers: { [HEADER_INVOICE]: inv.invoiceId, [HEADER_TX]: txHash } });
      if (second.status === 200) {
        this.o.priceGuard.accept(endpoint, price);
        await this.o.store.setPriceGuard(this.o.priceGuard.snapshot());
        await record('SETTLED', { txHash, settledHandle });
        return { status: 'SETTLED', txHash, reqId, resource: await this.clip(second) };
      }
      // Paid 0 on-chain (policy blocked) or merchant could not verify: hand to the human.
      return await escalate('NOT_SETTLED', txHash);
    } catch (e) {
      this.o.log('payB402 deferred', e);
      await record('DEFERRED', { reason: e instanceof KerbAdapterError ? e.code : 'ERROR' }).catch(() => undefined);
      return { status: 'DEFERRED', reqId };
    }
  }

  private async clip(r: Response): Promise<string> {
    const text = await r.text();
    return text.length > this.o.maxResourceBytes ? text.slice(0, this.o.maxResourceBytes) : text;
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
