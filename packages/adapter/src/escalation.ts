import type { Hex } from 'viem';

import type { EscalationSink } from './agent.ts';

export interface HttpEscalationSinkOptions {
  /** Base URL of the owner's packages/api, e.g. http://127.0.0.1:8787 */
  apiUrl: string;
  /** Shared adapter token (`KERB_ADAPTER_API_TOKEN`). Sent as a bearer header, never logged. */
  token: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Forwards adapter escalations (price guard, unknown vendor, post-payment failures) to the owner's API.
 * Carries only {compartment, reason, reqId, txHash}: never amounts, caps, salts or merchant bodies.
 * Failures throw; KerbAgent catches and logs them, and the spend outcome is unchanged (still APPROVAL_NEEDED).
 */
export class HttpEscalationSink implements EscalationSink {
  private readonly endpoint: string;
  private readonly o: HttpEscalationSinkOptions;

  constructor(o: HttpEscalationSinkOptions) {
    const u = new URL(o.apiUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('escalation apiUrl must be http(s)');
    if (u.username || u.password) throw new Error('escalation apiUrl must not carry credentials');
    if (!o.token) throw new Error('escalation token missing');
    this.endpoint = new URL('/api/escalations', u).href;
    this.o = o;
  }

  async notify(e: { reqId: string; compartment: Hex; reason: string; txHash?: Hex }): Promise<void> {
    const res = await (this.o.fetchImpl ?? fetch)(this.endpoint, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.o.token}` },
      body: JSON.stringify({ compartment: e.compartment, reason: e.reason, reqId: e.reqId, ...(e.txHash ? { txHash: e.txHash } : {}) }),
      signal: AbortSignal.timeout(this.o.timeoutMs ?? 5_000),
    });
    if (res.status !== 202) throw new Error(`escalation refused: HTTP ${res.status}`);
  }
}
