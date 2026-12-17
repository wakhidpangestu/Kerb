import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * Zero-secret JSON store for the adapter's spend log and price-guard state.
 * Any object key that looks like secret material is rejected before it can reach disk.
 * Vendor salts live in a separate VendorBook file, never in this store (and never in MCP output).
 */
export const SECRET_KEY_PATTERN = /(priv|secret|salt|mnemonic|seed|password|apikey|api_key|token)/i;

export function assertNoSecrets(value: unknown, path = '$'): void {
  if (value === null || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_PATTERN.test(k)) throw new Error(`refusing to persist secret-looking key at ${path}.${k}`);
    assertNoSecrets(v, `${path}.${k}`);
  }
}

export interface SpendRecord {
  reqId: string;
  createdAt: string;
  url: string;
  purposeHash: string;
  status: 'SETTLED' | 'APPROVAL_NEEDED' | 'DEFERRED';
  reason?: string;
  txHash?: string;
  settledHandle?: string;
}

interface StoreShape {
  version: 1;
  spends: SpendRecord[];
  priceGuard: Record<string, string>;
}

export class JsonStore {
  private data: StoreShape = { version: 1, spends: [], priceGuard: {} };
  private readonly file: string | undefined;
  private constructor(file: string | undefined) {
    this.file = file;
  }

  static async open(file?: string): Promise<JsonStore> {
    const s = new JsonStore(file);
    if (file) {
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8')) as StoreShape;
        assertNoSecrets(parsed);
        s.data = parsed;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
    }
    return s;
  }

  get spends(): readonly SpendRecord[] {
    return this.data.spends;
  }

  get priceGuard(): Record<string, string> {
    return this.data.priceGuard;
  }

  async addSpend(r: SpendRecord): Promise<void> {
    assertNoSecrets(r);
    this.data.spends.push(r);
    await this.flush();
  }

  async setPriceGuard(snapshot: Record<string, string>): Promise<void> {
    this.data.priceGuard = snapshot;
    await this.flush();
  }

  private async flush(): Promise<void> {
    if (!this.file) return;
    assertNoSecrets(this.data);
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    await rename(tmp, this.file);
  }
}
