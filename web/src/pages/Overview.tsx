import { ArrowRight, BookOpen, Bot, FlaskConical, Lock, ShieldCheck, Wrench } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { NODE_REQ, live, quickstart, roadmap } from '../content.ts';
import { CHAIN_ID, checks, coldStart, contracts, findAfter, fmtGas, fmtS, metrics, mockSpreadGas } from '../data.ts';
import { AddrLink, Badge, CodeBlock, SectionHead, Tabs, TxLink, href } from '../ui.tsx';

const delta =
  metrics.frozenGas !== undefined && metrics.settledGas !== undefined
    ? metrics.frozenGas - metrics.settledGas
    : undefined;
const deltaPct =
  delta !== undefined && metrics.settledGas ? (Number(delta) / Number(metrics.settledGas)) * 100 : undefined;
const range = (r?: readonly [number, number]) => (r ? `${fmtS(r[0])} – ${fmtS(r[1])}` : 'n/a');
const passed = checks.filter((c) => c.pass).length;
const gateFalse = findAfter(/raw drain/);
const settledRow = findAfter(/^k1 valid spend/);
const frozenRow = findAfter(/^k1 injected over-limit/);

export default function Overview() {
  return (
    <div className="space-y-20">
      <Hero />
      <Architecture />
      <Metrics />
      <LiveVsRoadmap />
    </div>
  );
}

function Hero() {
  const [tab, setTab] = useState<'install' | 'tests' | 'run'>('install');
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] items-start gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <div className="pt-2">
        <div className="mb-5 flex flex-wrap gap-2">
          <Badge tone="live">Live on chain {CHAIN_ID}</Badge>
          <Badge tone="neutral">Zama FHE</Badge>
          <Badge tone="neutral">BscScan verified</Badge>
        </div>
        <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-ink sm:text-5xl">
          Spending limits your AI agent <span className="chrome">can't read or rewrite.</span>
        </h1>
        <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-body">
          Kerb sits between an AI agent and its money. The agent pays through an MCP tool with a key that can only call{' '}
          <code className="font-mono text-[15px]">spend</code>. The caps live on BSC Testnet as Zama FHE ciphertexts,
          and only the owner's Passkey can change them. A prompt injection can ask for more. It can't get more.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <a
            href={href('docs')}
            className="btn-ink inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold"
          >
            <BookOpen size={16} aria-hidden /> Open Docs
          </a>
          <a
            href={href('playground')}
            className="btn-glass inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-ink"
          >
            <FlaskConical size={16} aria-hidden /> Try Playground
          </a>
        </div>
        <p className="mt-6 text-sm text-dim">
          {passed}/{checks.length} checks passed in the chain {CHAIN_ID} proof run.{' '}
          <a href={href('proofs')} className="font-medium text-steel underline-offset-2 hover:underline">
            See every transaction
          </a>
          .
        </p>
      </div>

      <div className="glass rounded-2xl p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">Quickstart</h2>
          <Tabs
            label="Quickstart"
            value={tab}
            onChange={setTab}
            items={[
              { key: 'install', label: 'Install' },
              { key: 'tests', label: 'Tests' },
              { key: 'run', label: 'MCP / API' },
            ]}
          />
        </div>
        <CodeBlock code={quickstart[tab]} title={tab === 'run' ? 'run' : tab} />
        <p className="mt-4 text-sm leading-relaxed text-dim">
          npm, Node <span className="font-mono text-[13px]">{NODE_REQ}</span>. Tests run on a local cleartext FHEVM mock
          and need no keys or network.{' '}
          <a href={href('docs', 'quickstart')} className="font-medium text-steel underline-offset-2 hover:underline">
            Full setup
          </a>
        </p>
      </div>
    </section>
  );
}

function Architecture() {
  return (
    <section>
      <SectionHead
        eyebrow="Architecture"
        title="Three layers, one way through"
        sub="Every payment goes agent → kerb-mcp → adapter guards → KerbVault. Nothing on the agent side can raise a cap."
      />
      <div className="grid gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1.2fr] lg:items-stretch">
        <Layer icon={<Bot size={18} />} title="AI agent" tag="Untrusted">
          Any MCP client (Claude Code, Claude Desktop). Calls <Mono>kerb_spend_b402</Mono> with a URL and a max price.
          Never sees caps, salts or the owner key.
        </Layer>
        <Arrow />
        <Layer icon={<Wrench size={18} />} title="kerb-mcp + adapter" tag="Agent host">
          Zod-strict tool I/O, URL guard, <Mono>price guard</Mono>, vendor book with salts, one payment attempt per
          call. Fails closed to <Mono>APPROVAL_NEEDED</Mono> or <Mono>DEFERRED</Mono>.
        </Layer>
        <Arrow />
        <Layer icon={<Lock size={18} />} title="On chain 97" tag="Enforced">
          <Mono>KerbVault</Mono> compares the encrypted amount with <Mono>euint64</Mono> caps and latches{' '}
          <Mono>ebool</Mono> flags. <Mono>SaltedVendorGate</Mono> checks the recipient.{' '}
          <Mono>RIP7212PasskeyVerifier</Mono> guards every admin call.
        </Layer>
      </div>
    </section>
  );
}

function Layer({ icon, title, tag, children }: { icon: ReactNode; title: string; tag: string; children: ReactNode }) {
  return (
    <div className="glass flex flex-col rounded-2xl p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-semibold text-ink">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-ink text-white" aria-hidden>
            {icon}
          </span>
          {title}
        </span>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-dim">{tag}</span>
      </div>
      <p className="text-[14px] leading-relaxed text-body">{children}</p>
    </div>
  );
}

const Arrow = () => (
  <div className="flex items-center justify-center text-dim" aria-hidden>
    <ArrowRight size={20} className="rotate-90 lg:rotate-0" />
  </div>
);
const Mono = ({ children }: { children: ReactNode }) => (
  <code className="font-mono text-[12.5px] text-ink">{children}</code>
);

function Metrics() {
  return (
    <section>
      <SectionHead
        eyebrow="Measured on chain 97"
        title="Numbers from the proof run"
        sub="Read from deployments/bsc-testnet-proof.json and docs/TESTNET_BENCHMARKS.md at build time. Latency is wall clock on the machine that ran the script, over public RPC and the Zama relayer."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Gas gap, settled vs blocked"
          value={delta !== undefined ? `${fmtGas(delta)} gas` : 'n/a'}
          sub={deltaPct !== undefined ? `${deltaPct.toFixed(2)}% of a settled spend` : undefined}
          how={
            <>
              {settledRow && (
                <TxLink hash={settledRow.txHash} label={`settled ${fmtGas(BigInt(settledRow.gasUsed))}`} />
              )}{' '}
              {frozenRow && (
                <TxLink hash={frozenRow.txHash} label={`over-limit ${fmtGas(BigInt(frozenRow.gasUsed))}`} />
              )}
            </>
          }
        />
        <Metric
          label="Warm end-to-end spend"
          value={range(metrics.e2e)}
          sub="adapter call → merchant settled"
          how={<>{metrics.spendCount} spends in the run</>}
        />
        <Metric
          label="Send → receipt"
          value={range(metrics.confirm)}
          sub="per transaction"
          how="all before/after txs"
        />
        <Metric
          label="Cold start, first FHE encrypt"
          value={coldStart ? fmtS(coldStart.firstMs) : 'n/a'}
          sub={coldStart ? `second encrypt ${fmtS(coldStart.secondMs)}` : undefined}
          how="key download; kerb-mcp warms it in the background"
        />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Note title="Why the gas gap matters">
          An over-limit spend runs the same FHE path and moves an encrypted 0, so its gas is within{' '}
          {deltaPct?.toFixed(2)}% of a settled one: an observer can't tell a blocked payment from a paid one by gas.{' '}
          {mockSpreadGas !== undefined && (
            <>
              The local cleartext mock shows {fmtGas(mockSpreadGas)} gas instead, because it stores plaintexts; don't
              quote it as chain gas.{' '}
            </>
          )}
          {gateFalse && (
            <>
              A failed vendor gate exits early at {fmtGas(BigInt(gateFalse.gasUsed))} gas, which is visible by design.
            </>
          )}
        </Note>
        <Note title="Not measured">
          HCU per transaction: neither <Mono>@zama-fhe/sdk</Mono> nor the relayer reports it. The run counts{' '}
          {metrics.fheLogsPerSpend} FHE executor logs per spend as an op count, not HCU.
        </Note>
      </div>
    </section>
  );
}

function Metric({ label, value, sub, how }: { label: string; value: string; sub?: string; how?: ReactNode }) {
  return (
    <div className="glass flex flex-col rounded-2xl p-5">
      <p className="text-[13px] font-medium text-dim">{label}</p>
      <p className="num mt-2 text-2xl font-semibold tracking-tight text-ink">{value}</p>
      {sub && <p className="mt-1 text-sm text-body">{sub}</p>}
      {how && <p className="mt-auto pt-3 text-xs leading-relaxed text-dim">{how}</p>}
    </div>
  );
}

function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border hairline bg-white/40 p-5">
      <p className="mb-1.5 text-sm font-semibold text-ink">{title}</p>
      <p className="text-[14px] leading-relaxed text-body">{children}</p>
    </div>
  );
}

function LiveVsRoadmap() {
  const core = contracts.slice(0, 3);
  return (
    <section>
      <SectionHead
        eyebrow="Status"
        title="Live vs. roadmap"
        sub="Live means deployed and verified on chain 97, or running code in this repo. Roadmap means no code yet."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="glass rounded-2xl p-5">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck size={18} className="text-steel" aria-hidden />
            <h3 className="font-semibold text-ink">Live</h3>
          </div>
          <ul className="divide-y divide-black/[0.06]">
            {live.map((l) => {
              const c = core.find((x) => x.name === l.item);
              return (
                <li key={l.item} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                  <span>
                    <span className="font-medium text-ink">{l.item}</span>
                    <span className="block text-sm text-body">{l.note}</span>
                  </span>
                  {c ? <AddrLink address={c.address} /> : <Badge tone="live">In repo</Badge>}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="rounded-2xl border border-dashed border-black/20 bg-white/25 p-5">
          <div className="mb-3 flex items-center gap-2">
            <h3 className="font-semibold text-ink">Roadmap</h3>
            <Badge tone="roadmap">Not built</Badge>
          </div>
          <ul className="divide-y divide-black/[0.06]">
            {roadmap.map((r) => (
              <li key={r.item} className="py-2.5">
                <span className="font-medium text-body">{r.item}</span>
                <span className="block text-sm text-dim">{r.note}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
