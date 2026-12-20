import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';

import { live, partial, roadmap } from '../content.ts';
import { CHAIN_ID, checks, coldStart, contracts, findAfter, fmtGas, fmtS, metrics, mockSpreadGas } from '../data.ts';
import { BrandIcon, ZamaWordmark } from '../logos.tsx';
import { ClawDots, ClawHalfDots, DotCorner, DotGrid, LogoDots } from '../halftone.tsx';
import { useReveal, useScrollRef } from '../motion.ts';
import { Architecture, Closing, Faq, Flow, Guards } from './OverviewMore.tsx';
import { AddrLink, Cipher, CopyButton, Line, Mono, Segmented, StatusChip, StatusDot, TxLink, href } from '../ui.tsx';
import { ArrowRight, Bot, Check, Fingerprint, Lock, Receipt, Server, ShieldCheck, Store, Zap } from '../icons.tsx';

const settledRow = findAfter(/^k1 valid spend/);
const frozenRow = findAfter(/^k1 injected over-limit/);
const gateRow = findAfter(/raw drain/);
const siblingRow = findAfter(/^k2 sibling/);
const unfreezeRow = findAfter(/^unfreezeSession k1/);
const respendRow = findAfter(/^k1 spend after Passkey unfreeze/);
const delta =
  metrics.frozenGas !== undefined && metrics.settledGas !== undefined
    ? metrics.frozenGas - metrics.settledGas
    : undefined;
const deltaPct =
  delta !== undefined && metrics.settledGas ? (Number(delta) / Number(metrics.settledGas)) * 100 : undefined;
const range = (r?: readonly [number, number]) => (r ? `${fmtS(r[0])}–${fmtS(r[1])}` : 'n/a');
const passed = checks.filter((c) => c.pass).length;

export default function Overview() {
  const root = useReveal<HTMLDivElement>();
  return (
    <div ref={root} className="space-y-20 sm:space-y-24">
      {/* first screen: hero fills the viewport, logo strip sits at its bottom */}
      <div className="flex min-h-[calc(100svh-9.5rem)] flex-col">
        <Hero />
        <Stack />
      </div>
      <ProofBand />
      <Edge />
      <Guards />
      <Flow />
      <Architecture />
      <Ledger />
      <Faq />
      <Closing />
    </div>
  );
}

/** Splits a line into words that each animate in (CSS .hero-word), numbered from `start`. */
function Words({ text, start }: { text: string; start: number }) {
  return (
    <>
      {text.split(' ').map((w, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="hero-word" style={{ '--i': start + i } as CSSProperties}>
            {w}
          </span>
        </Fragment>
      ))}
    </>
  );
}

function Hero() {
  const [hero, scroll] = useScrollRef<HTMLElement>();
  return (
    <section
      ref={hero}
      className="relative -mx-4 -mt-10 flex flex-1 items-center overflow-hidden px-4 lg:overflow-visible pb-10 pt-10 sm:-mx-8 sm:px-8"
    >
      <LogoDots
        spread={0.44}
        step={7}
        scroll={scroll}
        className="pointer-events-none absolute left-1/2 top-1/2 h-[min(140%,1192px)] -translate-y-1/2 w-[max(100vw,1100px)] -translate-x-1/2 opacity-25 [mask-image:radial-gradient(ellipse_32%_50%_at_50%_50%,transparent_75%,#000_100%)] sm:opacity-100"
      />
      <div className="relative mx-auto flex max-w-[60rem] flex-col items-center text-center">
        <p className="flex items-center gap-2 text-[14px] font-medium text-body">
          <BrandIcon name="bnbchain" size={16} className="text-[#F0B90B]" />
          Running on BNB Chain testnet
        </p>
        <h1 className="display mt-7 text-ink">
          <span className="block font-medium text-[#7d8592]">
            <Words text="Spending limits your AI agent" start={0} />
          </span>
          <Words text="can't read or rewrite." start={6} />
        </h1>
        <p className="mt-7 max-w-[52ch] text-[17px] leading-relaxed text-body">
          Encrypted on-chain caps for agent payments. Only your Passkey can change them.
        </p>
        <div className="mt-9 flex flex-wrap justify-center gap-3">
          <a
            href={href('playground')}
            className="btn-obsidian inline-flex h-12 items-center gap-2 rounded-full px-7 text-[15px] font-medium"
          >
            Try the Playground
          </a>
          <a
            href={href('docs')}
            className="btn-glass inline-flex h-12 items-center rounded-full px-7 text-[15px] font-medium"
          >
            Open Docs
          </a>
        </div>
        <a href={href('proofs')} className="mt-7 inline-flex items-center gap-2 text-[14px] text-dim hover:text-ink">
          <span className="tabular font-mono text-ink">
            {passed}/{checks.length}
          </span>
          scripted proof-run checks passed on chain {CHAIN_ID}
        </a>
      </div>
    </section>
  );
}

type StackItem = { label: string; mark: ReactNode };
// Protocol stack the contracts and adapter are built with.
const BUILT_WITH: StackItem[] = [
  { label: 'BNB Chain', mark: <BrandIcon name="bnbchain" size={22} className="text-[#F0B90B]" /> },
  { label: 'FHEVM', mark: <ZamaWordmark height={12} /> },
  { label: 'ERC-7984', mark: <BrandIcon name="ethereum" size={22} /> },
  { label: 'Solidity', mark: <BrandIcon name="solidity" size={22} /> },
  { label: 'OpenZeppelin', mark: <BrandIcon name="openzeppelin" size={22} className="text-[#4E5EE4]" /> },
  { label: 'Passkey', mark: <BrandIcon name="webauthn" size={22} className="text-[#3423A6]" /> },
];
// Clients kerb-mcp works with: any MCP client over stdio (Claude Code / Desktop is the documented setup).
const WORKS_WITH: StackItem[] = [
  { label: 'MCP', mark: <BrandIcon name="modelcontextprotocol" size={22} /> },
  { label: 'Claude Code / Desktop', mark: <BrandIcon name="claude" size={22} className="text-[#D97757]" /> },
];
type StackEntry = StackItem | { group: string };
const STACK: StackEntry[] = [{ group: 'Built with' }, ...BUILT_WITH, { group: 'Works with' }, ...WORKS_WITH];

function Stack() {
  return (
    <section aria-label="Built with and works with" className="pb-2 pt-4 sm:-mb-6" data-reveal="fade">
      <p className="text-center text-[12.5px] text-dim">Built with &amp; works with</p>
      <div className="relative mt-2 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
        <ul className="marquee flex w-max gap-1">
          {[...STACK, ...STACK].map((t, i) =>
            'group' in t ? (
              <li
                key={i}
                aria-hidden={i >= STACK.length}
                className="flex h-10 items-center whitespace-nowrap pl-6 pr-1 text-[12px] font-medium uppercase tracking-[0.08em] text-faint"
              >
                {t.group}
              </li>
            ) : (
              <li
                key={i}
                aria-hidden={i >= STACK.length}
                className="flex h-10 items-center gap-2 whitespace-nowrap px-4 text-[14px] font-medium tracking-[-0.01em] text-ink/80 [&_img]:scale-[0.85] [&_svg]:scale-[0.85]"
              >
                <span className="grid min-w-6 place-items-center" aria-hidden>
                  {t.mark}
                </span>
                {t.label}
              </li>
            ),
          )}
        </ul>
      </div>
    </section>
  );
}

/** Centered eyebrow + two-tone heading + lede, shared by every section. */
function SectionHead({
  id,
  eyebrow,
  muted,
  title,
  children,
  dark,
}: {
  id: string;
  eyebrow: string;
  muted: string;
  title: string;
  children?: ReactNode;
  dark?: boolean;
}) {
  return (
    <div className="mx-auto mb-9 flex max-w-[44rem] flex-col items-center text-center">
      <span className={`eyebrow ${dark ? '!bg-white/10 !text-white/80 !shadow-none' : ''}`}>{eyebrow}</span>
      <h2 id={id} data-words className={`h-duo mt-5 ${dark ? '!text-white [&_.muted]:!text-white/45' : ''}`}>
        <Line text={muted} className="muted" />
        <Line text={title} start={muted.split(' ').length} />
      </h2>
      {children && (
        <p className={`mt-5 max-w-[56ch] text-[15.5px] leading-relaxed ${dark ? 'text-white/55' : 'text-dim'}`}>
          {children}
        </p>
      )}
    </div>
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
  const tiles = [
    {
      k: 'gas gap',
      v: delta !== undefined ? fmtGas(delta) : 'n/a',
      sub: deltaPct !== undefined ? `${deltaPct.toFixed(2)}% of a settled spend` : 'settled vs blocked',
      dark: true,
    },
    { k: 'warm end-to-end', v: range(metrics.e2e), sub: `adapter → merchant, ${metrics.spendCount} spends` },
    { k: 'send → receipt', v: range(metrics.confirm), sub: 'per transaction' },
    {
      k: 'cold start',
      v: coldStart ? fmtS(coldStart.firstMs) : 'n/a',
      sub: coldStart ? `first FHE encrypt · then ${fmtS(coldStart.secondMs)}` : '',
    },
  ];
  const cols = [
    { k: 'Gas gap', v: tiles[0]!.v, icon: <Zap size={17} /> },
    { k: 'Warm end-to-end', v: tiles[1]!.v, icon: <Bot size={17} /> },
    { k: 'Send to receipt', v: tiles[2]!.v, icon: <Receipt size={17} /> },
    { k: 'Cold start', v: tiles[3]!.v, icon: <Lock size={17} /> },
  ];
  return (
    <section aria-labelledby="proof-h" className="relative">
      <div className="relative">
        <SectionHead id="proof-h" eyebrow="Proof" muted={`Measured on chain ${CHAIN_ID},`} title="not promised.">
          Straight from the proof run on BSC Testnet.
        </SectionHead>

        {/* dark band with a soft light from the top; two glass panels, each a white card over a caption */}
        <div className="relative mt-[60px]">
          <div
            aria-hidden
            className="absolute inset-y-0 left-1/2 w-[calc(100vw-16px)] -translate-x-1/2 overflow-hidden rounded-[28px] bg-obsidian sm:w-[calc(100vw-24px)]"
          >
            <div className="absolute inset-x-0 top-0 h-2/3 bg-[radial-gradient(70%_60%_at_50%_0%,rgb(255_255_255/0.07),transparent)]" />
            <DotCorner
              className="absolute -left-10 -top-10 h-[26rem] w-[26rem] rotate-180 text-white/[0.05]"
              size={360}
              gap={14}
            />
          </div>
          <div className="relative py-10 sm:py-14" data-reveal="scale">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
              {/* left panel: the proof-run checks */}
              <div className="rounded-[24px] bg-white/[0.04] p-3 ring-1 ring-white/[0.08]">
                <div className="relative h-[26rem] overflow-hidden rounded-[18px] bg-white p-6 text-ink sm:h-[30rem]">
                  <p className="tabular text-[clamp(3rem,5vw,4rem)] font-medium leading-none tracking-[-0.05em]">
                    {passed}
                    <span className="text-faint">/{checks.length}</span>
                  </p>
                  <p className="mt-2 inline-flex items-center gap-1.5 text-[14px] text-dim">
                    <Check size={15} className="text-teal" aria-hidden /> scripted proof-run checks passed
                  </p>
                  <a
                    href={href('proofs')}
                    aria-label="Open the proofs"
                    className="absolute right-5 top-5 grid h-9 w-9 place-items-center rounded-full bg-[#f1f3f6] text-ink transition-colors hover:bg-[#e6e9ee]"
                  >
                    <ArrowRight size={15} className="-rotate-45" aria-hidden />
                  </a>
                  <ClawDots className="pointer-events-none absolute -bottom-12 -right-12 h-[18rem] w-[18rem] text-[#9aa1ac]/55 sm:h-[20rem] sm:w-[20rem]" />
                  <div className="absolute bottom-5 left-5 flex flex-col items-start gap-2">
                    <span className="inline-flex items-center gap-2 rounded-full bg-[#f1f3f6] px-3 py-1.5 text-[14px] text-ink">
                      <span className="h-2 w-2 rounded-full bg-teal" aria-hidden />
                      <span className="tabular font-medium">{passed}</span> passed
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-full bg-[#f1f3f6] px-3 py-1.5 text-[14px] text-ink">
                      <span className="h-2 w-2 rounded-full bg-faint" aria-hidden />
                      <span className="tabular font-medium">{checks.length - passed}</span> failed
                    </span>
                  </div>
                </div>
                <div className="px-3 pb-2 pt-5">
                  <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-white">
                    Before and after, on chain
                  </h3>
                  <p className="mt-1.5 max-w-[46ch] text-[14px] leading-relaxed text-white/60">
                    The same attack runs against a raw wallet and a Kerb vault. {checks.length} checks scripted in{' '}
                    <span className="font-mono text-[12.5px] text-white/75">scripts/demo-unprotected-vs-kerb.ts</span>,
                    run on chain {CHAIN_ID}; not an external audit.{' '}
                    <a
                      href={href('proofs')}
                      className="text-white underline decoration-white/30 underline-offset-[3px]"
                    >
                      See the transactions
                    </a>
                  </p>
                </div>
              </div>

              {/* right panel: the measured numbers, one column each */}
              <div className="rounded-[24px] bg-white/[0.04] p-3 ring-1 ring-white/[0.08]">
                <dl className="grid h-auto grid-cols-2 gap-2 rounded-[18px] bg-white p-2 sm:h-[30rem] sm:grid-cols-4">
                  {cols.map((c, i) => (
                    <div
                      key={c.k}
                      className={`relative flex min-h-[15rem] flex-col items-center justify-center overflow-hidden rounded-[12px] px-3 text-center ${
                        i === 0 ? 'bg-obsidian text-white' : 'bg-[#f3f4f6] text-ink'
                      }`}
                    >
                      <span
                        className={`grid h-9 w-9 place-items-center rounded-full ${i === 0 ? 'bg-white/10 text-white' : 'bg-white text-ink shadow-[0_1px_2px_rgb(12_14_18/0.08)]'}`}
                        aria-hidden
                      >
                        {c.icon}
                      </span>
                      <dd className="tabular relative z-[1] mt-3 text-[clamp(1.25rem,1.9vw,1.75rem)] font-medium leading-[1.1] tracking-[-0.04em]">
                        {c.v.split('–').map((part, j, all) => (
                          <span key={j} className="block">
                            {part}
                            {j < all.length - 1 ? '–' : ''}
                          </span>
                        ))}
                      </dd>
                      <dt
                        className={`relative z-[1] mt-2 text-[13px] font-medium ${i === 0 ? 'text-white/70' : 'text-dim'}`}
                      >
                        {c.k}
                      </dt>
                      <ClawHalfDots
                        className={`pointer-events-none absolute bottom-0 -right-[2%] w-[44%] h-auto ${i === 0 ? 'text-white/20' : 'text-[#9aa1ac]/40'}`}
                      />
                    </div>
                  ))}
                </dl>
                <div className="px-3 pb-2 pt-5">
                  <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-white">
                    Gas and timing from the proof run
                  </h3>
                  <p className="mt-1.5 max-w-[52ch] text-[14px] leading-relaxed text-white/60">
                    A blocked spend costs almost the same gas as a paid one. Timings are measured end to end on BSC
                    Testnet.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <GasParity />
      </div>
    </section>
  );
}

/**
 * What sets Kerb apart, each backed by a chain 97 row: compartment isolation, gas parity (with its honest
 * caveats) and Passkey recovery. Split geometry: a left-aligned heading beside a hairline ledger.
 */
function Edge() {
  const rows: { k: string; title: string; body: ReactNode; tx?: { hash: string; label: string }[] }[] = [
    {
      k: '01',
      title: 'Compartments fail alone',
      body: (
        <>
          After the attack froze <Mono>k1</Mono>, its sibling <Mono>k2</Mono> still paid 1 USDC. One compromised agent
          session does not stop the others.
        </>
      ),
      tx: siblingRow ? [{ hash: siblingRow.txHash, label: 'k2 settled' }] : [],
    },
    {
      k: '02',
      title: 'Gas does not leak the verdict',
      body: (
        <>
          Settled{' '}
          <span className="tabular">{metrics.settledGas !== undefined ? fmtGas(metrics.settledGas) : 'n/a'}</span> vs
          over-limit{' '}
          <span className="tabular">{metrics.frozenGas !== undefined ? fmtGas(metrics.frozenGas) : 'n/a'}</span> gas:{' '}
          <span className="tabular">{delta !== undefined ? fmtGas(delta) : 'n/a'}</span> apart (
          <span className="tabular">{deltaPct !== undefined ? `${deltaPct.toFixed(2)}%` : 'n/a'}</span>). Caveats: a
          forged-salt vendor gate exit costs only{' '}
          <span className="tabular">{gateRow ? Number(gateRow.gasUsed).toLocaleString('en-US') : 'n/a'}</span> gas,
          visible by design, and the first FHE encrypt took{' '}
          <span className="tabular">{coldStart ? fmtS(coldStart.firstMs) : 'n/a'}</span> cold.
        </>
      ),
    },
    {
      k: '03',
      title: 'Recovery needs your Passkey',
      body: (
        <>
          <Mono>unfreezeSession</Mono> is signed by the owner's Passkey and verified on chain through RIP-7212 (
          <Mono>0x100</Mono>). After it, <Mono>k1</Mono> paid again. The run used a software P-256 key.
        </>
      ),
      tx: [
        ...(unfreezeRow ? [{ hash: unfreezeRow.txHash, label: 'unfreeze' }] : []),
        ...(respendRow ? [{ hash: respendRow.txHash, label: 'k1 paid again' }] : []),
      ],
    },
  ];
  return (
    <section
      aria-labelledby="edge-h"
      className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16"
    >
      <div>
        <span className="eyebrow">Why Kerb</span>
        <h2 id="edge-h" data-words className="h-duo mt-5">
          <Line text="Three things a wallet limit" className="muted" />
          <Line text="can't do." start={5} />
        </h2>
        <p className="mt-5 max-w-[40ch] text-[15px] leading-relaxed text-dim">
          Each one is a transaction from the chain {CHAIN_ID} proof run.
        </p>
      </div>
      <ol className="divide-y divide-line border-y border-line" data-reveal>
        {rows.map((r) => (
          <li key={r.k} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-4 py-5">
            <span className="tabular pt-0.5 font-mono text-[13px] text-faint">{r.k}</span>
            <div>
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-ink">{r.title}</h3>
              <p className="mt-1.5 max-w-[62ch] text-[14.5px] leading-relaxed text-dim">{r.body}</p>
              {r.tx && r.tx.length > 0 && (
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  {r.tx.map((t) => (
                    <TxLink key={t.hash} hash={t.hash} label={t.label} />
                  ))}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

type Scale = 'real' | 'zoom';

/**
 * Paid vs blocked gas, side by side and balanced: the claim on the left, the measured bars on the right.
 * "Real scale" shows the bars as they are (they look equal, which is the point); "Zoomed in" spreads the
 * axis over the last half percent so the 2,012-gas gap becomes visible. Every number comes from the proof run.
 */
function GasParity() {
  const [scale, setScale] = useState<Scale>('real');
  const settled = settledRow ? Number(settledRow.gasUsed) : 0;
  const frozen = frozenRow ? Number(frozenRow.gasUsed) : 0;
  const gate = gateRow ? Number(gateRow.gasUsed) : 0;
  const max = Math.max(settled, frozen, gate) || 1;
  const lo = Math.min(settled, frozen) * 0.995;
  const width = (gas: number) =>
    scale === 'real' ? (gas / max) * 100 : Math.max(0, ((gas - lo) / (Math.max(settled, frozen) - lo)) * 100);
  const rows = [
    { label: 'Paid', note: 'settled spend', gas: settled, row: settledRow, bar: 'bg-teal', dot: 'bg-teal' },
    { label: 'Blocked', note: 'over the limit', gas: frozen, row: frozenRow, bar: 'bg-ember', dot: 'bg-ember' },
    {
      label: 'Vendor gate fail',
      note: 'exits early, visible by design',
      gas: gate,
      row: gateRow,
      bar: 'bg-faint',
      dot: 'bg-faint',
    },
  ];
  return (
    <div
      className="mt-4 rounded-[24px] bg-white shadow-[0_0_0_1px_rgb(12_14_18/0.09),0_1px_2px_rgb(12_14_18/0.04),0_18px_40px_-30px_rgb(12_14_18/0.25)] sm:mt-6"
      data-reveal="scale"
    >
      <div className="rounded-[24px] p-6 sm:p-9">
        <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-12">
          <div>
            <p className="text-[13px] font-medium text-dim">Gas, paid vs blocked</p>
            <h3 className="mt-2 text-[clamp(1.5rem,2.4vw,2rem)] font-medium leading-[1.12] tracking-[-0.035em] text-ink">
              A blocked payment costs almost the same gas as a paid one.
            </h3>
            <p className="mt-3 max-w-[40ch] text-[15px] leading-relaxed text-dim">
              So the chain gives nothing away about where your limits are.
            </p>
            <div className="mt-6 flex items-end gap-4">
              <p className="tabular text-[clamp(2.25rem,4vw,3rem)] font-medium leading-none tracking-[-0.05em] text-ink">
                {delta !== undefined ? fmtGas(delta) : 'n/a'}
              </p>
              <p className="pb-1 text-[13.5px] leading-snug text-dim">
                gas apart
                <br />
                {deltaPct !== undefined ? `${deltaPct.toFixed(2)}% of a settled spend` : ''}
              </p>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="whitespace-nowrap text-[13px] font-medium text-dim">Measured on chain {CHAIN_ID}</p>
              <Segmented<Scale>
                size="sm"
                label="Bar scale"
                value={scale}
                onChange={setScale}
                items={[
                  { key: 'real', label: 'Real scale' },
                  { key: 'zoom', label: 'Zoomed in' },
                ]}
              />
            </div>
            <ul className="mt-5 space-y-2.5">
              {rows.map((r) => {
                const w = width(r.gas);
                const off = scale === 'zoom' && w <= 0;
                return (
                  <li
                    key={r.label}
                    className="group rounded-[16px] bg-[#f3f4f6] px-4 py-3.5 transition-colors duration-200 hover:bg-[#eceef2]"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="inline-flex items-center gap-2 text-[14px] font-medium text-ink">
                        <span className={`h-2 w-2 rounded-full ${r.dot}`} aria-hidden />
                        {r.label}
                        <span className="hidden text-[12.5px] font-normal text-faint sm:inline">{r.note}</span>
                      </p>
                      <p className="tabular text-[14px] text-ink">
                        {r.gas.toLocaleString('en-US')}
                        <span className="ml-1 text-[12.5px] text-faint">gas</span>
                        {r.row && (
                          <span className="ml-2 text-[12.5px] opacity-60 transition-opacity group-hover:opacity-100">
                            <TxLink hash={r.row.txHash} label="tx" />
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="relative mt-2.5 h-3 overflow-hidden rounded-full bg-white">
                      <span
                        className={`gas-bar absolute inset-y-0 left-0 rounded-full ${r.bar} transition-[width] duration-700 ease-[var(--ease-machined)]`}
                        style={{ width: `${w}%` }}
                      />
                    </div>
                    {off && <p className="mt-1.5 text-[12px] text-faint">Below the zoomed range</p>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 px-3 text-[12.5px] leading-relaxed text-faint">
              The forged-salt vendor gate exit is cheaper on purpose: it stops before any FHE work. HCU per tx is not
              reported by Zama yet.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

const LIVE_ICON: Record<string, ReactNode> = {
  KerbVault: <Lock size={20} />,
  RIP7212PasskeyVerifier: <Fingerprint size={20} />,
  SaltedVendorGate: <Store size={20} />,
  ConfidentialKerbGateway: <Zap size={20} />,
  'kerb-mcp': <Bot size={20} />,
  'PriceGuard & adapter guards': <ShieldCheck size={20} />,
  'Owner watcher & admin relay': <Server size={20} />,
};

function Ledger() {
  const core = contracts.slice(0, 4);
  return (
    <section aria-labelledby="ledger-h">
      <SectionHead id="ledger-h" eyebrow="Status" muted="Live today," title="roadmap clearly labelled.">
        KerbVault (<Cipher>euint64</Cipher> / <Cipher>ebool</Cipher>), RIP7212PasskeyVerifier, SaltedVendorGate and
        ConfidentialKerbGateway are deployed and BscScan-verified on chain {CHAIN_ID} (cUSDCMock ERC-7984). Partial
        items are built in repo with mock or testnet limits. Roadmap items have no code yet.
      </SectionHead>
      <div
        className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        data-reveal="blur"
      >
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          {live.map((l) => {
            const addr = core.find((c) => c.name === l.item)?.address;
            return (
              <li key={l.item} className="card relative flex flex-col overflow-hidden rounded-[22px] p-5">
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-obsidian text-white" aria-hidden>
                    {LIVE_ICON[l.item]}
                  </span>
                  <StatusChip status="live">Live</StatusChip>
                </div>
                <h3 className="mt-4 text-[16px] font-semibold tracking-[-0.015em] text-ink">{l.item}</h3>
                <p className="mt-1 text-[13px] leading-snug text-dim">{l.note}</p>
                {addr ? (
                  <span className="mt-auto inline-flex items-center gap-1 pt-3">
                    <AddrLink address={addr} chars={5} />
                    <CopyButton text={addr} iconOnly label="Copy address" />
                  </span>
                ) : (
                  <p className="mt-auto pt-3 text-[13px] text-faint">Runs from this repo</p>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-col gap-3">
          <div className="card flex flex-col rounded-[22px] p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">Partial / in repo</h3>
              <StatusChip status="neutral">Caveats</StatusChip>
            </div>
            <ul className="mt-4 space-y-3">
              {partial.map((p) => (
                <li key={p.item} className="border-b border-line pb-3 last:border-b-0 last:pb-0">
                  <p className="text-[13.5px] font-medium text-ink">{p.item}</p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-dim">{p.note}</p>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col rounded-[22px] border border-dashed border-line-strong p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-body">Missing / future work</h3>
              <StatusChip status="roadmap">No code yet</StatusChip>
            </div>
            <ul className="mt-4 flex flex-wrap gap-2">
              {roadmap.map((r) => (
                <li
                  key={r.item}
                  title={r.note}
                  className="rounded-full bg-black/[0.05] px-3 py-1.5 text-[13px] text-body"
                >
                  {r.item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
