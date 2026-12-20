import { keccak256, toHex, type Address, type Hex } from 'viem';

/**
 * Minimal HTTP 402 payment handshake used by Kerb's demo merchant and adapter ("b402" in this repo).
 * 1. GET url -> 402 + JSON Invoice.
 * 2. Client pays on-chain through KerbVault.spend with h402 = invoiceHash(invoice).
 * 3. GET url with headers  x-kerb-invoice: <invoiceId>,  x-kerb-tx: <txHash>.
 * 4. Merchant finds SpendSettled(k, recipient = self, h402) in that tx, user-decrypts the settled handle with its
 *    own key, and serves 200 only if settled >= price.
 */
export interface Invoice {
  invoiceId: Hex; // 32 bytes, chosen by the merchant
  price: string; // token base units (decimal string)
  recipient: Address;
  catId: number;
  chainId: number;
}

export const HEADER_INVOICE = 'x-kerb-invoice';
export const HEADER_TX = 'x-kerb-tx';

export function invoiceHash(inv: Pick<Invoice, 'invoiceId'>): Hex {
  return keccak256(inv.invoiceId);
}

const MAX_U64 = (1n << 64n) - 1n;
const MAX_U32 = 0xffffffff;

export function parseInvoice(body: unknown): Invoice {
  const b = body as Record<string, unknown>;
  if (
    !b ||
    typeof b.invoiceId !== 'string' ||
    !/^0x[0-9a-fA-F]{64}$/.test(b.invoiceId) ||
    typeof b.price !== 'string' ||
    !/^[0-9]+$/.test(b.price) ||
    typeof b.recipient !== 'string' ||
    !/^0x[0-9a-fA-F]{40}$/.test(b.recipient) ||
    typeof b.catId !== 'number' ||
    !Number.isInteger(b.catId) ||
    b.catId < 0 ||
    b.catId > MAX_U32 ||
    typeof b.chainId !== 'number' ||
    !Number.isSafeInteger(b.chainId) ||
    b.chainId <= 0
  ) {
    throw new Error('malformed 402 invoice');
  }
  const price = BigInt(b.price);
  if (price < 0n || price > MAX_U64) throw new Error('malformed 402 invoice');
  return {
    invoiceId: b.invoiceId as Hex,
    price: b.price,
    recipient: b.recipient as Address,
    catId: b.catId,
    chainId: b.chainId,
  };
}

export function newInvoiceId(): Hex {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}
