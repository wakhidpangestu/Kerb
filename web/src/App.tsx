import { ArrowRight, ArrowUpRight, Check, Copy, KeyRound, Lock, PauseCircle, Search, ShieldAlert, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';

import { useOwnerApi } from './api.ts';
import {
  adapterRefusal,
  after,
  CHAIN_ID,
  checks,
  coldStart,
  contracts,
  fmtGas,
  fmtS,
  ledger,
  maxGas,
  mcpColdRow,
  mcpSpend,
  mcpTools,
  meta,
  metrics,
  scanAddr,
  scanTx,
  short,
  type Badge,
  type LedgerRow,
} from './data.ts';

const vault = contracts.find((c) => c.name === 'KerbVault')!;
const delta = metrics.frozenGas !== undefined && metrics.settledGas !== undefined ? metrics.frozenGas - metrics.settledGas : undefined;
const deltaPct = delta !== undefined && metrics.settledGas ? (Number(delta) / Number(metrics.settledGas)) * 100 : undefined;
const passed = checks.filter((c) => c.pass).length;
const range = (r?: readonly [number, number]) => (r ? `${(r[0] / 1000).toFixed(1)}–${(r[1] / 1000).toFixed(1)} s` : 'n/a');
const kGas = (g?: bigint) => (g === undefined ? 'n/a' : `~${(Number(g) / 1e6).toFixed(2)}M`);

export default function App() {
  return (
    <div className="min-h-screen bg-ink font-sans text-fg">
      <Nav />
      <Ticker />
      <main>
        <Hero />
        <MetricsStrip />
        <How />
        <Ledger />
        <Technical />
      </main>
      <BottomBar />
    </div>
  );
}

// ------------------------------------------------------------------ nav
function Logo() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
      <path d="M3 3h4v7.2L14.2 3H20l-8 8 8.5 10H15l-8-9.6V21H3z" fill="currentColor" />
    </svg>
  );
}

const TABS = [
  ['Overview', '#overview'],
  ['Before / After', '#ledger'],
  ['MCP Surface', '#mcp'],
  ['Proof Checks', '#checks'],
  ['Docs', '#docs'],
] as const;

function Nav() {
  const api = useOwnerApi();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-6 px-5">
        <a href="#overview" className="flex items-center gap-2 text-acid">
          <Logo />
          <span className="text-[15px] font-semibold tracking-tight text-fg">kerb</span>
        </a>
        <nav className="hidden items-center gap-1 lg:flex">
          {TABS.map(([t, h]) => (
            <a key={h} href={h} className="whitespace-nowrap px-2.5 py-1 text-[13px] text-mute transition-colors hover:text-fg">
              {t}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-2 whitespace-nowrap border border-line px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-mute sm:inline-flex">
            <span className="h-1.5 w-1.5 bg-acid live-dot" />
            BSC Testnet · {CHAIN_ID}
          </span>
          <span
            className="hidden whitespace-nowrap border border-line px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-mute xl:inline-flex"
            title={api.mode === 'live' ? 'Owner API reachable through the dev proxy' : 'Static data from deployments/bsc-testnet-proof.json'}
          >
            {api.mode === 'live' ? 'Owner API · live' : 'Read-only proof'}
          </span>
          <a
            href={scanAddr(vault.address)}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1.5 whitespace-nowrap bg-acid px-3 py-1.5 text-[13px] font-semibold text-ink transition-colors hover:bg-acid-2"
          >
            View on BscScan <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </header>
  );
}

// ------------------------------------------------------------------ ticker
function Ticker() {
  const items: [string, string, 'acid' | 'signal' | 'mute'][] = [
    ['SETTLED', metrics.settledGas !== undefined ? `${fmtGas(metrics.settledGas)} gas` : 'n/a', 'acid'],
    ['FROZEN', metrics.frozenGas !== undefined ? `${fmtGas(metrics.frozenGas)} gas (Δ ${delta !== undefined ? fmtGas(delta) : '?'})` : 'n/a', 'signal'],
    ['WARM E2E', range(metrics.e2e), 'acid'],
    ['MCP', `${mcpTools.length} LIVE TOOLS`, 'acid'],
    ['CHECKS', `${passed}/${checks.length} PASS`, 'acid'],
    ['HCU', 'NOT REPORTED', 'mute'],
    ['CONFIRM', range(metrics.confirm), 'mute'],
    ['COLD START', coldStart ? fmtS(coldStart.firstMs) : 'n/a', 'mute'],
  ];
  const strip = (aria: boolean) => (
    <div className="flex shrink-0 items-center" aria-hidden={!aria}>
      {items.map(([k, v, tone]) => (
        <span key={k} className="flex items-center gap-2 border-r border-line px-5 font-mono text-[11px] uppercase tracking-wider">
          <span className={tone === 'acid' ? 'text-acid' : tone === 'signal' ? 'text-signal' : 'text-dim'}>{k}</span>
          <span className="num text-fg/85">{v}</span>
        </span>
      ))}
    </div>
  );
  return (
    <div className="overflow-hidden border-b border-line bg-ink-2 py-2">
      <div className="ticker flex w-max">
        {strip(true)}
        {strip(false)}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ hero
function Hero() {
  return (
    <section id="overview" className="relative overflow-hidden border-b border-line">
      <div className="hero-glow pointer-events-none absolute inset-0" />
      <div className="hero-grid pointer-events-none absolute inset-0" />
      <div className="relative mx-auto grid max-w-[1280px] gap-12 px-5 py-16 md:py-24 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
        <div>
          <p className="mb-5 font-mono text-[11px] uppercase tracking-[0.2em] text-acid">// spending firewall for ai agents</p>
          <h1 className="max-w-[14ch] text-[44px] font-semibold leading-[0.95] tracking-[-0.035em] sm:text-[64px] lg:text-[76px]">
            Spend in private. <span className="text-mute">Block in real time.</span>
          </h1>
          <p className="mt-6 max-w-[52ch] text-[17px] leading-relaxed text-mute">
            The agent's limits live on-chain as FHE ciphertexts. The agent never sees them, a prompt injection cannot raise them, and only the owner's Passkey can change them.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#ledger" className="group inline-flex items-center gap-2 bg-acid px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-acid-2">
              Explore live proof <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </a>
            <a href="#how" className="inline-flex items-center gap-2 border border-line-2 px-5 py-3 text-sm font-medium text-fg transition-colors hover:border-mute">
              How Kerb works
            </a>
          </div>
          <div className="mt-10 flex flex-wrap gap-x-5 gap-y-2">
            {contracts.slice(0, 3).map((c) => (
              <AddrBadge key={c.name} name={c.name} address={c.address} />
            ))}
          </div>
        </div>
        <Diagram />
      </div>
    </section>
  );
}

function AddrBadge({ name, address }: { name: string; address: string }) {
  const [ok, setOk] = useState(false);
  return (
    <span className="inline-flex items-center gap-2 font-mono text-[11px]">
      <span className="text-dim">{name}</span>
      <a href={scanAddr(address)} target="_blank" rel="noreferrer noopener" className="num text-fg/80 underline decoration-line-2 underline-offset-4 hover:text-acid hover:decoration-acid">
        {short(address, 4)}
      </a>
      <button
        aria-label={`Copy ${name} address`}
        className="text-dim hover:text-fg"
        onClick={async () => {
          await navigator.clipboard.writeText(address);
          setOk(true);
          setTimeout(() => setOk(false), 1000);
        }}
      >
        {ok ? <Check className="h-3 w-3 text-acid" /> : <Copy className="h-3 w-3" />}
      </button>
    </span>
  );
}

function Diagram() {
  const node = (x: number, y: number, w: number, title: string, sub: string, accent = false) => (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height="58" fill="#080B09" stroke={accent ? '#9EF01A' : '#243128'} strokeWidth="1" />
      <text x="14" y="25" fill="#F2F5F3" fontFamily="Space Grotesk Variable" fontSize="15" fontWeight="600">
        {title}
      </text>
      <text x="14" y="44" fill="#7C8B82" fontFamily="JetBrains Mono Variable" fontSize="10.5">
        {sub}
      </text>
    </g>
  );
  return (
    <figure className="relative mx-auto w-full max-w-[480px]" aria-label="Agent to kerb-mcp to KerbVault to cUSDCMock">
      <svg viewBox="0 0 440 400" className="w-full">
        <path className="flow" d="M110 78 V112" stroke="#7C8B82" strokeWidth="1" fill="none" />
        <path className="flow" d="M110 170 V204" stroke="#7C8B82" strokeWidth="1" fill="none" />
        <path className="flow" d="M110 290 V324" stroke="#9EF01A" strokeWidth="1" fill="none" />
        <path d="M240 247 H222" stroke="#7C8B82" strokeWidth="1" strokeDasharray="2 3" fill="none" />
        {node(20, 20, 180, 'AI agent', 'untrusted LLM · tools')}
        {node(20, 112, 180, 'kerb-mcp', 'AGENT_PRIVATE_KEY only')}
        <g transform="translate(20 204)">
          <rect width="200" height="86" fill="#0C110E" stroke="#9EF01A" strokeWidth="1" />
          <text x="14" y="26" fill="#F2F5F3" fontFamily="Space Grotesk Variable" fontSize="16" fontWeight="600">
            KerbVault
          </text>
          <text x="14" y="46" fill="#9EF01A" fontFamily="JetBrains Mono Variable" fontSize="10.5">
            FHE: L_tx · L_day · spent
          </text>
          <text x="14" y="64" fill="#7C8B82" fontFamily="JetBrains Mono Variable" fontSize="10.5">
            frozen · softPaused (ebool)
          </text>
        </g>
        {node(20, 324, 180, 'cUSDCMock', 'ERC-7984 confidential')}
        <g transform="translate(240 214)">
          <rect width="180" height="66" fill="#080B09" stroke="#243128" strokeWidth="1" />
          <text x="14" y="26" fill="#F2F5F3" fontFamily="Space Grotesk Variable" fontSize="14" fontWeight="600">
            Owner Passkey
          </text>
          <text x="14" y="46" fill="#7C8B82" fontFamily="JetBrains Mono Variable" fontSize="10.5">
            RIP-7212 · 0x100
          </text>
        </g>
        <text x="244" y="207" fill="#4D5A52" fontFamily="JetBrains Mono Variable" fontSize="9">
          admin · unfreeze / configure
        </text>
        <g fontFamily="JetBrains Mono Variable" fontSize="9.5" fill="#4D5A52">
          <text x="120" y="99">spend(url, maxPrice)</text>
          <text x="120" y="191">encrypted amount</text>
          <text x="120" y="311" fill="#9EF01A">
            select(ok, amt, 0)
          </text>
        </g>
        <g transform="translate(240 112)">
          <text fill="#FF4D4F" fontFamily="JetBrains Mono Variable" fontSize="10">
            × injected limit
          </text>
          <text y="16" fill="#4D5A52" fontFamily="JetBrains Mono Variable" fontSize="9.5">
            agent can't read or raise caps
          </text>
        </g>
      </svg>
    </figure>
  );
}

// ------------------------------------------------------------------ metrics strip
function MetricsStrip() {
  const cells: [string, string, string][] = [
    ['Gas / spend', kGas(metrics.spendGas), `mean of settled spend()`],
    ['Symmetry Δ', delta !== undefined ? `~${(Number(delta) / 1000).toFixed(1)}k` : 'n/a', deltaPct !== undefined ? `${deltaPct.toFixed(2)}% · frozen vs settled` : ''],
    ['Warm E2E', range(metrics.e2e), `confirm ${range(metrics.confirm)}`],
    ['Cold start', coldStart ? fmtS(coldStart.firstMs) : 'n/a', coldStart ? `first encrypt · ${fmtS(coldStart.secondMs)} after` : ''],
    ['HCU', 'Not reported', `${metrics.fheLogsPerSpend ?? '?'} FHE ops/spend (op count)`],
  ];
  return (
    <section className="border-b border-line bg-ink-2">
      <div className="mx-auto grid max-w-[1280px] grid-cols-2 md:grid-cols-5">
        {cells.map(([k, v, s], i) => (
          <div key={k} className={`border-line px-5 py-6 ${i > 0 ? 'md:border-l' : ''} ${i % 2 === 1 ? 'border-l md:border-l' : ''} ${i >= 2 ? 'border-t md:border-t-0' : ''} ${i === cells.length - 1 ? 'col-span-2 md:col-span-1' : ''}`}>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-dim">{k}</div>
            <div className={`num mt-2 text-[26px] font-semibold tracking-tight ${k === 'HCU' ? 'text-mute' : 'text-fg'}`}>{v}</div>
            <div className="num mt-1 font-mono text-[11px] text-mute">{s}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ how + docs
function How() {
  const steps: [string, string, string][] = [
    ['01', 'Encrypted limits', 'Per-tx cap, daily budget and spent counter are euint64 handles in KerbVault. The agent address holds no ACL on any of them.'],
    ['02', 'Fail closed', 'Over the cap or to an unlisted vendor: nothing moves, the session freezes without a revert, and the agent only learns APPROVAL_NEEDED.'],
    ['03', 'Passkey-only admin', 'Configure, vendor list and unfreeze need a WebAuthn assertion verified on-chain through the RIP-7212 precompile.'],
    ['04', 'Zero-leak MCP', 'Two tools, strict schemas. No caps, flags, salts or errors reach the LLM. kerb-mcp loads the agent key only.'],
  ];
  const docs: [string, string][] = [
    ['README.md', 'addresses, tx links, numbers'],
    ['docs/TESTNET_BENCHMARKS.md', 'every tx, gas, latency'],
    ['docs/PHASE3_CHECKPOINT.md', 'live-run checkpoint'],
    ['docs/AUDIT_SELF_REVIEW.md', 'guards and honest limits'],
    ['docs/FRONTEND_HANDOFF.md', 'data schema for this UI'],
    ['packages/mcp/README.md', 'kerb-mcp setup'],
  ];
  return (
    <section id="how" className="border-b border-line">
      <div className="mx-auto max-w-[1280px] px-5 py-14">
        <SectionHead kicker="how it works" title="The agent pays. The vault decides." />
        <div className="mt-8 grid border-l border-t border-line sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(([n, t, d]) => (
            <div key={n} className="border-b border-r border-line p-5">
              <div className="font-mono text-[11px] text-acid">{n}</div>
              <div className="mt-3 text-[16px] font-semibold tracking-tight">{t}</div>
              <p className="mt-2 text-[13.5px] leading-relaxed text-mute">{d}</p>
            </div>
          ))}
        </div>
        <div id="docs" className="mt-10 grid gap-x-8 gap-y-2 font-mono text-[12px] sm:grid-cols-2 lg:grid-cols-3">
          {docs.map(([p, d]) => (
            <div key={p} className="flex items-baseline gap-3 border-b border-line py-2">
              <span className="text-fg/90">{p}</span>
              <span className="truncate text-dim">{d}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function SectionHead({ kicker, title, right }: { kicker: string; title: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-dim">// {kicker}</p>
        <h2 className="mt-2 text-[28px] font-semibold tracking-[-0.02em] sm:text-[34px]">{title}</h2>
      </div>
      {right}
    </div>
  );
}

// ------------------------------------------------------------------ ledger
type Filter = 'all' | 'before' | 'after' | 'security';
const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['before', 'Before (drained)'],
  ['after', 'After (Kerb)'],
  ['security', 'Security events'],
];

function Ledger() {
  const [f, setF] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return ledger.filter(
      (r) =>
        (f === 'all' || (f === 'security' ? r.security : r.side === f)) &&
        (!s || r.label.toLowerCase().includes(s) || r.txHash.toLowerCase().includes(s) || r.badges.some((b) => b.toLowerCase().includes(s))),
    );
  }, [f, q]);
  const showRefusal = adapterRefusal?.pass && (f === 'all' || f === 'after' || f === 'security') && (!q || 'attacker vendor refused'.includes(q.toLowerCase()));

  return (
    <section id="ledger" className="border-b border-line">
      <div className="mx-auto max-w-[1280px] px-5 py-14">
        <SectionHead
          kicker="execution console · chain 97"
          title="Same agent. Same injection. Different outcome."
          right={
            <p className="max-w-[40ch] text-[13px] leading-relaxed text-mute">
              Every row is a real transaction from the proof run ({new Date(meta.startedAt).toISOString().slice(0, 10)}). Click a hash to verify it on BscScan.
            </p>
          }
        />

        <div className="mt-8 flex flex-wrap items-center gap-3 border border-line bg-ink-2 p-2">
          <div className="flex flex-wrap">
            {FILTERS.map(([k, label]) => (
              <button
                key={k}
                onClick={() => setF(k)}
                className={`px-3 py-1.5 font-mono text-[11.5px] uppercase tracking-wider transition-colors ${f === k ? 'bg-fg text-ink' : 'text-mute hover:text-fg'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="ml-auto flex min-w-[220px] flex-1 items-center gap-2 border border-line bg-ink px-2.5 py-1.5 sm:max-w-[320px]">
            <Search className="h-3.5 w-3.5 text-dim" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="filter step, status or hash"
              className="w-full bg-transparent font-mono text-[12px] text-fg placeholder:text-dim focus:outline-none"
            />
            {q && (
              <button aria-label="Clear filter" onClick={() => setQ('')} className="text-dim hover:text-fg">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
        </div>

        <div className="mt-px border-x border-b border-line">
          <div className="hidden grid-cols-[36px_64px_minmax(0,1fr)_150px_56px_170px_72px_112px] xl:grid-cols-[44px_88px_minmax(0,1fr)_170px_72px_210px_86px_120px] gap-x-3 border-b border-line bg-ink-2 px-3 py-2 font-mono text-[10px] uppercase tracking-[0.14em] text-dim lg:grid">
            <span>#</span>
            <span>Phase</span>
            <span>Step</span>
            <span>Status</span>
            <span className="text-right">USDC</span>
            <span className="pl-4">Gas used</span>
            <span className="text-right">Latency</span>
            <span className="text-right">Tx</span>
          </div>
          {rows.map((r, i) => (
            <LedgerLine key={r.txHash} r={r} n={i + 1} />
          ))}
          {showRefusal && (
            <div className="grid grid-cols-[1fr_auto] items-center gap-3 border-l-2 border-l-transparent px-3 py-3 lg:grid-cols-[36px_64px_minmax(0,1fr)_150px_56px_170px_72px_112px] xl:grid-cols-[44px_88px_minmax(0,1fr)_170px_72px_210px_86px_120px]">
              <span className="hidden font-mono text-[11px] text-dim lg:block">—</span>
              <span className="hidden font-mono text-[10.5px] uppercase tracking-wider text-acid lg:block">after</span>
              <span className="text-[13.5px]">Attacker as vendor, via adapter</span>
              <span>
                <Pill b="DEFERRED" text="refused · no tx" />
              </span>
              <span className="hidden lg:block" />
              <span className="hidden pl-4 font-mono text-[11px] text-dim lg:block">0 gas · never sent</span>
            </div>
          )}
          {rows.length === 0 && !showRefusal && <div className="px-3 py-8 text-center font-mono text-[12px] text-dim">no rows match</div>}
        </div>
        <WarmupNote />
      </div>
    </section>
  );
}

function LedgerLine({ r, n }: { r: LedgerRow; n: number }) {
  const gas = BigInt(r.gasUsed);
  const pct = maxGas ? (Number(gas) / Number(maxGas)) * 100 : 0;
  const accent =
    r.moment === 'drain' ? 'border-l-signal bg-signal/[0.05]' : r.moment === 'freeze' ? 'border-l-signal bg-signal/[0.035]' : r.moment === 'unfreeze' ? 'border-l-acid bg-acid/[0.04]' : 'border-l-transparent';
  const barColor = r.badges.includes('drained') || r.badges.includes('frozen') ? 'bg-signal' : r.badges.includes('SETTLED') ? 'bg-acid' : r.badges.includes('softPaused') ? 'bg-amber' : 'bg-line-2';
  const latency = r.e2e !== undefined ? `${fmtS(r.e2e)}` : r.sendToReceiptMs > 0 ? fmtS(r.sendToReceiptMs) : '—';
  return (
    <div className={`border-b border-l-2 border-b-line last:border-b-0 ${accent}`}>
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-3 py-3 lg:grid-cols-[36px_64px_minmax(0,1fr)_150px_56px_170px_72px_112px] xl:grid-cols-[44px_88px_minmax(0,1fr)_170px_72px_210px_86px_120px]">
        <span className="num hidden font-mono text-[11px] text-dim lg:block">{String(n).padStart(2, '0')}</span>
        <span className={`hidden font-mono text-[10.5px] uppercase tracking-wider lg:block ${r.side === 'before' ? 'text-signal' : 'text-acid'}`}>{r.side}</span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`font-mono text-[10px] uppercase tracking-wider lg:hidden ${r.side === 'before' ? 'text-signal' : 'text-acid'}`}>{r.side}</span>
            <span className="truncate text-[13.5px] text-fg" title={r.label}>{r.label}</span>
          </div>
          {r.note && <p className="mt-0.5 truncate text-[12px] text-mute" title={r.note}>{r.note}</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-1 lg:justify-start">
          {r.badges.map((b) => (
            <Pill key={b} b={b} />
          ))}
        </div>
        <span className={`num hidden text-right font-mono text-[12.5px] lg:block ${r.moment === 'drain' ? 'font-semibold text-signal' : 'text-fg/80'}`}>{r.amount ?? '—'}</span>
        <div className="col-span-2 flex items-center gap-3 lg:col-span-1 lg:pl-4">
          <div className="h-[3px] flex-1 bg-line">
            <div className={`h-full ${barColor}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="num w-[78px] text-right font-mono text-[12px] text-fg/85">{fmtGas(gas)}</span>
        </div>
        <span className="num hidden text-right font-mono text-[12px] text-mute lg:block" title={r.e2e !== undefined ? 'adapter end to end (tx + merchant decrypt-verify)' : 'send → receipt'}>
          {latency}
        </span>
        <div className="col-span-2 flex items-center justify-between gap-2 lg:col-span-1 lg:justify-end">
          <span className="num font-mono text-[11px] text-dim lg:hidden">
            {r.amount ? `${r.amount} USDC · ` : ''}
            {latency}
          </span>
          <a href={r.bscscan || scanTx(r.txHash)} target="_blank" rel="noreferrer noopener" className="num inline-flex items-center gap-1 font-mono text-[12px] text-fg/80 hover:text-acid">
            {short(r.txHash)} <ArrowUpRight className="h-3 w-3" />
          </a>
        </div>
      </div>
      {r.moment === 'freeze' && delta !== undefined && metrics.settledGas !== undefined && <DeltaCallout />}
      {r.moment === 'unfreeze' && (
        <p className="px-3 pb-3 font-mono text-[11px] text-acid lg:pl-[124px] xl:pl-[146px]">↳ WebAuthn assertion verified on-chain via RIP-7212 (0x100). k1 resumes SETTLED on the next spend.</p>
      )}
      {r.moment === 'drain' && <p className="px-3 pb-3 font-mono text-[11px] text-signal lg:pl-[124px] xl:pl-[146px]">↳ funds left the wallet. The limit lived in agent RAM, so the injection rewrote it.</p>}
    </div>
  );
}

function DeltaCallout() {
  const s = Number(metrics.settledGas!);
  const fz = Number(metrics.frozenGas!);
  const lo = s * 0.995;
  const w = (x: number) => `${((x - lo) / (fz - lo)) * 100}%`;
  return (
    <div className="grid gap-2 px-3 pb-3 font-mono text-[11px] lg:grid-cols-[1fr_320px] lg:pl-[124px] xl:pl-[146px]">
      <p className="text-signal">↳ refused and frozen in one tx, without a revert. Gas is almost identical to a settled spend, so observers can barely tell the outcomes apart.</p>
      <div className="space-y-1.5">
        <div className="flex items-center gap-2">
          <span className="w-14 text-dim">settled</span>
          <div className="h-[3px] flex-1 bg-line">
            <div className="h-full bg-acid" style={{ width: w(s) }} />
          </div>
          <span className="num w-[72px] text-right text-fg/80">{fmtGas(metrics.settledGas!)}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-14 text-dim">frozen</span>
          <div className="h-[3px] flex-1 bg-line">
            <div className="h-full bg-signal" style={{ width: '100%' }} />
          </div>
          <span className="num w-[72px] text-right text-fg/80">{fmtGas(metrics.frozenGas!)}</span>
        </div>
        <div className="num text-right text-dim">
          Δ {fmtGas(delta!)} gas · {deltaPct!.toFixed(2)}% (axis zoomed from {fmtGas(BigInt(Math.round(lo)))})
        </div>
      </div>
    </div>
  );
}

function WarmupNote() {
  if (!coldStart) return null;
  return (
    <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 border border-line px-4 py-3 font-mono text-[11.5px]">
      <span className="uppercase tracking-wider text-amber">warm-up</span>
      <span className="text-mute">
        First FHE encrypt in a fresh process downloads the network key material: <span className="num text-fg">{fmtS(coldStart.firstMs)}</span> cold,{' '}
        <span className="num text-fg">{fmtS(coldStart.secondMs)}</span> after.
        {mcpColdRow ? (
          <>
            {' '}
            First kerb-mcp spend in a fresh process: <span className="num text-fg">{fmtS(mcpColdRow.ms)}</span>.
          </>
        ) : null}{' '}
        kerb-mcp now pre-warms in the background (encrypt only, no tx).
      </span>
    </div>
  );
}

const PILL: Record<Badge, { cls: string; icon?: ReactNode; text: string }> = {
  SETTLED: { cls: 'border-acid/50 text-acid', text: 'SETTLED' },
  APPROVAL_NEEDED: { cls: 'border-line-2 text-fg/85', icon: <KeyRound className="h-3 w-3" />, text: 'APPROVAL_NEEDED' },
  DEFERRED: { cls: 'border-line-2 text-mute', text: 'DEFERRED' },
  frozen: { cls: 'border-signal/60 bg-signal/10 text-signal', icon: <Lock className="h-3 w-3" />, text: 'FROZEN' },
  softPaused: { cls: 'border-amber/50 text-amber', icon: <PauseCircle className="h-3 w-3" />, text: 'SOFT PAUSE' },
  success: { cls: 'border-line text-dim', text: 'setup' },
  drained: { cls: 'border-signal bg-signal text-ink', icon: <ShieldAlert className="h-3 w-3" />, text: 'DRAINED' },
  reverted: { cls: 'border-signal/60 text-signal', text: 'REVERTED' },
};

function Pill({ b, text }: { b: Badge; text?: string }) {
  const s = PILL[b];
  return (
    <span className={`inline-flex items-center gap-1 rounded-sm border px-1.5 py-[3px] font-mono text-[10px] font-medium uppercase leading-none tracking-wider ${s.cls}`}>
      {s.icon}
      {text ?? s.text}
    </span>
  );
}

// ------------------------------------------------------------------ technical
function Technical() {
  return (
    <section className="mx-auto grid max-w-[1280px] gap-px border-x border-line bg-line lg:grid-cols-2">
      <div id="mcp" className="bg-ink px-5 py-12">
        <SectionHead kicker="mcp surface" title={`kerb-mcp · ${mcpTools.length} live tools`} />
        <div className="mt-6 border border-line bg-ink-2 font-mono text-[12px] leading-[1.7]">
          <div className="flex items-center justify-between border-b border-line px-4 py-2 text-[10.5px] uppercase tracking-wider text-dim">
            <span>stdio · strict zod schemas</span>
            {mcpSpend?.txHash && (
              <a href={scanTx(mcpSpend.txHash)} target="_blank" rel="noreferrer noopener" className="num text-acid hover:underline">
                live spend {short(mcpSpend.txHash)} ↗
              </a>
            )}
          </div>
          <pre className="overflow-x-auto px-4 py-4 text-fg/85">
            <span className="text-acid">kerb_spend_b402</span>
            {'(\n'}
            {'  url: '}<span className="text-mute">"http(s)://…"</span>{',\n'}
            {'  purposeHash: '}<span className="text-mute">bytes32</span>{',\n'}
            {'  maxExpectedPrice: '}<span className="text-mute">"&lt;uint base units&gt;"</span>
            {'\n) → {\n  status: '}<span className="text-mute">"SETTLED" | "APPROVAL_NEEDED" | "DEFERRED"</span>
            {',\n  txHash?, reqId?,\n  resource?: '}<span className="text-amber">string ≤ 8 KB UTF-8 · UNTRUSTED</span>
            {'\n}\n\n'}
            <span className="text-acid">kerb_status</span>
            {'(compartmentId: '}<span className="text-mute">bytes32</span>
            {')\n  → { active: bool, cooldownSec: int, nextNonce: int }\n\n'}
            <span className="text-dim">{'// kerb_open_escrow: roadmap, not registered'}</span>
          </pre>
          <div className="grid border-t border-line text-[11.5px] sm:grid-cols-2">
            <div className="border-line p-4 sm:border-r">
              <div className="text-[10.5px] uppercase tracking-wider text-dim">key isolation</div>
              <p className="mt-1 text-mute">
                reads <span className="text-fg">AGENT_PRIVATE_KEY</span> only. owner / deployer / merchant keys stripped from env. no decryptor, no ACL.
              </p>
            </div>
            <div className="border-t border-line p-4 sm:border-t-0">
              <div className="text-[10.5px] uppercase tracking-wider text-dim">zero leak</div>
              <p className="mt-1 text-mute">errors collapse to DEFERRED. no caps, budgets, flags, salts or vendor list in any output.</p>
            </div>
          </div>
        </div>
      </div>
      <div id="checks" className="bg-ink px-5 py-12">
        <SectionHead
          kicker="proof checks"
          title="Verified on Chain 97"
          right={
            <span className={`num font-mono text-[13px] ${passed === checks.length ? 'text-acid' : 'text-signal'}`}>
              {passed}/{checks.length} pass
            </span>
          }
        />
        <ul className="mt-6 grid border-t border-line sm:grid-cols-2">
          {checks.map((c, i) => (
            <li key={c.name} className={`flex items-start gap-2.5 border-b border-line py-2.5 text-[12.5px] leading-snug sm:pr-4 ${i % 2 === 1 ? 'sm:border-l sm:pl-4' : ''}`}>
              {c.pass ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-acid" strokeWidth={3} /> : <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal" strokeWidth={3} />}
              <span className="text-fg/85">
                {c.name}
                {c.txHash && (
                  <a href={scanTx(c.txHash)} target="_blank" rel="noreferrer noopener" className="num ml-1.5 font-mono text-[11px] text-mute hover:text-acid">
                    {short(c.txHash)}
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ bottom
function BottomBar() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-2 px-5 py-5 font-mono text-[11px] text-dim">
        <span className="flex items-center gap-2 text-mute">
          <span className="h-1.5 w-1.5 bg-acid" /> BSC Testnet · Chain {CHAIN_ID}
        </span>
        <span>data: deployments/bsc-testnet-proof.json · {after.length + ledger.filter((r) => r.side === 'before').length} txs</span>
        <span className="ml-auto flex flex-wrap gap-4">
          {contracts.map((c) => (
            <a key={c.name} href={scanAddr(c.address)} target="_blank" rel="noreferrer noopener" className="hover:text-acid">
              {c.name} ↗
            </a>
          ))}
        </span>
      </div>
    </footer>
  );
}
