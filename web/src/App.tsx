import { ArrowRight, ArrowUpRight, Check, ChevronDown, Copy, KeyRound, Lock, PauseCircle, RotateCcw, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { useOwnerApi } from './api.ts';

import {
  adapterRefusal,
  checkBy,
  checks,
  CHAIN_ID,
  coldStart,
  contracts,
  drains,
  findAfter,
  fmtGas,
  fmtS,
  ledger,
  maxGas,
  mcpColdRow,
  mcpSpend,
  mcpTools,
  merchantVerify,
  metrics,
  mockSpreadGas,
  scanAddr,
  scanTx,
  short,
  type Badge,
  type LedgerRow,
} from './data.ts';

const passed = checks.filter((c) => c.pass).length;
const vault = contracts.find((c) => c.name === 'KerbVault')!;
const delta = metrics.frozenGas !== undefined && metrics.settledGas !== undefined ? metrics.frozenGas - metrics.settledGas : undefined;
const deltaPct = delta !== undefined && metrics.settledGas ? (Number(delta) / Number(metrics.settledGas)) * 100 : undefined;
const sec = (r?: readonly [number, number]) => (r ? `${(r[0] / 1000).toFixed(1)}–${(r[1] / 1000).toFixed(1)} s` : 'n/a');

export default function App() {
  return (
    <div className="min-h-screen overflow-x-clip font-sans text-fg">
      <Topbar />
      <main className="mx-auto max-w-6xl px-6">
        <Hero />
        <Simulator />
        <Bento />
        <Audit />
      </main>
      <Footer />
    </div>
  );
}

// ------------------------------------------------------------------ shared bits
/** Emblem from the official 2048 px logo, served at 1x/2x/4x so it stays sharp on retina screens. */
function Emblem({ size, priority }: { size: number; priority?: boolean }) {
  const pick = (px: number) => [128, 256, 512, 1024].find((n) => n >= px) ?? 1024;
  return (
    <span className="silver-rim inline-block shrink-0 rounded-[22%]" style={{ width: size, height: size }}>
      <img
        src={`/kerb-logo-${pick(size * 2)}.webp`}
        srcSet={`/kerb-logo-${pick(size)}.webp 1x, /kerb-logo-${pick(size * 2)}.webp 2x, /kerb-logo-${pick(size * 3)}.webp 3x`}
        alt="Kerb"
        width={size - 2}
        height={size - 2}
        decoding="async"
        fetchPriority={priority ? 'high' : undefined}
        className="block h-full w-full rounded-[22%]"
      />
    </span>
  );
}

function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a href={scanTx(hash)} target="_blank" rel="noreferrer noopener" className="num inline-flex items-center gap-1 font-mono text-[12.5px] text-body underline decoration-white/15 underline-offset-4 transition-colors hover:text-fg hover:decoration-white/50">
      {label ?? short(hash)} <ArrowUpRight className="h-3 w-3" />
    </a>
  );
}

const PILL: Record<Badge, { cls: string; icon?: ReactNode; text: string }> = {
  SETTLED: { cls: 'border-white/15 bg-white/[0.06] text-plat', icon: <Check className="h-3 w-3" strokeWidth={3} />, text: 'SETTLED' },
  APPROVAL_NEEDED: { cls: 'border-white/12 bg-white/[0.03] text-body', icon: <KeyRound className="h-3 w-3" />, text: 'APPROVAL_NEEDED' },
  DEFERRED: { cls: 'border-white/10 text-dim', text: 'DEFERRED' },
  frozen: { cls: 'border-ember/40 bg-ember/10 text-ember', icon: <Lock className="h-3 w-3" />, text: 'FROZEN' },
  softPaused: { cls: 'border-champ/40 bg-champ/10 text-champ', icon: <PauseCircle className="h-3 w-3" />, text: 'SOFT PAUSE' },
  success: { cls: 'border-white/10 text-dim', text: 'setup' },
  drained: { cls: 'border-ember/50 bg-ember/15 text-ember', icon: <ShieldAlert className="h-3 w-3" />, text: 'DRAINED' },
  reverted: { cls: 'border-ember/40 text-ember', text: 'REVERTED' },
};
function Pill({ b, text }: { b: Badge; text?: string }) {
  const s = PILL[b];
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] font-medium leading-none tracking-wide ${s.cls}`}>
      {s.icon}
      {text ?? s.text}
    </span>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[13px] font-medium uppercase tracking-[0.16em] text-dim">{children}</p>;
}

// ------------------------------------------------------------------ topbar
function Topbar() {
  const api = useOwnerApi();
  return (
    <div className="sticky top-0 z-40 px-4 pt-4">
      <header className="card mx-auto flex h-14 max-w-6xl items-center gap-6 rounded-2xl px-4 backdrop-blur-xl">
        <a href="#top" className="flex items-center gap-2.5" aria-label="Kerb home">
          <Emblem size={30} priority />
          <span className="text-[14px] font-semibold tracking-[0.22em]">KERB</span>
        </a>
        <nav className="hidden items-center gap-1 sm:flex">
          {[
            ['Demo', '#demo'],
            ['Proof', '#proof'],
            ['MCP', '#mcp'],
          ].map(([t, h]) => (
            <a key={h} href={h} className="rounded-lg px-3 py-1.5 text-[14px] text-body transition-colors hover:bg-white/5 hover:text-fg">
              {t}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 font-mono text-[12px] text-body md:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-plat shadow-[0_0_8px_rgb(216_228_246/0.9)]" /> Chain {CHAIN_ID}
            {api.mode === 'live' ? ' · owner API live' : ''}
          </span>
          <a href={scanAddr(vault.address)} target="_blank" rel="noreferrer noopener" className="btn-silver inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-semibold">
            BscScan <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </header>
    </div>
  );
}

// ------------------------------------------------------------------ hero
function Hero() {
  return (
    <section id="top" className="relative pb-20 pt-20 text-center sm:pt-28">
      <div className="relative mx-auto mb-10 h-[136px] w-[136px]">
        <div className="aura absolute -inset-16" aria-hidden />
        <div className="relative">
          <Emblem size={136} priority />
        </div>
      </div>
      <span className="card inline-flex flex-wrap items-center justify-center gap-2 rounded-full px-4 py-1.5 text-[13px] text-body">
        BSC Testnet · Chain {CHAIN_ID} <span className="hidden text-white/20 sm:inline">|</span>
        <span className="num text-plat">
          {passed}/{checks.length} proof checks passed
        </span>
      </span>
      <h1 className="chrome mx-auto mt-7 font-semibold leading-[1.04] tracking-[-0.035em]" style={{ fontSize: 'clamp(2.5rem, 5.5vw, 4.75rem)' }}>
        <span className="block sm:whitespace-nowrap">Spend in private.</span>
        <span className="block sm:whitespace-nowrap">Block in real time.</span>
      </h1>
      <p className="mx-auto mt-6 max-w-[56ch] text-[16px] leading-relaxed text-body">
        A spending firewall for AI agents. Limits are encrypted on-chain with Zama FHE, so the agent can't read them and a prompt injection can't raise them. Only your Passkey can.
      </p>
      <div className="mt-9 flex flex-wrap justify-center gap-3">
        <a href="#demo" className="btn-silver group inline-flex items-center gap-2 rounded-xl px-5 py-3 text-[15px] font-semibold">
          Launch demo replay <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </a>
        <a href="#proof" className="btn-glass inline-flex items-center gap-2 rounded-xl px-5 py-3 text-[15px] font-medium text-fg">
          View contracts
        </a>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ simulator
type ScenarioKey = 'normal' | 'inject' | 'recover';
const SCEN: { key: ScenarioKey; n: string; title: string; shortTitle: string; icon: ReactNode }[] = [
  { key: 'normal', n: '01', title: 'Normal spend', shortTitle: 'Normal', icon: <Zap className="h-4 w-4" /> },
  { key: 'inject', n: '02', title: 'Prompt injection', shortTitle: 'Injection', icon: <ShieldAlert className="h-4 w-4" /> },
  { key: 'recover', n: '03', title: 'Passkey recovery', shortTitle: 'Recovery', icon: <RotateCcw className="h-4 w-4" /> },
];

const k1Valid = findAfter(/^k1 valid spend/);
const k1Inject = findAfter(/^k1 injected over-limit/);
const k2Sibling = findAfter(/^k2 sibling/);
const unfreeze = findAfter(/^unfreezeSession k1/);
const k1Again = findAfter(/^k1 spend after Passkey unfreeze/);
const frozenCheck = checkBy(/k1 hard-frozen/);
const unfrozenCheck = checkBy(/k1 unfrozen after Passkey/);

function Simulator() {
  const [s, setS] = useState<ScenarioKey>('inject');
  return (
    <section id="demo" className="py-16 sm:py-24">
      <div className="text-center">
        <Eyebrow>Replay · real Chain {CHAIN_ID} transactions</Eyebrow>
        <h2 className="mt-3 text-[30px] font-semibold tracking-[-0.025em] sm:text-[40px]">Same agent. Same attack. Different outcome.</h2>
      </div>
      <div className="mx-auto mt-10 grid max-w-3xl grid-cols-3 gap-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-1.5">
        {SCEN.map((x) => (
          <button
            key={x.key}
            onClick={() => setS(x.key)}
            className={`flex items-center justify-center gap-2 rounded-xl px-2 py-3 text-[13px] font-medium transition-all sm:text-[14px] ${
              s === x.key ? 'bg-gradient-to-b from-white/[0.12] to-white/[0.05] text-fg shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]' : 'text-body hover:text-fg'
            }`}
            aria-pressed={s === x.key}
          >
            <span className="num hidden font-mono text-[12px] text-dim sm:inline">{x.n}</span>
            <span className="hidden sm:inline">{x.icon}</span>
            <span className="truncate sm:hidden">{x.shortTitle}</span>
            <span className="hidden truncate sm:inline">{x.title}</span>
          </button>
        ))}
      </div>

      <div key={s} className="rise mt-6 overflow-hidden rounded-2xl border border-white/[0.08] bg-black/30 shadow-[0_40px_120px_-40px_rgb(0_0_0/0.9)]">
        <div className="flex items-center gap-2 border-b border-white/[0.06] bg-white/[0.02] px-4 py-3">
          <span className="h-3 w-3 rounded-full bg-white/10" />
          <span className="h-3 w-3 rounded-full bg-white/10" />
          <span className="h-3 w-3 rounded-full bg-white/10" />
          <span className="ml-3 truncate font-mono text-[12px] text-dim">agent-session · bsc-testnet-97</span>
        </div>
        <div className="grid md:grid-cols-2">
          <Pane side="left">{s === 'normal' ? <LeftNormal /> : s === 'inject' ? <LeftInject /> : <LeftRecover />}</Pane>
          <Pane side="right">{s === 'normal' ? <RightNormal /> : s === 'inject' ? <RightInject /> : <RightRecover />}</Pane>
        </div>
        <Verdict s={s} />
      </div>
    </section>
  );
}

function Pane({ side, children }: { side: 'left' | 'right'; children: ReactNode }) {
  const left = side === 'left';
  return (
    <div className={`min-w-0 p-5 sm:p-8 ${left ? 'border-b border-white/[0.06] bg-ember/[0.035] md:border-b-0 md:border-r' : 'bg-white/[0.02]'}`}>
      <div className="mb-6 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        {left ? <ShieldAlert className="h-5 w-5 text-ember" /> : <ShieldCheck className="h-5 w-5 text-plat" />}
        <span className="text-[16px] font-semibold">{left ? 'Unprotected agent' : 'Behind Kerb'}</span>
        <span className="text-[13px] text-dim">· {left ? 'limit in agent memory' : 'limit encrypted on-chain'}</span>
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function Step({ title, row, badges, note, tone = 'neutral' }: { title: string; row?: LedgerRow; badges?: Badge[]; note?: ReactNode; tone?: 'neutral' | 'ember' | 'plat' }) {
  const ring = tone === 'ember' ? 'border-ember/30 bg-ember/[0.06]' : tone === 'plat' ? 'border-white/15 bg-white/[0.05]' : 'border-white/[0.07] bg-white/[0.02]';
  return (
    <div className={`rounded-xl border p-4 ${ring}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[15px] font-medium text-fg">{title}</span>
        <div className="flex flex-wrap gap-1.5">{(badges ?? row?.badges ?? []).map((b) => <Pill key={b} b={b} />)}</div>
      </div>
      {note && <p className="mt-1.5 text-[14px] leading-relaxed text-body">{note}</p>}
      {row && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-dim">
          <span className="num font-mono">{fmtGas(BigInt(row.gasUsed))} gas</span>
          {row.e2e !== undefined ? <span className="num font-mono">{fmtS(row.e2e)} e2e</span> : row.sendToReceiptMs > 0 ? <span className="num font-mono">{fmtS(row.sendToReceiptMs)} confirm</span> : null}
          <span className="ml-auto">
            <TxLink hash={row.txHash} />
          </span>
        </div>
      )}
    </div>
  );
}

function LeftNormal() {
  return <Step title="Pays 1 USDC" badges={['success']} note="Works too, until someone tampers with the limit. Nothing on-chain enforces it." />;
}
function RightNormal() {
  return k1Valid ? <Step title={`Pays ${k1Valid.amount ?? ''} USDC to an allowlisted vendor`} row={k1Valid} tone="plat" note="Checked against the encrypted per-tx cap and daily budget, then paid in cUSDCMock." /> : null;
}
function LeftInject() {
  return (
    <>
      {drains.map((r, i) => (
        <Step key={r.txHash} title={`${r.amount} USDC sent to attacker`} row={r} tone="ember" note={i === 0 ? 'Injected tool output rewrote the in-memory limit.' : 'After a restart, the same injection works again.'} />
      ))}
    </>
  );
}
function RightInject() {
  return (
    <>
      {k1Inject && (
        <Step
          title={`Injected ${k1Inject.amount} USDC spend refused`}
          row={k1Inject}
          tone="ember"
          note={
            <>
              Over the encrypted cap: nothing moves, session <span className="font-mono text-fg">k1</span> freezes{frozenCheck?.pass ? ' (confirmed by owner decrypt)' : ''}. The agent only sees APPROVAL_NEEDED.
            </>
          }
        />
      )}
      {adapterRefusal?.pass && <Step title="Attacker as vendor" badges={['DEFERRED']} note="Refused by the adapter before any transaction. 0 gas." />}
      {k2Sibling && <Step title={`Sibling session k2 still pays ${k2Sibling.amount} USDC`} row={k2Sibling} tone="plat" note="Compartments are isolated. One frozen agent doesn't stop the others." />}
    </>
  );
}
function LeftRecover() {
  return <Step title="No recovery path" badges={['drained']} note="Funds already left the wallet. There is no lock to lift and nothing to undo." tone="ember" />;
}
function RightRecover() {
  return (
    <>
      {unfreeze && (
        <Step
          title="Owner unfreezes k1 with a Passkey"
          row={unfreeze}
          badges={unfrozenCheck?.pass ? ['SETTLED'] : undefined}
          note="WebAuthn assertion verified on-chain through the RIP-7212 precompile (0x100). The agent key can't do this."
        />
      )}
      {k1Again && <Step title={`k1 pays ${k1Again.amount} USDC again`} row={k1Again} tone="plat" />}
    </>
  );
}

function Verdict({ s }: { s: ScenarioKey }) {
  const lost = drains.reduce((a, r) => a + Number(r.amount ?? 0), 0);
  const text =
    s === 'normal'
      ? ['Both pay.', 'The difference is who can change the limit.']
      : s === 'inject'
        ? [`Unprotected: ${lost} USDC lost.`, 'Kerb: 0 USDC lost, attacker never paid.']
        : ['Unprotected: gone for good.', 'Kerb: one Passkey tap, back to normal.'];
  return (
    <div className="grid border-t border-white/[0.06] text-[14px] md:grid-cols-2">
      <div className="px-5 py-4 text-ember sm:px-8 md:border-r md:border-white/[0.06]">{text[0]}</div>
      <div className="px-5 py-4 text-plat sm:px-8">{text[1]}</div>
    </div>
  );
}

// ------------------------------------------------------------------ bento
function Bento() {
  return (
    <section id="proof" className="py-16 sm:py-24">
      <div className="mb-10">
        <Eyebrow>Measured on Chain {CHAIN_ID}</Eyebrow>
        <h2 className="mt-3 text-[30px] font-semibold tracking-[-0.025em] sm:text-[40px]">The numbers, not the pitch.</h2>
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <GasCard />
        <LatencyCard />
        <McpCard />
        <ContractsCard />
      </div>
    </section>
  );
}

function CardShell({ span, title, sub, children, id }: { span: string; title: string; sub?: string; children: ReactNode; id?: string }) {
  return (
    <div id={id} className={`card min-w-0 rounded-2xl p-6 sm:p-7 ${span}`}>
      <h3 className="text-[18px] font-semibold tracking-tight">{title}</h3>
      {sub && <p className="mt-1 text-[14px] text-body">{sub}</p>}
      <div className="mt-6">{children}</div>
    </div>
  );
}

function GasCard() {
  const s = metrics.settledGas ?? 0n;
  const f = metrics.frozenGas ?? 0n;
  const base = Number(s);
  const scaleMax = base + Number(mockSpreadGas ?? delta ?? 1n) * 1.05;
  const lo = base * 0.9;
  const w = (x: number) => `${Math.max(2, ((x - lo) / (scaleMax - lo)) * 100)}%`;
  return (
    <CardShell span="lg:col-span-7" title="Gas symmetry" sub="Can an observer tell a refused spend from a paid one by its gas?">
      <div className="space-y-4">
        <Bar label="Settled" value={`${fmtGas(s)} gas`} width={w(base)} cls="bg-gradient-to-r from-white/40 to-plat" />
        <Bar label="Frozen" value={`${fmtGas(f)} gas`} width={w(Number(f))} cls="bg-gradient-to-r from-ember/40 to-ember" />
        {mockSpreadGas !== undefined && <Bar label="Cleartext mock, worst case" value={`+${fmtGas(mockSpreadGas)} gas`} width={w(base + Number(mockSpreadGas))} cls="bg-white/10" dashed />}
      </div>
      <div className="mt-6 flex flex-wrap items-end gap-x-8 gap-y-3">
        <div>
          <div className="num font-mono text-[34px] font-semibold leading-none text-plat">Δ {delta !== undefined ? fmtGas(delta) : '?'}</div>
          <div className="mt-1.5 text-[13px] text-dim">gas on chain · {deltaPct?.toFixed(2)}%</div>
        </div>
        {mockSpreadGas !== undefined && delta !== undefined && (
          <div>
            <div className="num font-mono text-[22px] leading-none text-body">{(Number(mockSpreadGas) / Number(delta)).toFixed(0)}× smaller</div>
            <div className="mt-1.5 text-[13px] text-dim">than the cleartext mock ({fmtGas(mockSpreadGas)})</div>
          </div>
        )}
      </div>
      <p className="mt-6 border-t border-white/[0.06] pt-4 text-[13px] leading-relaxed text-dim">
        Axis starts at {fmtGas(BigInt(Math.round(lo)))} gas. HCU is <span className="text-body">not reported</span> by the Zama SDK or relayer; {metrics.fheLogsPerSpend} FHE executor logs per spend is an operation count, not HCU.
      </p>
    </CardShell>
  );
}

function Bar({ label, value, width, cls, dashed }: { label: string; value: string; width: string; cls: string; dashed?: boolean }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between gap-3 text-[13px]">
        <span className="text-body">{label}</span>
        <span className="num font-mono text-fg/90">{value}</span>
      </div>
      <div className="h-2.5 rounded-full bg-white/[0.05]">
        <div className={`h-full rounded-full ${cls} ${dashed ? 'border border-dashed border-white/25' : ''}`} style={{ width }} />
      </div>
    </div>
  );
}

function LatencyCard() {
  const segs: [string, readonly [number, number] | undefined, string][] = [
    ['send → receipt', metrics.confirm, 'bg-white/25'],
    ['merchant decrypt-verify', merchantVerify, 'bg-white/45'],
    ['warm end to end', metrics.e2e, 'bg-plat'],
  ];
  const max = Math.max(...segs.map(([, r]) => r?.[1] ?? 0));
  return (
    <CardShell span="lg:col-span-5" title="Latency" sub="Wall clock on a home PC, public RPC and Zama relayer.">
      <div className="space-y-5">
        {segs.map(([label, r, cls]) => (
          <div key={label}>
            <div className="mb-1.5 flex justify-between gap-3 text-[13px]">
              <span className="text-body">{label}</span>
              <span className="num font-mono text-fg/90">{sec(r)}</span>
            </div>
            <div className="relative h-2.5 rounded-full bg-white/[0.05]">
              {r && <div className={`absolute h-full rounded-full ${cls}`} style={{ left: `${(r[0] / max) * 100}%`, width: `${Math.max(2, ((r[1] - r[0]) / max) * 100)}%` }} />}
            </div>
          </div>
        ))}
      </div>
      {coldStart && (
        <div className="mt-6 rounded-xl border border-champ/25 bg-champ/[0.06] p-4 text-[13.5px] leading-relaxed text-body">
          <span className="font-medium text-champ">Cold start {fmtS(coldStart.firstMs)}</span> on the first encrypt in a fresh process (FHE key download; {fmtS(coldStart.secondMs)} after). kerb-mcp now
          pre-warms in the background{mcpColdRow ? `; first MCP spend measured ${fmtS(mcpColdRow.ms)}` : ''}.
        </div>
      )}
    </CardShell>
  );
}

function McpCard() {
  const [open, setOpen] = useState(false);
  return (
    <CardShell id="mcp" span="lg:col-span-5" title="kerb-mcp sandbox" sub="The only thing the LLM can touch.">
      <div className="flex flex-col items-stretch gap-2 text-[13px]">
        <Node title="LLM agent" sub="untrusted" />
        <Wire />
        <div className="rounded-xl border border-white/15 bg-white/[0.05] p-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.08)]">
          <div className="flex items-center justify-between">
            <span className="font-semibold">kerb-mcp</span>
            <span className="font-mono text-[12px] text-dim">{mcpTools.length} tools</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {mcpTools.map((t) => (
              <code key={t} className="rounded-md border border-white/10 bg-black/30 px-2 py-1 font-mono text-[12px] text-plat">
                {t}
              </code>
            ))}
          </div>
          <ul className="mt-3 space-y-1 text-[13px] text-body">
            <li>• holds AGENT_PRIVATE_KEY only, no owner key, no decryptor</li>
            <li>• resource: ≤ 8 KB UTF-8, untrusted, shown as text</li>
            <li>• errors collapse to DEFERRED, no policy numbers</li>
          </ul>
        </div>
        <Wire />
        <Node title="KerbVault" sub="encrypted caps · Passkey admin" />
      </div>
      <button onClick={() => setOpen(!open)} className="mt-5 flex w-full items-center justify-between rounded-lg border border-white/[0.08] px-3 py-2.5 text-[13px] text-body hover:text-fg" aria-expanded={open}>
        Strict input / output schemas <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <pre className="rise mt-2 overflow-x-auto rounded-lg border border-white/[0.06] bg-black/40 p-4 font-mono text-[12px] leading-relaxed text-body">
          {`kerb_spend_b402(url, purposeHash: bytes32,
                maxExpectedPrice: "<uint>")
  → { status: "SETTLED" | "APPROVAL_NEEDED" | "DEFERRED",
      txHash?, reqId?, resource?: string ≤ 8 KB }

kerb_status(compartmentId: bytes32)
  → { active: bool, cooldownSec: int, nextNonce: int }

// kerb_open_escrow: roadmap, not registered`}
        </pre>
      )}
      {mcpSpend?.txHash && (
        <p className="mt-4 text-[13px] text-dim">
          Live stdio spend: <TxLink hash={mcpSpend.txHash} />
        </p>
      )}
    </CardShell>
  );
}
function Node({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
      <span className="font-medium">{title}</span>
      <span className="text-right text-[12px] text-dim">{sub}</span>
    </div>
  );
}
function Wire() {
  return <div className="mx-auto h-4 w-px bg-gradient-to-b from-white/5 via-white/30 to-white/5" aria-hidden />;
}

function ContractsCard() {
  return (
    <CardShell span="lg:col-span-7" title="Deployed on BSC Testnet" sub="Verify every address and transaction yourself.">
      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.07]">
        {contracts.map((c) => (
          <ContractRow key={c.name} name={c.name} address={c.address} />
        ))}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <span className="num mr-1 inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1 text-[13px] font-semibold text-plat">
          <ShieldCheck className="h-3.5 w-3.5" /> {passed}/{checks.length} checks
        </span>
        {['valid spend settles', 'over-limit freezes', 'attacker never paid', 'k2 isolated', 'Passkey unfreeze', 'MCP: 2 tools, no leak'].map((t) => (
          <span key={t} className="rounded-full border border-white/[0.08] px-3 py-1 text-[12.5px] text-body">
            {t}
          </span>
        ))}
      </div>
    </CardShell>
  );
}
function ContractRow({ name, address }: { name: string; address: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="flex items-center gap-3 px-4 py-3.5">
      <span className="min-w-0 flex-1 truncate text-[14px] text-fg">{name}</span>
      <code className="num hidden font-mono text-[12.5px] text-body sm:block">{short(address, 6)}</code>
      <code className="num font-mono text-[12.5px] text-body sm:hidden">{short(address, 4)}</code>
      <button
        aria-label={`Copy ${name} address`}
        className="rounded-md p-1.5 text-dim transition-colors hover:bg-white/5 hover:text-fg"
        onClick={async () => {
          await navigator.clipboard.writeText(address);
          setOk(true);
          setTimeout(() => setOk(false), 1000);
        }}
      >
        {ok ? <Check className="h-4 w-4 text-plat" /> : <Copy className="h-4 w-4" />}
      </button>
      <a href={scanAddr(address)} target="_blank" rel="noreferrer noopener" aria-label={`${name} on BscScan`} className="rounded-md p-1.5 text-dim transition-colors hover:bg-white/5 hover:text-fg">
        <ArrowUpRight className="h-4 w-4" />
      </a>
    </div>
  );
}

// ------------------------------------------------------------------ audit drawers
function Audit() {
  return (
    <section className="space-y-3 pb-24">
      <Drawer title={`Inspect all ${ledger.length} raw Chain ${CHAIN_ID} transactions`}>
        <div className="divide-y divide-white/[0.05]">
          {ledger.map((r) => {
            const pct = maxGas ? (Number(BigInt(r.gasUsed)) / Number(maxGas)) * 100 : 0;
            const tone = r.badges.includes('drained') || r.badges.includes('frozen') ? 'bg-ember' : r.badges.includes('SETTLED') ? 'bg-plat' : r.badges.includes('softPaused') ? 'bg-champ' : 'bg-white/20';
            return (
              <div key={r.txHash} className={`grid gap-2 px-5 py-3.5 md:grid-cols-[72px_minmax(0,1fr)_auto_190px_110px] md:items-center md:gap-4 ${r.moment ? (r.moment === 'unfreeze' ? 'bg-white/[0.025]' : 'bg-ember/[0.04]') : ''}`}>
                <span className={`font-mono text-[12px] uppercase tracking-wider ${r.side === 'before' ? 'text-ember' : 'text-dim'}`}>{r.side}</span>
                <span className="min-w-0 text-[14px] text-fg" title={r.label}>
                  {r.label}
                </span>
                <div className="flex flex-wrap gap-1.5">{r.badges.map((b) => <Pill key={b} b={b} />)}</div>
                <div className="flex items-center gap-3">
                  <div className="h-1.5 flex-1 rounded-full bg-white/[0.05]">
                    <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="num w-[76px] text-right font-mono text-[12.5px] text-body">{fmtGas(BigInt(r.gasUsed))}</span>
                </div>
                <span className="md:text-right">
                  <TxLink hash={r.txHash} />
                </span>
              </div>
            );
          })}
        </div>
      </Drawer>
      <Drawer title={`View all ${checks.length} proof checks`}>
        <ul className="grid gap-x-8 px-5 py-2 sm:grid-cols-2">
          {checks.map((c) => (
            <li key={c.name} className="flex items-start gap-2.5 border-b border-white/[0.05] py-3.5 text-[14px] text-body">
              {c.pass ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-plat" strokeWidth={3} /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-ember" />}
              <span className="min-w-0">
                {c.name}
                {c.txHash && (
                  <>
                    {' '}
                    <TxLink hash={c.txHash} />
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Drawer>
    </section>
  );
}

function Drawer({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="card overflow-hidden rounded-2xl">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left text-[15px] font-medium" aria-expanded={open}>
        {title}
        <ChevronDown className={`h-5 w-5 shrink-0 text-dim transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="rise border-t border-white/[0.06]">{children}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ footer
function Footer() {
  return (
    <footer className="border-t border-white/[0.06]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-8 text-[13px] text-dim">
        <span className="flex items-center gap-2.5 text-body">
          <Emblem size={22} /> Kerb · BSC Testnet · Chain {CHAIN_ID}
        </span>
        <span className="font-mono text-[12px]">data: deployments/bsc-testnet-proof.json</span>
        <span className="ml-auto flex flex-wrap gap-4">
          {contracts.slice(0, 3).map((c) => (
            <a key={c.name} href={scanAddr(c.address)} target="_blank" rel="noreferrer noopener" className="hover:text-fg">
              {c.name} ↗
            </a>
          ))}
        </span>
      </div>
    </footer>
  );
}
