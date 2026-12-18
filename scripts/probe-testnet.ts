/**
 * Read-only Chain 97 probe. Needs only BSC_TESTNET_RPC_URL (no keys).
 *   node scripts/probe-testnet.ts
 * Writes deployments/bsc-testnet-probe.json. Every value is read live; nothing is assumed.
 */
import { mkdir, writeFile } from 'node:fs/promises';

import { createPublicClient, http, toFunctionSelector, type Address, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet.bnbchain.org';
const client = createPublicClient({ chain: bscTestnet, transport: http(RPC) });

// Addresses from the Zama protocol registry (testnet.json) and @fhevm/solidity ZamaConfig, cross-checked in Phase 0.
const A = {
  cUSDCMock: '0xbD875FBC6048461f703691793049Da082CeF9e78',
  USDCMock: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
  ACL: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36',
  Executor: '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08',
  KMSVerifier: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB',
  InputVerifier: '0xDd378841F0125656b97818d9d371e1027Df4c424',
  HCULimit: '0x7bDfa66E82659de3e47C6bc69E97B82f7142441E',
} as const satisfies Record<string, Address>;

const view = (name: string, out: string, inputs: { type: string }[] = []) =>
  ({ type: 'function', name, stateMutability: 'view', inputs, outputs: [{ type: out }] }) as const;

async function tryRead<T>(address: Address, item: ReturnType<typeof view>, args: unknown[] = []): Promise<T | { error: string }> {
  try {
    return (await client.readContract({ address, abi: [item], functionName: item.name, args } as never)) as T;
  } catch (e) {
    return { error: (e as Error).message.split('\n')[0]!.slice(0, 160) };
  }
}

function hasSelector(code: Hex | undefined, signature: string): boolean {
  if (!code) return false;
  return code.toLowerCase().includes(toFunctionSelector(signature).slice(2).toLowerCase());
}

// RIP-7212 test vector: hash, r, s, qx, qy. Checked valid with @noble/curves p256.verify(prehash:false) on 2026-12-17.
const P256_VALID =
  '0x4cee90eb86eaa050036147a12d49004b6b9c72bd725d39d4785011fe190f0b4d' +
  'a73bd4903f0ce3b639bbbf6e8e80d16931ff4bcf5993d58468e8fb19086e8cac' +
  '36dbcd03009df8c59286b162af3bd7fcc0450c9aa81be5d10d312af6c66b1d60' +
  '4aebd3099c618202fcfe16ae7770b0c49ab5eadf74b754204a3bb6060e44eff3' +
  '7618b065f9832de4ca6ca971a7a1adc826d0f7c00181a5fb2ddf79ae00b4e10e';
const P256_INVALID = (P256_VALID.slice(0, -2) + (P256_VALID.endsWith('0e') ? '0f' : '0e')) as Hex;

const t0 = Date.now();
const block = await client.getBlock();
const out: Record<string, unknown> = {
  probedAt: new Date().toISOString(),
  rpc: RPC.replace(/\/\/[^/]*@/, '//***@'),
  chainId: await client.getChainId(),
  blockNumber: block.number.toString(),
  blockTimestamp: block.timestamp.toString(),
};

const code: Record<string, number> = {};
const codes: Record<string, Hex | undefined> = {};
for (const [name, addr] of Object.entries(A)) {
  codes[name] = await client.getCode({ address: addr });
  code[name] = codes[name] ? (codes[name]!.length - 2) / 2 : 0;
}
out.codeSizeBytes = code;

out.cUSDCMock = {
  name: await tryRead(A.cUSDCMock, view('name', 'string')),
  symbol: await tryRead(A.cUSDCMock, view('symbol', 'string')),
  decimals: await tryRead(A.cUSDCMock, view('decimals', 'uint8')),
  underlying: await tryRead(A.cUSDCMock, view('underlying', 'address')),
  rate: await tryRead(A.cUSDCMock, view('rate', 'uint256')),
  // Selector presence in (possibly proxy) bytecode is indicative only; a proxy hides the implementation.
  selectorsInBytecode: {
    'confidentialTransfer(address,bytes32)': hasSelector(codes.cUSDCMock, 'confidentialTransfer(address,bytes32)'),
    'confidentialTransferFrom(address,address,bytes32)': hasSelector(codes.cUSDCMock, 'confidentialTransferFrom(address,address,bytes32)'),
    'setOperator(address,uint48)': hasSelector(codes.cUSDCMock, 'setOperator(address,uint48)'),
    'wrap(address,uint256)': hasSelector(codes.cUSDCMock, 'wrap(address,uint256)'),
  },
  eip1967Implementation: await client.getStorageAt({
    address: A.cUSDCMock,
    slot: '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',
  }),
};
{
  // The cUSDCMock proxy hides its selectors; check them in the EIP-1967 implementation's bytecode too.
  const c = out.cUSDCMock as { eip1967Implementation?: Hex };
  const impl = ('0x' + (c.eip1967Implementation ?? '0x').slice(-40)) as Address;
  const implCode = await client.getCode({ address: impl });
  (out.cUSDCMock as Record<string, unknown>).implementation = {
    address: impl,
    matchesExpected: impl.toLowerCase() === '0xc2200ccdb8900a7678f0223528536332c2496795',
    codeSizeBytes: implCode ? (implCode.length - 2) / 2 : 0,
    selectorsInBytecode: Object.fromEntries(
      ['confidentialTransfer(address,bytes32)', 'confidentialTransferFrom(address,address,bytes32)', 'setOperator(address,uint48)', 'wrap(address,uint256)'].map((sig) => [sig, hasSelector(implCode, sig)]),
    ),
  };
}
out.USDCMock = {
  symbol: await tryRead(A.USDCMock, view('symbol', 'string')),
  decimals: await tryRead(A.USDCMock, view('decimals', 'uint8')),
  'mint(address,uint256) selector in bytecode': hasSelector(codes.USDCMock, 'mint(address,uint256)'),
};
out.hcuLimits = {
  maxHCUPerTx: await tryRead(A.HCULimit, view('getMaxHCUPerTx', 'uint256')),
  maxHCUDepthPerTx: await tryRead(A.HCULimit, view('getMaxHCUDepthPerTx', 'uint256')),
  globalHCUCapPerBlock: await tryRead(A.HCULimit, view('getGlobalHCUCapPerBlock', 'uint256')),
};

const P256 = '0x0000000000000000000000000000000000000100' as Address;
const callP256 = async (data: Hex) => {
  try {
    const r = await client.call({ to: P256, data });
    const gas = await client.estimateGas({ to: P256, data }).catch(() => null);
    return { returned: r.data ?? '0x', gasEstimateIncl21000: gas?.toString() ?? null };
  } catch (e) {
    return { error: (e as Error).message.split('\n')[0] };
  }
};
out.rip7212 = {
  address: P256,
  validVector: await callP256(P256_VALID as Hex),
  invalidVector: await callP256(P256_INVALID),
  interpretation: 'active iff validVector.returned == 0x…01 (32 bytes) and invalidVector.returned == 0x',
};
// Relayer reachability: GET {relayerUrl}/v2/keyurl (the public key-material endpoint the SDK fetches).
const RELAYER = process.env.ZAMA_RELAYER_URL || 'https://relayer.testnet.zama.org';
{
  const r0 = performance.now();
  try {
    const res = await fetch(`${RELAYER}/v2/keyurl`, { signal: AbortSignal.timeout(15_000) });
    out.relayer = { url: RELAYER, endpoint: '/v2/keyurl', httpStatus: res.status, reachable: res.ok, latencyMs: Math.round(performance.now() - r0) };
  } catch (e) {
    out.relayer = { url: RELAYER, endpoint: '/v2/keyurl', reachable: false, error: (e as Error).message.slice(0, 160) };
  }
}
out.elapsedMs = Date.now() - t0;

await mkdir('deployments', { recursive: true });
await writeFile('deployments/bsc-testnet-probe.json', JSON.stringify(out, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
console.log(JSON.stringify(out, (_, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
