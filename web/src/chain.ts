// Read-only JSON-RPC calls to BNB Chain testnet. Nothing here signs or sends a transaction.
// The endpoint is public; override it with KERB_PUBLIC_BSC_TESTNET_RPC (only KERB_PUBLIC_* reaches the bundle).
export const RPC: string =
  (import.meta.env.KERB_PUBLIC_BSC_TESTNET_RPC as string | undefined) ||
  'https://data-seed-prebsc-1-s1.binance.org:8545';

/** One JSON-RPC call with a hard timeout, so a slow public node never leaves the UI "checking" forever. */
export async function rpc<T>(method: string, params: unknown[], timeoutMs = 6000): Promise<T> {
  const r = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`RPC HTTP ${r.status}`);
  const j = (await r.json()) as { result?: T; error?: { message: string } };
  if (j.error || j.result === undefined) throw new Error(j.error?.message ?? 'no result');
  return j.result;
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
