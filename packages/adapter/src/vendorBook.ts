import { readFile } from 'node:fs/promises';

import { encodeAbiParameters, getAddress, keccak256, type Address, type Hex } from 'viem';

/**
 * Local vendor book: (recipient, catId) -> salt for the SaltedVendorGate.
 * RESIDUAL BOUNDARY (A_mem): salts sit in this process's memory. kerb-mcp never returns them to the LLM, but an
 * attacker with full OS/container access to this process can read them. Run kerb-mcp in a separate process or
 * container from the agent's tool sandbox.
 */
export interface VendorEntry {
  recipient: Address;
  catId: number;
  salt: Hex;
  /**
   * Optional http(s) origins (scheme://host[:port]) this vendor serves invoices from. When set, an invoice naming
   * this vendor is paid only if the request URL has one of these origins; otherwise the adapter escalates.
   */
  origins?: string[];
}

export class VendorBook {
  private readonly byKey = new Map<string, VendorEntry>();

  constructor(entries: VendorEntry[] = []) {
    for (const e of entries) this.add(e);
  }

  static async fromFile(file: string): Promise<VendorBook> {
    const raw = JSON.parse(await readFile(file, 'utf8')) as VendorEntry[];
    return new VendorBook(raw);
  }

  add(e: VendorEntry): void {
    if (!/^0x[0-9a-fA-F]{64}$/.test(e.salt)) throw new Error('salt must be 32 bytes hex');
    if (!Number.isInteger(e.catId) || e.catId < 0 || e.catId > 0xffffffff) throw new Error('catId must be uint32');
    const entry: VendorEntry = { ...e, recipient: getAddress(e.recipient) };
    if (e.origins !== undefined) entry.origins = VendorBook.normalizeOrigins(e.origins);
    this.byKey.set(VendorBook.key(e.recipient, e.catId), entry);
  }

  /** True when every non-excluded entry lists origins (required by profiles with requireVendorOrigins). */
  allHaveOrigins(excludeAddresses?: readonly Address[]): boolean {
    const skip = new Set((excludeAddresses ?? []).map((a) => a.toLowerCase()));
    return [...this.byKey.values()].every((e) => skip.has(e.recipient.toLowerCase()) || e.origins !== undefined);
  }

  get size(): number {
    return this.byKey.size;
  }

  private static normalizeOrigins(list: unknown): string[] {
    if (!Array.isArray(list) || list.length === 0) throw new Error('vendor origins must be a non-empty array');
    return list.map((x) => {
      let u: URL;
      try {
        u = new URL(String(x));
      } catch {
        throw new Error('vendor origin is not a URL');
      }
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('vendor origin must be http(s)');
      if (u.username || u.password) throw new Error('vendor origin must not carry credentials');
      return u.origin;
    });
  }

  get(recipient: Address, catId: number): VendorEntry | undefined {
    return this.byKey.get(VendorBook.key(recipient, catId));
  }

  static key(recipient: Address, catId: number): string {
    return `${recipient.toLowerCase()}:${catId}`;
  }

  static commitment(k: Hex, recipient: Address, catId: number, salt: Hex): Hex {
    return keccak256(
      encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }, { type: 'uint32' }, { type: 'bytes32' }], [k, recipient, catId, salt]),
    );
  }
}
