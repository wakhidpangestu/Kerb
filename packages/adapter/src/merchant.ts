import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { getAddress, parseEventLogs, type Address, type Hex, type PublicClient } from 'viem';

import { ConfidentialKerbGatewayAbi } from './abi/ConfidentialKerbGateway.ts';
import { KerbVaultAbi } from './abi/KerbVault.ts';
import { HEADER_INVOICE, HEADER_TX, invoiceHash, newInvoiceId, type Invoice } from './b402.ts';
import type { Decryptor } from './crypto.ts';

/**
 * Merchant-side settlement check: decrypt (with the MERCHANT's own ACL) the settled handle that KerbVault paid
 * to this merchant for this invoice, and accept only if it covers the price.
 */
export async function verifySettlement(p: {
  publicClient: PublicClient;
  decryptor: Decryptor;
  vault: Address;
  token: Address;
  merchant: Address;
  invoice: Invoice;
  txHash: Hex;
}): Promise<{ ok: boolean; reason?: string }> {
  const receipt = await p.publicClient.getTransactionReceipt({ hash: p.txHash });
  if (receipt.status !== 'success') return { ok: false, reason: 'TX_FAILED' };
  const evs = parseEventLogs({ abi: KerbVaultAbi, eventName: 'SpendSettled', logs: receipt.logs }).filter(
    (l) => getAddress(l.address) === getAddress(p.vault),
  );
  const want = invoiceHash(p.invoice);
  const ev = evs.find((l) => {
    const a = l.args as { recipient: Address; h402: Hex };
    return getAddress(a.recipient) === getAddress(p.merchant) && a.h402.toLowerCase() === want.toLowerCase();
  });
  if (!ev) return { ok: false, reason: 'NO_MATCHING_SPEND' };
  const handle = (ev.args as { settledHandle: Hex }).settledHandle;
  if (BigInt(handle) === 0n) return { ok: false, reason: 'VENDOR_REJECTED' };
  const amount = await p.decryptor.decryptU64(handle, p.token);
  return amount >= BigInt(p.invoice.price) ? { ok: true } : { ok: false, reason: 'UNDERPAID' };
}

/**
 * Merchant-side escrow check (kerb_open_escrow): the tx must emit EscrowOpened from the expected gateway for this
 * merchant and invoice, and the escrowed amount (decrypted with the merchant's own ACL, granted by the gateway)
 * must cover the price. The merchant is paid when the agent releases after delivery, or by the owner's Passkey.
 */
export async function verifyEscrow(p: {
  publicClient: PublicClient;
  decryptor: Decryptor;
  gateway: Address;
  merchant: Address;
  invoice: Invoice;
  txHash: Hex;
}): Promise<{ ok: boolean; reason?: string }> {
  const receipt = await p.publicClient.getTransactionReceipt({ hash: p.txHash });
  if (receipt.status !== 'success') return { ok: false, reason: 'TX_FAILED' };
  const want = invoiceHash(p.invoice);
  const ev = parseEventLogs({ abi: ConfidentialKerbGatewayAbi, eventName: 'EscrowOpened', logs: receipt.logs }).find((l) => {
    const a = l.args as { merchant: Address; h402: Hex };
    return getAddress(l.address) === getAddress(p.gateway) && getAddress(a.merchant) === getAddress(p.merchant) && a.h402.toLowerCase() === want.toLowerCase();
  });
  if (!ev) return { ok: false, reason: 'NO_MATCHING_ESCROW' };
  const amount = await p.decryptor.decryptU64((ev.args as { amountHandle: Hex }).amountHandle, p.gateway);
  return amount >= BigInt(p.invoice.price) ? { ok: true } : { ok: false, reason: 'UNDERFUNDED' };
}

/** Tiny demo merchant: one paid resource, invoices kept in memory, one-time redemption. */
export function startDemoMerchant(p: {
  port: number;
  price: bigint;
  catId: number;
  chainId: number;
  merchant: Address;
  resource: () => string;
  verify: (invoice: Invoice, txHash: Hex) => Promise<{ ok: boolean; reason?: string }>;
}): Promise<{ server: Server; url: string; issued: Map<string, Invoice> }> {
  const issued = new Map<string, Invoice>();
  const redeemed = new Set<string>();
  const pending = new Set<string>(); // invoices whose redemption is being verified right now
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      const invId = req.headers[HEADER_INVOICE] as string | undefined;
      const tx = req.headers[HEADER_TX] as string | undefined;
      if (invId && tx) {
        const key = invId.toLowerCase();
        const inv = issued.get(key);
        if (!inv || redeemed.has(key)) return send(402, { error: 'unknown_or_used_invoice' });
        // one redemption at a time per invoice: a concurrent request cannot pass verify twice for one payment
        if (pending.has(key)) return send(409, { error: 'redemption_in_progress' });
        pending.add(key);
        let v: { ok: boolean; reason?: string };
        try {
          v = await p.verify(inv, tx as Hex);
        } finally {
          pending.delete(key);
        }
        if (!v.ok) return send(402, { error: 'payment_not_verified' });
        redeemed.add(key);
        return send(200, { data: p.resource() });
      }
      const inv: Invoice = { invoiceId: newInvoiceId(), price: p.price.toString(), recipient: p.merchant, catId: p.catId, chainId: p.chainId };
      issued.set(inv.invoiceId.toLowerCase(), inv);
      return send(402, inv);
    } catch {
      return send(500, { error: 'merchant_error' });
    }
  });
  return new Promise((resolve) =>
    server.listen(p.port, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : p.port;
      resolve({ server, url: `http://127.0.0.1:${port}/resource`, issued });
    }),
  );
}
