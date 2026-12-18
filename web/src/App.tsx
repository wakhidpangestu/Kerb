import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  Flame,
  Gauge,
  Hourglass,
  KeyRound,
  Lock,
  PauseCircle,
  Radio,
  Scale,
  ShieldCheck,
  Timer,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { useOwnerApi } from './api.ts';
import {
  after,
  badgesFor,
  before,
  CHAIN_ID,
  checks,
  coldStart,
  contracts,
  e2eMs,
  fmtGas,
  fmtS,
  mcpColdRow,
  meta,
  metrics,
  scanAddr,
  scanTx,
  short,
  type Badge,
  type TxRow,
} from './data.ts';

export default function App() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Header />
      <Metrics />
      <Timeline />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <McpPanel />
        <ChecksPanel />
      </div>
      <Footer />
    </div>
  );
}

// ---------------------------------------------------------------- header
function Header() {
  const api = useOwnerApi();
  return (
    <header className="glass p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-400/30">
            <ShieldCheck className="h-5 w-5 text-emerald-300" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Kerb</h1>
            <p className="text-sm text-neutral-400">Spending firewall for AI agents · encrypted limits, Passkey-only admin</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-medium text-amber-200">
            <Radio className="h-3.5 w-3.5" /> BSC Testnet · Chain {CHAIN_ID}
          </span>
          {api.mode === 'live' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs text-emerald-200">
              <Activity className="h-3.5 w-3.5" /> owner API live
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-neutral-300"
              title="Showing deployments/bsc-testnet-proof.json. Start the self-hosted owner API and set KERB_API_TARGET to see live events."
            >
              <Clock className="h-3.5 w-3.5" /> proof run {new Date(meta.finishedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC
            </span>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {contracts.map((c) => (
          <AddressChip key={c.name} name={c.name} address={c.address} />
        ))}
      </div>
      {api.mode === 'live' && api.trace.length > 0 && (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="mb-2 text-xs uppercase tracking-wide text-neutral-500">Recent vault events (owner API)</p>
          <ul className="grid gap-1 font-mono text-xs text-neutral-300 sm:grid-cols-2">
            {api.trace.map((e) => (
              <li key={e.id} className="flex items-center gap-2">
                <span className="text-neutral-500">#{e.blockNumber}</span>
                <span>{e.event}</span>
                <a className="text-sky-300 hover:underline" href={scanTx(e.txHash)} target="_blank" rel="noreferrer noopener">
                  {short(e.txHash)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}

function AddressChip({ name, address }: { name: string; address: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };
  return (
    <div className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 py-1 pl-3 pr-1 text-xs">
      <span className="text-neutral-400">{name}</span>
      <code className="font-mono text-neutral-200">{short(address, 4)}</code>
      <button onClick={copy} className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white" aria-label={`Copy ${name} address`}>
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
      <a href={scanAddr(address)} target="_blank" rel="noreferrer noopener" className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white" aria-label={`${name} on BscScan`}>
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

// ---------------------------------------------------------------- metrics
function Metrics() {
  const { spendGas, frozenGas, settledGas, e2e, confirm, fheLogsPerSpend } = metrics;
  const delta = frozenGas !== undefined && settledGas !== undefined ? frozenGas - settledGas : undefined;
  const pct = delta !== undefined && settledGas ? (Number(delta) / Number(settledGas)) * 100 : undefined;
  return (
    <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <MetricCard icon={<Flame className="h-4 w-4" />} title="Gas per spend" value={spendGas !== undefined ? `~${(Number(spendGas) / 1e6).toFixed(2)}M` : 'n/a'}>
        mean of {after.filter((r) => r.outcome === 'SETTLED').length} settled <code>spend()</code> txs{spendGas !== undefined ? ` (${fmtGas(spendGas)})` : ''}
      </MetricCard>
      <MetricCard icon={<Scale className="h-4 w-4" />} title="Gas symmetry delta" value={delta !== undefined ? `~${(Number(delta) / 1000).toFixed(1)}k` : 'n/a'}>
        frozen {frozenGas !== undefined ? fmtGas(frozenGas) : '?'} vs settled {settledGas !== undefined ? fmtGas(settledGas) : '?'}
        {pct !== undefined ? ` · ${pct.toFixed(2)}%` : ''}
      </MetricCard>
      <MetricCard icon={<Timer className="h-4 w-4" />} title="Warm spend latency" value={e2e ? `${fmtS(e2e[0])}–${fmtS(e2e[1])}` : 'n/a'}>
        end to end incl. merchant decrypt{confirm ? ` · confirm ${fmtS(confirm[0])}–${fmtS(confirm[1])}` : ''}
      </MetricCard>
      <MetricCard icon={<Cpu className="h-4 w-4" />} title="HCU" value="Not reported">
        SDK/relayer expose no per-tx HCU{fheLogsPerSpend !== undefined ? ` · ${fheLogsPerSpend} FHE executor logs per spend (op count)` : ''}
      </MetricCard>
    </section>
  );
}

function MetricCard({ icon, title, value, children }: { icon: ReactNode; title: string; value: string; children: ReactNode }) {
  return (
    <div className="glass p-4">
      <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-neutral-400">
        {icon}
        {title}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      <p className="mt-1 text-xs leading-relaxed text-neutral-400">{children}</p>
    </div>
  );
}

// ---------------------------------------------------------------- timeline
function Timeline() {
  const [view, setView] = useState<'split' | 'before' | 'after'>('split');
  return (
    <section className="glass mt-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Before / after on Chain {CHAIN_ID}</h2>
          <p className="text-sm text-neutral-400">Same agent, same prompt injection. Every row is a real transaction from the proof run.</p>
        </div>
        <div className="inline-flex rounded-lg border border-white/10 bg-black/30 p-0.5 text-xs">
          {(['split', 'before', 'after'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`rounded-md px-3 py-1.5 capitalize ${view === v ? 'bg-white/10 text-white' : 'text-neutral-400 hover:text-white'}`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      <WarmupBanner />
      <div className={`mt-4 grid gap-4 ${view === 'split' ? 'lg:grid-cols-2' : ''}`}>
        {view !== 'after' && (
          <Column title="Before: unprotected agent" tone="red" subtitle="limit lives in agent RAM">
            {before.map((r, i) => (
              <Row key={r.txHash} row={r} badges={badgesFor(r, 'before', i)} />
            ))}
          </Column>
        )}
        {view !== 'before' && (
          <Column title="After: behind Kerb" tone="emerald" subtitle="limits encrypted on-chain, Passkey-only changes">
            {after.map((r, i) => (
              <Row key={r.txHash} row={r} badges={badgesFor(r, 'after', i)} />
            ))}
            {checks.some((c) => c.name.includes('adapter refuses attacker vendor') && c.pass) && (
              <li className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span>Attacker as vendor (via adapter)</span>
                  <BadgePill b="DEFERRED" label="refused, no tx" />
                </div>
              </li>
            )}
          </Column>
        )}
      </div>
    </section>
  );
}

function WarmupBanner() {
  if (!coldStart && !mcpColdRow) return null;
  return (
    <div className="mt-4 flex items-start gap-3 rounded-xl border border-sky-400/20 bg-sky-400/5 p-3 text-sm">
      <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
      <p className="text-neutral-300">
        <span className="font-medium text-sky-200">Warm-up: </span>
        the first FHE encrypt in a fresh process downloads the network key material
        {coldStart ? ` (${fmtS(coldStart.firstMs)} cold, ${fmtS(coldStart.secondMs)} after)` : ''}.
        {mcpColdRow ? ` The first kerb-mcp spend in a fresh process took ${fmtS(mcpColdRow.ms)}.` : ''} kerb-mcp now warms the SDK in the background
        (encrypt-only, no tx).
      </p>
    </div>
  );
}

function Column({ title, subtitle, tone, children }: { title: string; subtitle: string; tone: 'red' | 'emerald'; children: ReactNode }) {
  const ring = tone === 'red' ? 'border-red-400/20' : 'border-emerald-400/20';
  const dot = tone === 'red' ? 'bg-red-400' : 'bg-emerald-400';
  return (
    <div className={`rounded-2xl border ${ring} bg-black/20 p-4`}>
      <div className="mb-3 flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        <h3 className="font-medium">{title}</h3>
        <span className="text-xs text-neutral-500">· {subtitle}</span>
      </div>
      <ol className="space-y-2">{children}</ol>
    </div>
  );
}

function Row({ row, badges }: { row: TxRow; badges: Badge[] }) {
  const e2e = e2eMs(row);
  return (
    <li className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="font-medium text-neutral-100">{row.label}</span>
        <div className="flex flex-wrap gap-1">
          {badges.map((b) => (
            <BadgePill key={b} b={b} />
          ))}
        </div>
      </div>
      {row.note && <p className="mt-1 text-xs text-neutral-400">{row.note}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-400">
        <span className="inline-flex items-center gap-1">
          <Gauge className="h-3.5 w-3.5" /> <span className="tabular-nums text-neutral-200">{fmtGas(BigInt(row.gasUsed))}</span> gas
        </span>
        {e2e !== undefined ? (
          <span className="inline-flex items-center gap-1">
            <Timer className="h-3.5 w-3.5" /> {fmtS(e2e)} end to end
          </span>
        ) : row.sendToReceiptMs > 0 ? (
          <span className="inline-flex items-center gap-1">
            <Timer className="h-3.5 w-3.5" /> {fmtS(row.sendToReceiptMs)} confirm
          </span>
        ) : null}
        <span title="FHE executor logs in the receipt: an operation count, not HCU">{row.fheExecutorLogs} FHE ops</span>
        <a href={row.bscscan || scanTx(row.txHash)} target="_blank" rel="noreferrer noopener" className="ml-auto inline-flex items-center gap-1 font-mono text-sky-300 hover:underline">
          {short(row.txHash)} <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </li>
  );
}

const BADGE: Record<Badge, { cls: string; icon: ReactNode; text: string }> = {
  SETTLED: { cls: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200', icon: <CheckCircle2 className="h-3 w-3" />, text: 'SETTLED' },
  APPROVAL_NEEDED: { cls: 'border-violet-400/30 bg-violet-400/10 text-violet-200', icon: <KeyRound className="h-3 w-3" />, text: 'APPROVAL_NEEDED' },
  DEFERRED: { cls: 'border-white/15 bg-white/5 text-neutral-300', icon: <Clock className="h-3 w-3" />, text: 'DEFERRED' },
  frozen: { cls: 'border-red-400/30 bg-red-400/10 text-red-200', icon: <Lock className="h-3 w-3" />, text: 'frozen' },
  softPaused: { cls: 'border-amber-400/30 bg-amber-400/10 text-amber-200', icon: <PauseCircle className="h-3 w-3" />, text: 'softPaused' },
  success: { cls: 'border-white/15 bg-white/5 text-neutral-300', icon: <Wrench className="h-3 w-3" />, text: 'setup' },
  drained: { cls: 'border-red-500/40 bg-red-500/15 text-red-200', icon: <AlertTriangle className="h-3 w-3" />, text: 'funds to attacker' },
  reverted: { cls: 'border-red-400/30 bg-red-400/10 text-red-200', icon: <XCircle className="h-3 w-3" />, text: 'reverted' },
};

function BadgePill({ b, label }: { b: Badge; label?: string }) {
  const s = BADGE[b];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.cls}`}>
      {s.icon}
      {label ?? s.text}
    </span>
  );
}

// ---------------------------------------------------------------- MCP + checks
function McpPanel() {
  return (
    <section className="glass p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Cpu className="h-4 w-4 text-neutral-400" /> kerb-mcp · 2 live tools
      </h2>
      <p className="mt-1 text-sm text-neutral-400">The only surface the LLM sees. Strict output schemas; no caps, budgets, flags, salts or vendor list ever leave it.</p>
      <div className="mt-4 space-y-3">
        <Tool
          name="kerb_spend_b402"
          input={['url: http(s) URL', 'purposeHash: bytes32', 'maxExpectedPrice: integer base units (string)']}
          output='{ status: "SETTLED" | "APPROVAL_NEEDED" | "DEFERRED", txHash?, reqId?, resource? }'
          note="resource = merchant body, ≤ 8 KB UTF-8, untrusted data (shown as escaped text only)"
        />
        <Tool name="kerb_status" input={['compartmentId: bytes32']} output="{ active: boolean, cooldownSec: int, nextNonce: int }" />
      </div>
      <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs leading-relaxed text-neutral-300">
        <p className="flex items-center gap-1.5 font-medium text-emerald-200">
          <KeyRound className="h-3.5 w-3.5" /> Key isolation
        </p>
        kerb-mcp reads only <code>AGENT_PRIVATE_KEY</code> (gas only, no ACL on any policy ciphertext). Owner, deployer and merchant keys are stripped from its env
        and it builds no decryptor. The owner watcher API is self-hosted by the owner.
      </div>
    </section>
  );
}

function Tool({ name, input, output, note }: { name: string; input: string[]; output: string; note?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-3">
      <code className="text-sm font-semibold text-sky-200">{name}</code>
      <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <p className="mb-1 uppercase tracking-wide text-neutral-500">input</p>
          <ul className="space-y-0.5 font-mono text-neutral-300">
            {input.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-1 uppercase tracking-wide text-neutral-500">output (strict)</p>
          <p className="break-words font-mono text-neutral-300">{output}</p>
        </div>
      </div>
      {note && <p className="mt-2 text-xs text-neutral-500">{note}</p>}
    </div>
  );
}

function ChecksPanel() {
  const passed = checks.filter((c) => c.pass).length;
  return (
    <section className="glass p-5">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <ShieldCheck className="h-4 w-4 text-neutral-400" /> Proof checks
        </h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${passed === checks.length ? 'bg-emerald-400/15 text-emerald-200' : 'bg-red-400/15 text-red-200'}`}>
          {passed}/{checks.length} pass
        </span>
      </div>
      <ul className="mt-3 space-y-1.5 text-sm">
        {checks.map((c) => (
          <li key={c.name} className="flex items-start gap-2">
            {c.pass ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />}
            <span className="text-neutral-300">
              {c.name}
              {c.txHash && (
                <a href={c.bscscan ?? scanTx(c.txHash)} target="_blank" rel="noreferrer noopener" className="ml-2 font-mono text-xs text-sky-300 hover:underline">
                  {short(c.txHash)}
                </a>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Footer() {
  return (
    <footer className="mt-8 text-center text-xs text-neutral-500">
      Data: <code>deployments/bsc-testnet.json</code>, <code>deployments/bsc-testnet-proof.json</code>, <code>docs/TESTNET_BENCHMARKS.md</code>. Read-only view;
      no keys in this app. <code>kerb_open_escrow</code> is on the roadmap.
    </footer>
  );
}
