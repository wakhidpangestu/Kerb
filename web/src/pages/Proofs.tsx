import { ChevronRight, ExternalLink, Fingerprint, Lock, Store, Zap } from '../icons.tsx';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useReveal } from '../motion.ts';

import { readChain } from '../chain.ts';

import { useOwnerApi } from '../api.ts';
import { DotCorner } from '../halftone.tsx';
import { BrandIcon } from '../logos.tsx';
import {
  CHAIN_ID,
  adapterRefusal,
  contracts,
  findAfter,
  fmtGas,
  ledger,
  metrics,
  scanAddr,
  scanTx,
  short,
  smokeChecks,
  smokeTxs,
  type LedgerRow,
} from '../data.ts';
import { CopyButton, Drawer, Line, Mono, Segmented, Spec, StatusDot, TxLink, go, type Status } from '../ui.tsx';

const ROLE: Record<string, { role: string; desc: string }> = {
  KerbVault: {
    role: 'policy vault',
    desc: 'Holds the encrypted limits and moves the money.',
  },
  RIP7212PasskeyVerifier: {
    role: 'admin auth',
    desc: 'Checks your Passkey before any policy change. Pinned to localhost / http://localhost:5173 on this deployment.',
  },
  SaltedVendorGate: {
    role: 'vendor gate',
    desc: 'Keeps the list of vendors you approved.',
  },
  ConfidentialKerbGateway: {
    role: 'escrow gateway',
    desc: 'Pay-on-delivery escrow beside KerbVault. Releases on delivery or refunds after expiry or owner Passkey.',
  },
  cUSDCMock: { role: 'ERC-7984 token, Zama registry', desc: 'Confidential USDC mock used for payments (not cUSDT).' },
  USDCMock: { role: 'ERC-20 underlying', desc: 'The token cUSDCMock wraps.' },
};

type Kind = 'allowed' | 'blocked' | 'setup' | 'passkey' | 'unprotected';
const ICON: Record<string, ReactNode> = {
  KerbVault: <Lock size={20} aria-hidden />,
  RIP7212PasskeyVerifier: <Fingerprint size={20} aria-hidden />,
  SaltedVendorGate: <Store size={20} aria-hidden />,
  ConfidentialKerbGateway: <Zap size={20} aria-hidden />,
};

function kindOf(r: LedgerRow): Kind {
  if (r.side === 'before') return 'unprotected';
  if (r.outcome === 'SETTLED') return 'allowed';
  if (r.outcome === 'APPROVAL_NEEDED' || /frozen|gate false/i.test(r.outcome ?? '')) return 'blocked';
  return /\(Passkey\)/.test(r.label) ? 'passkey' : 'setup';
}
function statusOf(r: LedgerRow, k: Kind): { s: Status; label: string } {
  if (k === 'allowed') return { s: 'allowed', label: 'Settled' };
  if (k === 'blocked')
    return { s: 'blocked', label: r.badges.includes('softPaused') ? 'Blocked · Paused' : 'Blocked · Frozen' };
  if (k === 'unprotected')
    return r.badges.includes('drained') ? { s: 'blocked', label: 'Drained' } : { s: 'neutral', label: 'Unprotected' };
  if (k === 'passkey')
    return { s: 'cipher', label: /^unfreezeSession/.test(r.label) ? 'Passkey · recovery' : 'Passkey admin' };
  return { s: 'neutral', label: 'Setup' };
}
/** Compartment named in the run's own label (k1 / k2), if any. */
const compartmentOf = (r: LedgerRow) => r.label.match(/\b(k\d+)\b/)?.[1];
const fmtSec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const STORY: Record<Kind, string> = {
  allowed: 'Behind Kerb: the spend passed every guard and the encrypted cap checks, and the amount moved.',
  blocked:
    'Behind Kerb: the spend did not move funds. An encrypted 0 was transferred (or the vendor gate exited early) and the session latched.',
  setup: 'Behind Kerb: token and treasury setup by the owner before the run. No policy is involved.',
  passkey:
    'Behind Kerb: owner administration, authorised by a WebAuthn Passkey assertion over KerbVault.adminChallenge and verified on chain by RIP7212PasskeyVerifier (precompile 0x100). The run used a software P-256 key.',
  unprotected: 'Baseline: the same agent without Kerb, holding its own key and an in-memory limit.',
};

// Live check, read-only: does each listed contract have code on BNB Chain testnet right now, and what is the latest
// block? chain.ts checks eth_chainId first and times out after 6 s; on failure the strip says so and the recorded run
// below stays the source. Nothing here is a typed-in number.
type Probe = { state: 'checking' } | { state: 'live'; block: number; code: boolean[] } | { state: 'down' };
function LiveRegistry() {
  const addrs = contracts.map((c) => c.address);
  const [p, setP] = useState<Probe>({ state: 'checking' });
  useEffect(() => {
    let alive = true;
    readChain(CHAIN_ID, addrs)
      .then((r) => alive && setP({ state: 'live', block: r.block, code: r.hasCode }))
      .catch(() => alive && setP({ state: 'down' }));
    return () => {
      alive = false;
    };
    // addresses come from the deployment file and never change while the page is open
  }, []);
  const live = p.state === 'live';
  const withCode = live ? p.code.filter(Boolean).length : 0;
  return (
    <div className="mx-auto mb-8 flex max-w-[52rem] flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[14px] text-dim">
      <span className="inline-flex items-center gap-2 font-medium text-ink">
        <span className="h-1.5 w-1.5 rounded-full bg-teal" aria-hidden /> 4 core contracts verified on BscScan
      </span>
      <span aria-hidden className="hidden text-faint sm:inline">
        ·
      </span>
      <span>2 testnet helper tokens</span>
      <span aria-hidden className="hidden text-faint sm:inline">
        ·
      </span>
      {p.state === 'checking' && <span>checking the chain…</span>}
      {live && (
        <span>
          code on chain now{' '}
          <span className={`tabular font-mono ${withCode === contracts.length ? 'text-teal' : 'text-ember'}`}>
            {withCode}/{contracts.length}
          </span>{' '}
          · block <span className="tabular font-mono text-ink">{p.block.toLocaleString('en-US')}</span>
        </span>
      )}
      {p.state === 'down' && <span>RPC unreachable: live check unavailable, recorded run shown below</span>}
    </div>
  );
}

/** Before vs after, computed from the proof JSON: drained totals, gas parity, isolation and recovery. */
function OutcomeRail() {
  const sum = (xs: LedgerRow[]) => xs.reduce((t, r) => t + Number(r.amount ?? 0), 0);
  const drained = ledger.filter((r) => r.side === 'before' && r.badges.includes('drained'));
  const kerbDrained = ledger.filter((r) => r.side === 'after' && r.badges.includes('drained'));
  const attacks = ledger.filter((r) => r.side === 'after' && kindOf(r) === 'blocked');
  const delta =
    metrics.frozenGas !== undefined && metrics.settledGas !== undefined
      ? metrics.frozenGas - metrics.settledGas
      : undefined;
  const pct =
    delta !== undefined && metrics.settledGas ? (Number(delta) / Number(metrics.settledGas)) * 100 : undefined;
  const k2 = findAfter(/^k2 sibling/);
  const unfreeze = findAfter(/^unfreezeSession k1/);
  const cells: { k: string; v: ReactNode; sub: ReactNode }[] = [
    {
      k: 'Unprotected drained',
      v: `${sum(drained)} USDC`,
      sub: drained.map((r) => r.amount).join(' + ') + ` USDC in ${drained.length} transfers`,
    },
    {
      k: 'Behind Kerb drained',
      v: `${sum(kerbDrained)} USDC`,
      sub: `${attacks.length} attack paths on chain, plus 1 refused before any tx`,
    },
    {
      k: 'Gas parity',
      v: delta !== undefined ? `${fmtGas(delta)} gas` : 'n/a',
      sub: pct !== undefined ? `${pct.toFixed(2)}% between settled and over-limit` : '',
    },
    {
      k: 'Isolation & recovery',
      v: 'k2 stayed live',
      sub: (
        <>
          while k1 froze
          {k2 && (
            <>
              {' '}
              (<TxLink hash={k2.txHash} label="k2 paid" />)
            </>
          )}
          ; Passkey <Mono>unfreezeSession</Mono> restored k1
          {unfreeze && (
            <>
              {' '}
              (<TxLink hash={unfreeze.txHash} label="tx" />)
            </>
          )}
        </>
      ),
    },
  ];
  return (
    <dl className="mb-8 grid grid-cols-[minmax(0,1fr)] divide-y divide-line border-y border-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
      {cells.map((c, i) => (
        <div
          key={c.k}
          className={`px-1 py-4 sm:px-5 ${i >= 2 ? 'sm:border-t sm:border-line lg:border-t-0' : ''} ${i % 2 === 1 ? 'sm:border-l sm:border-line lg:border-l-0' : ''}`}
        >
          <dt className="micro">{c.k}</dt>
          <dd className="tabular mt-1.5 text-[22px] font-medium tracking-[-0.03em] text-ink">{c.v}</dd>
          <dd className="mt-1 text-[13px] leading-snug text-dim">{c.sub}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Proofs({ focus }: { focus?: string }) {
  const [filter, setFilter] = useState<'all' | Kind>('all');
  const rows = useMemo(() => ledger.map((r) => ({ r, k: kindOf(r) })), []);
  const shown = filter === 'all' ? rows : rows.filter((x) => x.k === filter);
  const count = (k: Kind) => rows.filter((x) => x.k === k).length;
  const api = useOwnerApi();
  const root = useReveal<HTMLDivElement>();

  const selected = focus ? rows.find((x) => x.r.txHash === focus) : undefined;
  const contractFocus = focus?.startsWith('contract-') ? focus.slice('contract-'.length) : undefined;
  useEffect(() => {
    if (contractFocus) document.getElementById(`c-${contractFocus}`)?.scrollIntoView({ block: 'center' });
  }, [contractFocus]);

  const core = contracts.slice(0, 4);
  const helpers = contracts.slice(4);
  const groups: { key: string; label: string; items: typeof shown }[] =
    filter === 'all'
      ? [
          { key: 'before', label: 'Unprotected agent · baseline', items: shown.filter((x) => x.r.side === 'before') },
          { key: 'after', label: 'Behind Kerb', items: shown.filter((x) => x.r.side === 'after') },
        ]
      : [{ key: 'one', label: '', items: shown }];

  return (
    <div ref={root} className="space-y-16">
      <section aria-labelledby="registry-h">
        <div className="mx-auto mb-9 flex max-w-[46rem] flex-col items-center text-center">
          <span className="eyebrow">
            <BrandIcon name="bnbchain" size={14} className="text-[#F0B90B]" />
            BNB Chain testnet
          </span>
          <h1 id="registry-h" data-words className="h-duo mt-5 text-[clamp(2.2rem,4vw,3.25rem)]">
            <Line text="Every contract," className="muted" />
            <Line text={`live on chain ${CHAIN_ID}.`} start={2} />
          </h1>
          <p className="mt-5 max-w-[56ch] text-[15.5px] text-dim">
            The 4 core contracts are source-verified on BscScan (from <Mono>deployments/bsc-testnet.json</Mono> and{' '}
            <Mono>deployments/bsc-testnet-gateway.json</Mono>). The 2 helper tokens are testnet mocks the run pays with.
          </p>
        </div>

        <LiveRegistry />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {core.map((c) => (
            <article
              id={`c-${c.name}`}
              key={c.name}
              className={`card group relative flex flex-col overflow-hidden rounded-[26px] transition-[box-shadow,transform] duration-300 hover:-translate-y-0.5 ${contractFocus === c.name ? 'ring-2 ring-ink' : ''}`}
            >
              <DotCorner className="pointer-events-none absolute -right-4 -top-4 h-32 w-32 rotate-180 text-ink/[0.07]" />
              <div className="px-5 pb-2 pt-5">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-obsidian text-white">
                  {ICON[c.name]}
                </span>
                <p className="micro mt-5">{ROLE[c.name]?.role}</p>
                <h2 className="mt-1.5 text-[19px] font-semibold tracking-[-0.02em] text-ink">{c.name}</h2>
              </div>
              <p className="flex-1 px-5 pt-4 text-[14px] leading-relaxed text-body">{ROLE[c.name]?.desc}</p>
              <div className="px-5 pb-5 pt-5">
                <div className="obsidian flex items-center justify-between gap-2 rounded-full py-1 pl-4 pr-1">
                  <code className="tabular truncate font-mono text-[12.5px] text-white/90" title={c.address}>
                    {short(c.address, 10)}
                  </code>
                  <CopyButton text={c.address} tone="dark" label="Copy" />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
                  <StatusDot status="live">Verified</StatusDot>
                  <span className="flex items-center gap-4">
                    {c.gasUsed !== undefined &&
                      (c.deployTx ? (
                        <a
                          href={scanTx(c.deployTx)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Deploy transaction on BscScan"
                          className="text-dim hover:text-ink"
                        >
                          Deploy gas{' '}
                          <span className="tabular font-mono text-ink underline decoration-line-strong underline-offset-[3px]">
                            {c.gasUsed.toLocaleString('en-US')}
                          </span>
                        </a>
                      ) : (
                        <span className="text-dim">
                          Deploy gas <span className="tabular font-mono">{c.gasUsed.toLocaleString('en-US')}</span>
                        </span>
                      ))}
                    <a
                      href={scanAddr(c.address) + '#code'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
                    >
                      BscScan <ExternalLink size={11} className="text-dim" aria-hidden />
                    </a>
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>

        <div className="card mt-4 grid grid-cols-[minmax(0,1fr)] rounded-[22px] md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]">
          <p className="micro flex items-center px-5 pt-4 md:border-r md:border-line md:py-4">testnet helper tokens</p>
          {helpers.map((c, i) => (
            <div
              id={`c-${c.name}`}
              key={c.name}
              className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-4 ${i > 0 ? 'border-t border-line md:border-l md:border-t-0' : ''} ${contractFocus === c.name ? 'bg-white/60' : ''}`}
            >
              <span>
                <span className="font-medium text-ink">{c.name}</span>
                <span className="ml-2 text-[13px] text-dim">{ROLE[c.name]?.role}</span>
              </span>
              <span className="flex items-center gap-1">
                <code className="tabular font-mono text-[12.5px] text-ink" title={c.address}>
                  {short(c.address, 6)}
                </code>
                <CopyButton text={c.address} iconOnly label="Copy address" />
                <a
                  href={scanAddr(c.address)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-1 inline-flex items-center gap-1 text-[13px] text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
                >
                  BscScan <ExternalLink size={11} className="text-dim" aria-hidden />
                </a>
              </span>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="ledger-h">
        <div className="mb-8 flex flex-col items-center gap-2 text-center">
          <div className="flex max-w-[46rem] flex-col items-center">
            <span className="eyebrow">Proof ledger</span>
            <h2 id="ledger-h" data-words className="h-duo mt-5">
              <Line text="The same attack," className="muted" />
              <Line text="before and after Kerb." start={3} />
            </h2>
            <p className="mt-5 max-w-[58ch] text-[15.5px] leading-relaxed text-dim">
              Every transaction from the chain {CHAIN_ID} proof run. Tap a row, or press Enter on it, for details.
            </p>
          </div>
          <div className="w-full">
            <OutcomeRail />
          </div>
          <Segmented
            label="Filter transactions"
            value={filter}
            onChange={setFilter}
            items={[
              { key: 'all', label: <Count label="All" n={rows.length} /> },
              { key: 'allowed', label: <Count label="Allowed" n={count('allowed')} /> },
              { key: 'blocked', label: <Count label="Blocked" n={count('blocked')} /> },
              { key: 'setup', label: <Count label="Setup" n={count('setup')} /> },
              { key: 'passkey', label: <Count label="Passkey" n={count('passkey')} /> },
              { key: 'unprotected', label: <Count label="Unprotected" n={count('unprotected')} /> },
            ]}
          />
        </div>

        <div className="glass overflow-hidden rounded-[26px]">
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <caption className="sr-only">Proof run transactions</caption>
              <thead>
                <tr className="border-b hairline">
                  <th scope="col" className="micro px-5 py-3 font-medium">
                    step
                  </th>
                  <th scope="col" className="micro px-3 py-3 font-medium">
                    status
                  </th>
                  <th scope="col" className="micro px-3 py-3 text-right font-medium">
                    gas
                  </th>
                  <th scope="col" className="micro px-3 py-3 text-right font-medium">
                    send → receipt
                  </th>
                  <th scope="col" className="micro px-3 py-3 font-medium">
                    tx
                  </th>
                  <th scope="col" className="w-10 px-3 py-3">
                    <span className="sr-only">Inspect</span>
                  </th>
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={g.key} className="divide-y divide-line">
                  {g.label && g.items.length > 0 && (
                    <tr className="bg-black/[0.025]">
                      <th colSpan={6} scope="colgroup" className="micro px-5 py-2 font-medium">
                        {g.label}
                      </th>
                    </tr>
                  )}
                  {g.items.map(({ r, k }) => {
                    const st = statusOf(r, k);
                    const sub = [
                      r.outcome && r.outcome !== 'SETTLED' ? r.outcome : '',
                      r.e2e !== undefined ? `end-to-end ${fmtSec(r.e2e)}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    const comp = compartmentOf(r);
                    // the adapter refused the attacker vendor before the raw drain: no tx exists for it, by design
                    const refusalBefore = adapterRefusal && r.side === 'after' && /raw drain/.test(r.label);
                    return (
                      <Fragment key={r.txHash}>
                        {refusalBefore && adapterRefusal && (
                          <tr className="bg-black/[0.015]">
                            <td colSpan={6} className="px-5 py-3 text-[13px] text-dim">
                              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <StatusDot status="blocked">Refused pre-tx</StatusDot>
                                <span className="text-ink">Attacker as vendor, via adapter</span>
                                <span>
                                  No on-chain tx by design: the adapter's vendor book refused it before sending
                                  (scripted check {adapterRefusal.pass ? 'passed' : 'failed'}).
                                </span>
                              </span>
                            </td>
                          </tr>
                        )}
                        <tr
                          tabIndex={0}
                          onClick={() => go('proofs', r.txHash)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              go('proofs', r.txHash);
                            }
                          }}
                          aria-label={`Inspect ${r.label}`}
                          className={`cursor-pointer transition-colors duration-150 hover:bg-white/55 focus-visible:bg-white/55 ${selected?.r.txHash === r.txHash ? 'bg-white/70' : ''}`}
                        >
                          <td className="relative px-5 py-3.5">
                            {comp && (
                              <span
                                aria-hidden
                                className={`absolute inset-y-2 left-1.5 w-[3px] rounded-full ${comp === 'k1' ? 'bg-ink/45' : 'bg-cipher/60'}`}
                              />
                            )}
                            <span className="block text-[14.5px] text-ink">{r.label}</span>
                            {sub && <span className="font-mono text-[12px] text-dim">{sub}</span>}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5">
                            <StatusDot status={st.s}>{st.label}</StatusDot>
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-3.5 text-right font-mono text-[13px] text-body">
                            {BigInt(r.gasUsed).toLocaleString('en-US')}
                          </td>
                          <td className="tabular whitespace-nowrap px-3 py-3.5 text-right font-mono text-[13px] text-body">
                            {r.sendToReceiptMs > 0 ? (
                              fmtSec(r.sendToReceiptMs)
                            ) : (
                              <span className="text-dim" title="Not recorded for adapter spends; see end-to-end">
                                –<span className="sr-only">not recorded for adapter spends; see end-to-end</span>
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3.5">
                            <TxLink hash={r.txHash} />
                          </td>
                          <td className="px-3 py-3.5 text-faint">
                            <ChevronRight size={16} aria-hidden />
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t hairline bg-black/[0.02] px-5 py-3.5 text-[13.5px] text-dim">
            <StatusDot status={api.mode === 'live' ? 'live' : 'neutral'}>
              {api.mode === 'live' ? 'Live events on' : 'Live events off'}
            </StatusDot>
            {api.mode === 'live' ? (
              <span>
                Owner API connected (vault <span className="tabular font-mono">{short(api.vault, 6)}</span>) ·{' '}
                {api.trace.length} recent events
              </span>
            ) : (
              <>
                <span>
                  Showing the recorded chain {CHAIN_ID} run. To stream your vault's events, run the owner watcher, then
                  the portal with its proxy (two terminals, public endpoints only):
                </span>
                <span className="flex min-w-0 max-w-full flex-wrap gap-2">
                  {['npm run api', 'cd web && KERB_API_TARGET=http://127.0.0.1:8787 npm run dev'].map((c) => (
                    <span
                      key={c}
                      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-[8px] bg-white py-0.5 pl-2.5 pr-0.5 ring-1 ring-line"
                    >
                      <code className="min-w-0 break-all font-mono text-[12.5px] text-ink">{c}</code>
                      <CopyButton text={c} label="Copy" className="shrink-0" />
                    </span>
                  ))}
                </span>
              </>
            )}
          </div>
          {api.mode === 'live' && api.trace.length > 0 && (
            <ul className="divide-y divide-line border-t hairline">
              {api.trace.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[13.5px]">
                  <span className="text-ink">{t.event}</span>
                  <span className="tabular font-mono text-[12.5px] text-dim">block {t.blockNumber}</span>
                  <TxLink hash={t.txHash} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="smoke-h">
        <div className="mx-auto mb-7 flex max-w-[46rem] flex-col items-center text-center">
          <h2 id="smoke-h" data-words className="h-duo text-[clamp(1.6rem,2.6vw,2.2rem)]">
            <Line text="Escrow gateway," className="muted" />
            <Line text="live smoke run." start={2} />
          </h2>
          <p className="mt-3 max-w-[60ch] text-[15px] text-dim">
            From <Mono>deployments/bsc-testnet-smoke.json</Mono>.{' '}
            <span className="tabular font-mono text-ink">
              {smokeChecks.filter((c) => c.pass).length}/{smokeChecks.length}
            </span>{' '}
            checks passed via the adapter path and HTTP admin relay. The{' '}
            <Mono className="whitespace-nowrap">kerb-mcp</Mono> stdio process was not part of this smoke run.
          </p>
        </div>
        <div className="card overflow-hidden rounded-[22px]">
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <caption className="sr-only">Gateway smoke transactions</caption>
              <thead>
                <tr className="border-b hairline">
                  <th scope="col" className="micro px-5 py-3 font-medium">
                    step
                  </th>
                  <th scope="col" className="micro px-3 py-3 text-right font-medium">
                    gas
                  </th>
                  <th scope="col" className="micro px-3 py-3 text-right font-medium">
                    block
                  </th>
                  <th scope="col" className="micro px-5 py-3 font-medium">
                    tx
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {smokeTxs.map((t) => (
                  <tr key={t.txHash}>
                    <td className="px-5 py-3.5 text-[14px] text-ink">{t.label}</td>
                    <td className="tabular whitespace-nowrap px-3 py-3.5 text-right font-mono text-[13px] text-body">
                      {BigInt(t.gasUsed).toLocaleString('en-US')}
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-3.5 text-right font-mono text-[13px] text-dim">
                      {t.blockNumber}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <TxLink hash={t.txHash} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <Drawer open={!!selected} onClose={() => go('proofs')} title="proof inspector">
        {selected && <Inspector r={selected.r} k={selected.k} />}
      </Drawer>
    </div>
  );
}

function Count({ label, n }: { label: string; n: number }) {
  return (
    <>
      {label} <span className="tabular ml-1 font-mono text-[12px] text-faint">{n}</span>
    </>
  );
}

function Inspector({ r, k }: { r: LedgerRow; k: Kind }) {
  const st = statusOf(r, k);
  const comp = compartmentOf(r);
  const note =
    k === 'passkey'
      ? 'Passkey: WebAuthn assertion over KerbVault.adminChallenge, verified on chain via RIP-7212 (0x100).'
      : r.fheExecutorLogs > 0 && r.side === 'after' && (k === 'allowed' || k === 'blocked')
        ? `FHE: ${r.fheExecutorLogs} FHE executor logs (one per FHE operation). Caps are compared as euint64; the outcome is never branched on in plaintext.`
        : undefined;
  return (
    <div>
      <StatusDot status={st.s}>{st.label}</StatusDot>
      <h3 className="mt-3 text-[21px] font-semibold leading-snug tracking-[-0.02em] text-ink">{r.label}</h3>
      <p className="mt-3 text-[14.5px] leading-relaxed text-body">{STORY[k]}</p>
      {note && (
        <p className="mt-3 rounded-[12px] bg-black/[0.03] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-dim">
          {note}
        </p>
      )}
      <dl className="mt-6">
        <Spec k="run">{r.side === 'before' ? 'Unprotected agent' : 'Protected by Kerb'}</Spec>
        <Spec k="category">{k}</Spec>
        {comp && <Spec k="compartment">{comp}</Spec>}
        {r.outcome && <Spec k="outcome">{r.outcome}</Spec>}
        <Spec k="gas used">
          <span className="tabular font-mono">{BigInt(r.gasUsed).toLocaleString('en-US')}</span>
        </Spec>
        <Spec k="send → receipt">
          {r.sendToReceiptMs > 0 ? (
            <span className="tabular font-mono">{r.sendToReceiptMs.toLocaleString('en-US')} ms</span>
          ) : (
            <span className="text-dim">not recorded; see end-to-end</span>
          )}
        </Spec>
        {r.e2e !== undefined && (
          <Spec k="end-to-end">
            <span className="tabular whitespace-nowrap font-mono">
              {r.e2e.toLocaleString('en-US')} ms ({fmtSec(r.e2e)})
            </span>
          </Spec>
        )}
        <Spec k="FHE executor logs">
          <span className="tabular font-mono">{r.fheExecutorLogs}</span>
        </Spec>
        <Spec k="block">
          <span className="tabular font-mono">{r.blockNumber}</span>
        </Spec>
        <Spec k="tx hash">
          <span className="flex items-start gap-1">
            <code className="tabular break-all font-mono text-[12.5px] text-ink">{r.txHash}</code>
            <CopyButton text={r.txHash} iconOnly label="Copy tx hash" className="shrink-0" />
          </span>
        </Spec>
      </dl>
      <a
        href={scanTx(r.txHash)}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-obsidian mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-[14.5px] font-medium"
      >
        Open on BscScan <ExternalLink size={14} aria-hidden />
      </a>
    </div>
  );
}
