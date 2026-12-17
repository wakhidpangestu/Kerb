/**
 * Deterministic price guard (replaces the paper's MAD filter, Patch 6).
 * Accept iff  price <= maxExpectedPrice
 *        and  (no previous accepted price for this endpoint, or maxPriceJumpBps unset,
 *              or price * 10_000 <= lastAccepted * (10_000 + maxPriceJumpBps)).
 * Fixed-price APIs always pass (no division by a zero spread).
 */
export type PriceVerdict = { ok: true } | { ok: false; reason: 'ABOVE_MAX' | 'PRICE_JUMP' | 'INVALID' };

export class PriceGuard {
  private readonly last = new Map<string, bigint>();
  private readonly maxPriceJumpBps: bigint | undefined;

  constructor(opts: { maxPriceJumpBps?: number; initial?: Record<string, bigint> } = {}) {
    if (opts.maxPriceJumpBps !== undefined) {
      if (!Number.isInteger(opts.maxPriceJumpBps) || opts.maxPriceJumpBps < 0) throw new Error('maxPriceJumpBps must be a non-negative integer');
      this.maxPriceJumpBps = BigInt(opts.maxPriceJumpBps);
    }
    for (const [k, v] of Object.entries(opts.initial ?? {})) this.last.set(k, v);
  }

  static endpointKey(url: string): string {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  }

  check(endpoint: string, price: bigint, maxExpectedPrice: bigint): PriceVerdict {
    if (price < 0n || maxExpectedPrice < 0n) return { ok: false, reason: 'INVALID' };
    if (price > maxExpectedPrice) return { ok: false, reason: 'ABOVE_MAX' };
    const prev = this.last.get(endpoint);
    if (prev !== undefined && this.maxPriceJumpBps !== undefined) {
      if (price * 10_000n > prev * (10_000n + this.maxPriceJumpBps)) return { ok: false, reason: 'PRICE_JUMP' };
    }
    return { ok: true };
  }

  /** Call only after a payment for this endpoint was actually settled. */
  accept(endpoint: string, price: bigint): void {
    this.last.set(endpoint, price);
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries([...this.last].map(([k, v]) => [k, v.toString()]));
  }
}
