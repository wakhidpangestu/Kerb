// Read-only JSON-RPC calls to BNB Chain testnet. Nothing here signs or sends a transaction.
// The endpoint is public; override it with KERB_PUBLIC_BSC_TESTNET_RPC (only KERB_PUBLIC_* reaches the bundle).
const DEFAULT_RPCS = [
  'https://data-seed-prebsc-1-s1.binance.org:8545',
  'https://bsc-testnet-rpc.publicnode.com',
  'https://data-seed-prebsc-2-s1.binance.org:8545',
] as const;

const CUSTOM_RPC = import.meta.env.KERB_PUBLIC_BSC_TESTNET_RPC as string | undefined;
export const RPC: string = CUSTOM_RPC || DEFAULT_RPCS[0];
const RPCS: readonly string[] = CUSTOM_RPC ? [CUSTOM_RPC] : DEFAULT_RPCS;

/** One JSON-RPC call with a hard timeout and public RPC failover, so a slow node never leaves the UI stuck. */
export async function rpc<T>(method: string, params: unknown[], timeoutMs = 6000): Promise<T> {
  let lastErr: unknown;
  for (const url of RPCS) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) throw new Error(`RPC HTTP ${r.status}`);
      const j = (await r.json()) as { result?: T; error?: { message: string } };
      if (j.error || j.result === undefined) throw new Error(j.error?.message ?? 'no result');
      return j.result;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('RPC unavailable');
}

/** Has code at each address, plus the latest block. Throws if the RPC is unreachable or on another chain. */
export async function readChain(chainId: number, addresses: string[]) {
  const chain = await rpc<string>('eth_chainId', []);
  if (parseInt(chain, 16) !== chainId) throw new Error(`RPC is on chain ${parseInt(chain, 16)}, expected ${chainId}`);
  const [hex, codes] = await Promise.all([
    rpc<string>('eth_blockNumber', []),
    Promise.all(addresses.map((a) => rpc<string>('eth_getCode', [a, 'latest']))),
  ]);
  return { block: parseInt(hex, 16), hasCode: codes.map((c) => c !== '0x' && c.length > 2) };
}
