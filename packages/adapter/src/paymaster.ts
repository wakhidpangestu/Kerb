import { keccak256, type Address, type Hex } from 'viem';

/**
 * BEP-414 paymaster client (e.g. NodeReal MegaFuel on BSC Testnet). A sponsored tx is a normal legacy tx signed by
 * the agent with gasPrice = 0 and sent to the paymaster's RPC instead of the public RPC; the sponsor pays the gas
 * under a policy the owner registered with the paymaster (typically: `to` = KerbVault, selector = spend).
 * Nothing about the payment changes: KerbVault still checks msg.sender == agentSigner and every policy.
 * Only JSON-RPC over fetch, so tests can substitute a fake paymaster.
 */
export interface SponsorTx {
  from: Address;
  to: Address;
  data: Hex;
  value: Hex;
  gas: Hex;
}

export interface PaymasterOptions {
  /** Paymaster JSON-RPC URL (may embed the sponsor's API key in its path: never log it). */
  rpcUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class PaymasterError extends Error {
  readonly code: 'RPC_ERROR' | 'NOT_SPONSORABLE';
  constructor(code: PaymasterError['code']) {
    super(code);
    this.code = code;
  }
}

export class Bep414Paymaster {
  private readonly o: PaymasterOptions;
  private id = 0;

  constructor(o: PaymasterOptions) {
    const u = new URL(o.rpcUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('paymaster rpcUrl must be http(s)');
    this.o = o;
  }

  private async rpc<T>(method: string, params: unknown[]): Promise<T> {
    let body: { result?: T; error?: unknown };
    try {
      const res = await (this.o.fetchImpl ?? fetch)(this.o.rpcUrl, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params }),
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 15_000),
      });
      if (res.status !== 200) throw new Error('http');
      body = (await res.json()) as { result?: T; error?: unknown };
    } catch {
      throw new PaymasterError('RPC_ERROR');
    }
    if (body.error !== undefined || body.result === undefined) throw new PaymasterError('RPC_ERROR');
    return body.result;
  }

  /** pm_isSponsorable: does a sponsor policy cover this tx? */
  async isSponsorable(tx: SponsorTx): Promise<boolean> {
    const r = await this.rpc<{ sponsorable?: boolean } | boolean>('pm_isSponsorable', [tx]);
    return typeof r === 'boolean' ? r : r.sponsorable === true;
  }

  /** MegaFuel asks clients to take the nonce from the paymaster endpoint (it sees its own pending pool). */
  async nonce(addr: Address): Promise<number> {
    return Number(BigInt(await this.rpc<Hex>('eth_getTransactionCount', [addr, 'pending'])));
  }

  /** Broadcast a gasPrice-0 signed tx. Callers compute keccak256(raw) first, so the hash is known even if this throws. */
  async sendRaw(raw: Hex): Promise<Hex> {
    const local = keccak256(raw);
    const got = await this.rpc<Hex>('eth_sendRawTransaction', [raw]);
    if (got.toLowerCase() !== local.toLowerCase()) throw new PaymasterError('RPC_ERROR');
    return local;
  }
}
