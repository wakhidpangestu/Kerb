import { ArrowRight } from 'lucide-react';
import { useState } from 'react';

import { NODE_REQ, live, quickstart, roadmap } from '../content.ts';
import { CHAIN_ID, checks, coldStart, contracts, findAfter, fmtGas, fmtS, metrics, mockSpreadGas } from '../data.ts';
import { TrustPipeline } from '../diagrams.tsx';
import { AddrLink, Cipher, CopyButton, Mono, StatusDot, TxLink, href } from '../ui.tsx';

const settledRow = findAfter(/^k1 valid spend/);
const frozenRow = findAfter(/^k1 injected over-limit/);
const gateRow = findAfter(/raw drain/);
const delta =
  metrics.frozenGas !== undefined && metrics.settledGas !== undefined
    ? metrics.frozenGas - metrics.settledGas
    : undefined;
const deltaPct =
  delta !== undefined && metrics.settledGas ? (Number(delta) / Number(metrics.settledGas)) * 100 : undefined;
const range = (r?: readonly [number, number]) => (r ? `${fmtS(r[0])}–${fmtS(r[1])}` : 'n/a');
const passed = checks.filter((c) => c.pass).length;

export default function Overview() {
  return (
    <div className="space-y-28 sm:space-y-36">
      <Hero />
      <Pipeline />
      <ProofBand />
      <Ledger />
    </div>
  );
}

function Hero() {
  const [tab, setTab] = useState<'install' | 'tests' | 'run'>('install');
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-16">
      <div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-dim">
          <StatusDot status="live">Live on BSC Testnet · chain {CHAIN_ID}</StatusDot>
          <span className="text-faint" aria-hidden>
            /
          </span>
          <span>Zama FHE caps, BscScan-verified contracts</span>
        </p>
        <h1 className="display mt-6 max-w-[14ch] text-ink">Spending limits your AI agent can't read or rewrite.</h1>
        <p className="mt-6 max-w-[54ch] text-[17px] leading-relaxed text-body">
          The agent pays through an MCP tool with a key that can only call <Mono>spend</Mono>. Its caps are{' '}
          <Cipher>euint64</Cipher> ciphertexts on chain, and only the owner's Passkey can change them.
        </p>
        <div className="mt-9 flex flex-wrap gap-3">
          <a
            href={href('playground')}
            className="btn-obsidian inline-flex h-12 items-center gap-2 rounded-[12px] px-6 text-[15px] font-medium"
          >
            Try Playground <ArrowRight size={16} aria-hidden />
          </a>
          <a
            href={href('docs')}
            className="btn-glass inline-flex h-12 items-center rounded-[12px] px-6 text-[15px] font-medium"
          >
            Open Docs
          </a>
        </div>
        <p className="mt-7 text-[14px] text-dim">
          <span className="tabular font-mono text-ink">
            {passed}/{checks.length}
          </span>{' '}
          checks passed in the chain {CHAIN_ID} proof run.{' '}
          <a
            href={href('proofs')}
            className="text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
          >
            Inspect every transaction
          </a>
        </p>
      </div>

      <div>
        <div className="obsidian overflow-hidden rounded-[18px]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.04] px-4 py-3">
            <span className="flex items-center gap-2.5">
              <span className="flex gap-1.5" aria-hidden>
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
              </span>
              <span className="font-mono text-[12px] text-white/50">quickstart</span>
            </span>
            <DarkTabs value={tab} onChange={setTab} />
          </div>
          <div className="relative">
            <pre className="min-h-[9.5rem] overflow-x-auto px-5 py-5 font-mono text-[13px] leading-[1.85]" key={tab}>
              <code className="enter block">
                {quickstart[tab].split('\n').map((l, i) => {
                  const h = l.indexOf('#');
                  return (
                    <span key={i} className="block whitespace-pre">
                      <span className="select-none text-white/30">$ </span>
                      <span className="text-white">{h >= 0 ? l.slice(0, h) : l}</span>
                      {h >= 0 && <span className="text-white/35">{l.slice(h)}</span>}
                    </span>
                  );
                })}
              </code>
            </pre>
            <div className="absolute right-3 top-3">
              <CopyButton text={quickstart[tab]} tone="dark" />
            </div>
          </div>
        </div>
        <p className="mt-3 px-1 text-[13px] text-dim">
          npm · Node <span className="tabular font-mono text-ink">{NODE_REQ}</span> · tests run on a cleartext FHEVM
          mock, no keys or network.{' '}
          <a
            href={href('docs', 'quickstart')}
            className="text-ink underline decoration-line-strong underline-offset-[3px]"
          >
            Full setup
          </a>
        </p>
      </div>
    </section>
  );
}

function DarkTabs({
  value,
  onChange,
}: {
  value: 'install' | 'tests' | 'run';
  onChange: (v: 'install' | 'tests' | 'run') => void;
}) {
  const items = [
    { key: 'install', label: 'Install' },
    { key: 'tests', label: 'Tests' },
    { key: 'run', label: 'MCP / API' },
  ] as const;
  return (
    <div
      role="tablist"
      aria-label="Quickstart"
      className="inline-flex rounded-[10px] bg-black/40 p-0.5 ring-1 ring-white/[0.06]"
    >
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          role="tab"
          aria-selected={value === it.key}
          onClick={() => onChange(it.key)}
          className={`cursor-pointer rounded-[8px] px-3 py-1 text-[12.5px] font-medium transition-colors duration-200 ${
            value === it.key
              ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.12)]'
              : 'text-white/50 hover:text-white/80'
          }`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

function Pipeline() {
  return (
    <section aria-labelledby="pipeline-h">
      <div className="mb-10 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] lg:items-end">
        <h2
          id="pipeline-h"
          className="max-w-[18ch] text-[clamp(1.9rem,3vw,2.6rem)] font-semibold leading-[1.08] tracking-[-0.03em] text-ink"
        >
          One path for money, three trust zones.
        </h2>
        <p className="max-w-[58ch] text-[15.5px] leading-relaxed text-body">
          Each boundary passes less than the one before it. Select a zone to see what it is trusted with and how it
          fails closed.
        </p>
      </div>
      <TrustPipeline />
    </section>
  );
}

function ProofBand() {
  const settled = settledRow ? Number(settledRow.gasUsed) : 0;
  const frozen = frozenRow ? Number(frozenRow.gasUsed) : 0;
  const gate = gateRow ? Number(gateRow.gasUsed) : 0;
  const max = Math.max(settled, frozen, gate) || 1;
  const bars = [
    { label: 'settled spend', gas: settled, row: settledRow, tone: 'bg-teal' },
    { label: 'over-limit spend (blocked)', gas: frozen, row: frozenRow, tone: 'bg-ember' },
    { label: 'vendor gate false (early exit)', gas: gate, row: gateRow, tone: 'bg-faint' },
  ];
  return (
    <section aria-labelledby="proof-h">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <h2
          id="proof-h"
          className="text-[clamp(1.9rem,3vw,2.6rem)] font-semibold leading-[1.08] tracking-[-0.03em] text-ink"
        >
          Measured on chain {CHAIN_ID}
        </h2>
        <p className="max-w-[52ch] text-[13.5px] text-dim">
          From <Mono>deployments/bsc-testnet-proof.json</Mono> and <Mono>docs/TESTNET_BENCHMARKS.md</Mono>. Latency is
          wall clock over public RPC and the Zama relayer.
        </p>
      </div>

      {/* full-bleed metric rail */}
      <div className="border-y border-line-strong">
        <dl className="grid grid-cols-[minmax(0,1fr)] divide-y divide-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))] lg:divide-x">
          <div className="py-7 sm:pr-8">
            <dt className="micro">gas gap · settled vs blocked</dt>
            <dd className="tabular mt-3 font-mono text-[clamp(2.75rem,5vw,4.25rem)] font-medium leading-none tracking-[-0.04em] text-ink">
              {delta !== undefined ? fmtGas(delta) : 'n/a'}
              <span className="ml-2 text-[0.4em] tracking-normal text-dim">gas</span>
            </dd>
            <dd className="mt-3 text-[14px] text-body">
              <span className="tabular font-mono text-ink">{deltaPct?.toFixed(2)}%</span> of a settled spend
            </dd>
          </div>
          <Metric
            k="warm end-to-end"
            v={range(metrics.e2e)}
            sub={`adapter → merchant settled, ${metrics.spendCount} spends`}
          />
          <Metric k="send → receipt" v={range(metrics.confirm)} sub="per transaction" />
          <Metric
            k="cold start"
            v={coldStart ? fmtS(coldStart.firstMs) : 'n/a'}
            sub={coldStart ? `first FHE encrypt · then ${fmtS(coldStart.secondMs)}` : ''}
          />
        </dl>
      </div>

      {/* parity bar */}
      <figure className="mt-10" aria-labelledby="parity-cap">
        <figcaption id="parity-cap" className="micro mb-4">
          spend() gas by outcome, same scale
        </figcaption>
        <div className="space-y-3">
          {bars.map((b) => (
            <div
              key={b.label}
              className="grid grid-cols-[minmax(0,1fr)] gap-1 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,9rem)] sm:items-center sm:gap-5"
            >
              <span className="text-[14px] text-body">{b.label}</span>
              <span
                className="relative h-2.5 overflow-hidden rounded-full bg-black/[0.06]"
                role="img"
                aria-label={`${b.label}: ${b.gas.toLocaleString('en-US')} gas`}
              >
                <span
                  className={`absolute inset-y-0 left-0 rounded-full ${b.tone}`}
                  style={{ width: `${(b.gas / max) * 100}%` }}
                />
              </span>
              <span className="flex items-center gap-3 sm:justify-end">
                <span className="tabular font-mono text-[13px] text-ink">{b.gas.toLocaleString('en-US')}</span>
                {b.row && <TxLink hash={b.row.txHash} label="tx" />}
              </span>
            </div>
          ))}
        </div>
      </figure>

      <div className="mt-14 grid grid-cols-[minmax(0,1fr)] gap-10 md:grid-cols-2 md:gap-16">
        <div>
          <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">Why the gas gap matters</h3>
          <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-body">
            A blocked spend runs the same FHE path and moves an encrypted 0, so the two top bars are almost the same
            length: an observer can't tell a blocked payment from a paid one by gas. A failed vendor gate exits early,
            which is visible by design: that check is plaintext.
          </p>
        </div>
        <div>
          <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">Not measured</h3>
          <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-body">
            HCU per transaction: neither <Mono>@zama-fhe/sdk</Mono> nor the relayer reports it. The run counts{' '}
            {metrics.fheLogsPerSpend} FHE executor logs per spend, an op count, not HCU.
            {mockSpreadGas !== undefined && (
              <>
                {' '}
                The local cleartext mock shows a {fmtGas(mockSpreadGas)} gas spread because it stores plaintexts; it is
                not chain gas.
              </>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

function Metric({ k, v, sub }: { k: string; v: string; sub: string }) {
  return (
    <div className="py-7 sm:px-8 lg:px-8">
      <dt className="micro">{k}</dt>
      <dd className="tabular mt-3 font-mono text-[1.75rem] font-medium leading-none tracking-[-0.03em] text-ink">
        {v}
      </dd>
      <dd className="mt-3 text-[13.5px] text-dim">{sub}</dd>
    </div>
  );
}

function Ledger() {
  const core = contracts.slice(0, 3);
  return (
    <section
      aria-labelledby="ledger-h"
      className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,2fr)] lg:gap-16"
    >
      <div>
        <h2
          id="ledger-h"
          className="text-[clamp(1.9rem,3vw,2.6rem)] font-semibold leading-[1.08] tracking-[-0.03em] text-ink"
        >
          Live vs. roadmap
        </h2>
        <p className="mt-4 max-w-[40ch] text-[15px] leading-relaxed text-body">
          Live means deployed and verified on chain {CHAIN_ID}, or running code in this repo. Roadmap means no code yet.
        </p>
      </div>
      <div className="plate rounded-[16px] px-5 sm:px-7">
        <table className="w-full text-left">
          <caption className="sr-only">Live components and roadmap items</caption>
          <tbody className="divide-y divide-line">
            {live.map((l) => {
              const c = core.find((x) => x.name === l.item);
              return (
                <tr key={l.item}>
                  <th scope="row" className="py-4 pr-4 align-top font-medium text-ink">
                    {l.item}
                    <span className="mt-0.5 block text-[13.5px] font-normal text-dim">{l.note}</span>
                  </th>
                  <td className="hidden whitespace-nowrap py-4 pr-4 align-top sm:table-cell">
                    {c ? (
                      <span className="inline-flex items-center gap-1">
                        <AddrLink address={c.address} chars={5} />
                        <CopyButton text={c.address} iconOnly label="Copy address" />
                      </span>
                    ) : (
                      <span className="font-mono text-[12.5px] text-faint">in repo</span>
                    )}
                  </td>
                  <td className="py-4 text-right align-top">
                    <StatusDot status="live">Live</StatusDot>
                  </td>
                </tr>
              );
            })}
            {roadmap.map((r) => (
              <tr key={r.item}>
                <th scope="row" className="py-4 pr-4 align-top font-medium text-body">
                  {r.item}
                  <span className="mt-0.5 block text-[13.5px] font-normal text-dim">{r.note}</span>
                </th>
                <td className="hidden sm:table-cell" />
                <td className="py-4 text-right align-top">
                  <StatusDot status="roadmap">Roadmap</StatusDot>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
