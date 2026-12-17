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
    this.byKey.set(VendorBook.key(e.recipient, e.catId), { ...e, recipient: getAddress(e.recipient) });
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
