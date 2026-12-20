// Single source of truth: the files the live Chain 97 run wrote. Nothing here is a hand-typed metric.
import benchmarksMd from '../../docs/TESTNET_BENCHMARKS.md?raw';
import mockTestOutput from '../../docs/phase2-test-output.txt?raw';
import deployment from '../../deployments/bsc-testnet.json';
import gatewayDeployment from '../../deployments/bsc-testnet-gateway.json';
import proof from '../../deployments/bsc-testnet-proof.json';
import smoke from '../../deployments/bsc-testnet-smoke.json';

export type TxRow = {
  label: string;
  txHash: string;
  bscscan: string;
  status: string;
  blockNumber: string;
  gasUsed: string;
  sendToReceiptMs: number;
  fheExecutorLogs: number;
  outcome?: string;
  note?: string;
};
export type LatencyRow = { what: string; ms: number; txHash?: string; attempts?: number; ok?: boolean; status?: string };
export type Check = { name: string; pass: boolean; frozen?: boolean; softPaused?: boolean; txHash?: string; bscscan?: string; tools?: string[] };

export type Badge = 'SETTLED' | 'APPROVAL_NEEDED' | 'DEFERRED' | 'frozen' | 'softPaused' | 'success' | 'drained' | 'reverted';

export const CHAIN_ID = proof.meta.chainId;
export const scanTx = (h: string) => `https://testnet.bscscan.com/tx/${h}`;
export const scanAddr = (a: string) => `https://testnet.bscscan.com/address/${a}`;

const c = deployment.contracts as Record<string, { address: string; txHash: string; gasUsed: string }>;
const gw = gatewayDeployment.ConfidentialKerbGateway as { address: string; txHash: string; gasUsed: string };
export const contracts: { name: string; address: string; deployTx?: string; gasUsed?: bigint }[] = [
  { name: 'KerbVault', address: c.KerbVault.address, deployTx: c.KerbVault.txHash, gasUsed: BigInt(c.KerbVault.gasUsed) },
  { name: 'RIP7212PasskeyVerifier', address: c.RIP7212PasskeyVerifier.address, deployTx: c.RIP7212PasskeyVerifier.txHash, gasUsed: BigInt(c.RIP7212PasskeyVerifier.gasUsed) },
  { name: 'SaltedVendorGate', address: c.SaltedVendorGate.address, deployTx: c.SaltedVendorGate.txHash, gasUsed: BigInt(c.SaltedVendorGate.gasUsed) },
  { name: 'ConfidentialKerbGateway', address: gw.address, deployTx: gw.txHash, gasUsed: BigInt(gw.gasUsed) },
  { name: 'cUSDCMock', address: proof.meta.token },
  { name: 'USDCMock', address: proof.meta.underlying },
];

export type SmokeTx = { label: string; txHash: string; bscscan: string; status: string; blockNumber: string; gasUsed: string };
export const smokeMeta = smoke.meta;
export const smokeTxs = smoke.txs as SmokeTx[];
export const smokeChecks = smoke.checks as { name: string; pass: boolean }[];

export const meta = proof.meta;
export const before = proof.before as TxRow[];
export const after = proof.after as TxRow[];
export const latency = proof.latency as LatencyRow[];
export const checks = proof.checks as Check[];

// --- latency per row: "kerb payB402 end-to-end: <label>" rows carry the adapter's wall clock for that spend.
const E2E = 'kerb payB402 end-to-end: ';
export function e2eMs(row: TxRow): number | undefined {
  return latency.find((l) => l.what === E2E + row.label)?.ms;
}

// --- latch badges. Owner-decrypt checks name their compartment (k1/k2) and carry the decrypted flags.
// They are matched, in order, to the APPROVAL_NEEDED row of the same compartment.
function latchFor(row: TxRow, idx: number): 'frozen' | 'softPaused' | undefined {
  const k = row.label.match(/^(k\d+)\b/)?.[1];
  if (!k || row.outcome !== 'APPROVAL_NEEDED') return undefined;
  const sameK = after.filter((r) => r.outcome === 'APPROVAL_NEEDED' && r.label.startsWith(k + ' '));
  const nth = sameK.indexOf(after[idx]);
  const owner = checks.filter((ch) => ch.name.includes('(owner decrypt)') && new RegExp(`\\b${k}\\b`).test(ch.name));
  const ch = owner[nth];
  if (!ch) return undefined;
  if (ch.frozen) return 'frozen';
  if (ch.softPaused) return 'softPaused';
  return undefined;
}

export function badgesFor(row: TxRow, side: 'before' | 'after', idx: number): Badge[] {
  if (row.status !== 'success') return ['reverted'];
  if (side === 'before') return row.label.includes('attacker') ? ['drained'] : ['success'];
  const o = row.outcome ?? '';
  if (o === 'SETTLED') return ['SETTLED'];
  if (o === 'APPROVAL_NEEDED') {
    const l = latchFor(row, idx);
    return l ? ['APPROVAL_NEEDED', l] : ['APPROVAL_NEEDED'];
  }
  if (o === 'DEFERRED') return ['DEFERRED'];
  if (/frozen/i.test(o)) return ['frozen'];
  return ['success'];
}

// --- hero metrics, derived.
const spends = after.filter((r) => r.outcome === 'SETTLED' || r.outcome === 'APPROVAL_NEEDED');
const settled = after.filter((r) => r.outcome === 'SETTLED').map((r) => BigInt(r.gasUsed));
const frozenRow = after.find((r, i) => badgesFor(r, 'after', i).includes('frozen') && r.outcome === 'APPROVAL_NEEDED');
const settledRef = after.find((r) => r.outcome === 'SETTLED');

const minMax = (xs: number[]) => (xs.length ? [Math.min(...xs), Math.max(...xs)] as const : undefined);

export const metrics = {
  spendGas: settled.length ? settled.reduce((a, b) => a + b, 0n) / BigInt(settled.length) : undefined,
  spendCount: spends.length,
  frozenGas: frozenRow ? BigInt(frozenRow.gasUsed) : undefined,
  settledGas: settledRef ? BigInt(settledRef.gasUsed) : undefined,
  e2e: minMax(spends.map(e2eMs).filter((x): x is number => x !== undefined)),
  confirm: minMax([...before, ...after].map((r) => r.sendToReceiptMs).filter((x) => x > 0)),
  fheLogsPerSpend: spends[0]?.fheExecutorLogs,
};

// --- cold start: written by the run into TESTNET_BENCHMARKS.md run notes ("178,591 ms for the first encrypt, 4,206 ms for the second").
const cold = benchmarksMd.match(/([\d,]+)\s*ms for the first encrypt,\s*([\d,]+)\s*ms for the second/);
const num = (s: string) => Number(s.replace(/,/g, ''));
export const coldStart = cold ? { firstMs: num(cold[1]), secondMs: num(cold[2]) } : undefined;
export const mcpColdRow = latency.find((l) => l.what.startsWith('kerb-mcp stdio'));

// --- formatting
export const fmtGas = (g: bigint) => g.toLocaleString('en-US');
// -1 (or any non-positive value) means "not recorded" in the proof JSON: show a dash, never "-0.0 s".
export const fmtS = (ms: number) => (Number.isFinite(ms) && ms > 0 ? `${(ms / 1000).toFixed(1)} s` : '–');
export const short = (h: string, n = 4) => `${h.slice(0, 2 + n)}…${h.slice(-n)}`;

// --- unified ledger for the execution console
export type Side = 'before' | 'after';
export type Moment = 'drain' | 'freeze' | 'unfreeze' | undefined;
export type LedgerRow = TxRow & {
  side: Side;
  idx: number;
  badges: Badge[];
  amount?: string; // USDC, parsed from the run's own label
  moment: Moment;
  security: boolean;
  e2e?: number;
};

const amountOf = (label: string) => label.match(/(?:transfer|spend \(|over-limit \(|hit \()\s*([\d.]+)/)?.[1] ?? label.match(/\(([\d.]+) USDC/)?.[1];

function momentOf(r: TxRow, side: Side, badges: Badge[]): Moment {
  if (side === 'before' && badges.includes('drained')) return 'drain';
  if (side === 'after' && r.outcome === 'APPROVAL_NEEDED' && badges.includes('frozen')) return 'freeze';
  if (side === 'after' && /^unfreezeSession/.test(r.label)) return 'unfreeze';
  return undefined;
}

export const ledger: LedgerRow[] = [
  ...before.map((r, i) => ({ r, side: 'before' as const, i })),
  ...after.map((r, i) => ({ r, side: 'after' as const, i })),
].map(({ r, side, i }) => {
  const badges = badgesFor(r, side, i);
  const moment = momentOf(r, side, badges);
  return {
    ...r,
    side,
    idx: i,
    badges,
    amount: amountOf(r.label),
    moment,
    security: badges.some((b) => b === 'drained' || b === 'frozen' || b === 'softPaused' || b === 'APPROVAL_NEEDED') || moment === 'unfreeze',
    e2e: e2eMs(r),
  };
});

export const maxGas = ledger.reduce((m, r) => (BigInt(r.gasUsed) > m ? BigInt(r.gasUsed) : m), 0n);
export const adapterRefusal = checks.find((c) => c.name.includes('adapter refuses attacker vendor'));
export const mcpSpend = checks.find((c) => c.name.includes('kerb_spend_b402 SETTLED'));
export const mcpTools = checks.find((c) => c.tools)?.tools ?? [];

// --- cleartext-mock gas spread, as printed by test/05-gas-symmetry in the committed local test output
const spread = mockTestOutput.match(/max-min spread \(mock[^)]*\)\s*=\s*(\d+) gas/);
export const mockSpreadGas = spread ? BigInt(spread[1]) : undefined;

// --- latency ranges by kind
const rangeOf = (xs: number[]) => (xs.length ? ([Math.min(...xs), Math.max(...xs)] as const) : undefined);
export const merchantVerify = rangeOf(latency.filter((l) => l.what.startsWith('merchant verify')).map((l) => l.ms));
export const ownerDecrypt = rangeOf(latency.filter((l) => l.what.startsWith('owner userDecrypt')).map((l) => l.ms));

// --- scenario lookups (by the run's own labels)
export const findAfter = (re: RegExp) => ledger.find((r) => r.side === 'after' && re.test(r.label));
export const drains = ledger.filter((r) => r.moment === 'drain');
export const checkBy = (re: RegExp) => checks.find((c) => re.test(c.name));
