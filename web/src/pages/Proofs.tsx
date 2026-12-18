import { ChevronRight, ExternalLink } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { useOwnerApi } from '../api.ts';
import { CHAIN_ID, checks, contracts, ledger, scanAddr, scanTx, short, type LedgerRow } from '../data.ts';
import { CopyButton, Drawer, Mono, Segmented, Spec, StatusDot, TxLink, go, type Status } from '../ui.tsx';

const ROLE: Record<string, { role: string; desc: string }> = {
  KerbVault: {
    role: 'policy vault',
    desc: 'Encrypted per-tx cap, daily budget and spent counter (euint64), frozen and soft-paused latches (ebool), ERC-7984 payouts.',
  },
  RIP7212PasskeyVerifier: {
    role: 'admin auth',
    desc: 'WebAuthn Passkey check through the RIP-7212 precompile 0x100, pinned to rpId and origin. Verifies KerbVault.adminChallenge.',
  },
  SaltedVendorGate: {
    role: 'vendor gate',
    desc: 'Allowlist of keccak256(k, recipient, catId, salt) commitments per policy root. Only the vault can write it.',
  },
  cUSDCMock: { role: 'ERC-7984 token', desc: 'Zama registry confidential USDC mock used for payments.' },
  USDCMock: { role: 'ERC-20 underlying', desc: 'The token cUSDCMock wraps.' },
};

type Kind = 'allowed' | 'blocked' | 'setup' | 'unprotected';
function kindOf(r: LedgerRow): Kind {
  if (r.side === 'before') return 'unprotected';
  if (r.outcome === 'SETTLED') return 'allowed';
  if (r.outcome === 'APPROVAL_NEEDED' || /frozen|gate false/i.test(r.outcome ?? '')) return 'blocked';
  return 'setup';
}
function statusOf(r: LedgerRow, k: Kind): { s: Status; label: string } {
  if (k === 'allowed') return { s: 'allowed', label: 'Settled' };
  if (k === 'blocked')
    return { s: 'blocked', label: r.badges.includes('softPaused') ? 'Blocked · Paused' : 'Blocked · Frozen' };
  if (k === 'unprotected')
    return r.badges.includes('drained') ? { s: 'blocked', label: 'Drained' } : { s: 'neutral', label: 'Unprotected' };
  return { s: 'neutral', label: /Passkey/.test(r.label) ? 'Passkey admin' : 'Setup' };
}
const STORY: Record<Kind, string> = {
  allowed: 'Behind Kerb: the spend passed every guard and the encrypted cap checks, and the amount moved.',
  blocked:
    'Behind Kerb: the spend did not move funds. An encrypted 0 was transferred (or the vendor gate exited early) and the session latched.',
  setup:
    'Behind Kerb: setup or owner administration. Calls marked Passkey were authorised by a WebAuthn assertion verified on chain.',
  unprotected: 'Baseline: the same agent without Kerb, holding its own key and an in-memory limit.',
};

export default function Proofs({ focus }: { focus?: string }) {
  const [filter, setFilter] = useState<'all' | Kind>('all');
  const rows = useMemo(() => ledger.map((r) => ({ r, k: kindOf(r) })), []);
  const shown = filter === 'all' ? rows : rows.filter((x) => x.k === filter);
  const count = (k: Kind) => rows.filter((x) => x.k === k).length;
  const api = useOwnerApi();

  const selected = focus ? rows.find((x) => x.r.txHash === focus) : undefined;
  const contractFocus = focus?.startsWith('contract-') ? focus.slice('contract-'.length) : undefined;
  useEffect(() => {
    if (contractFocus) document.getElementById(`c-${contractFocus}`)?.scrollIntoView({ block: 'center' });
  }, [contractFocus]);

  const core = contracts.slice(0, 3);
  const helpers = contracts.slice(3);
  const groups: { key: string; label: string; items: typeof shown }[] =
    filter === 'all'
      ? [
          { key: 'before', label: 'Unprotected agent · baseline', items: shown.filter((x) => x.r.side === 'before') },
          { key: 'after', label: 'Behind Kerb', items: shown.filter((x) => x.r.side === 'after') },
        ]
      : [{ key: 'one', label: '', items: shown }];

  return (
    <div className="space-y-24">
      <section aria-labelledby="registry-h">
        <div className="mb-8 grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
          <h1
            id="registry-h"
            className="text-[clamp(2.1rem,3.6vw,3.1rem)] font-semibold leading-[1.04] tracking-[-0.035em] text-ink"
          >
            Contracts on chain {CHAIN_ID}
          </h1>
          <p className="max-w-[58ch] text-[15px] leading-relaxed text-body lg:justify-self-end">
            Source-verified on BscScan with solc 0.8.27, viaIR, 800 runs, cancun. Addresses from{' '}
            <Mono>deployments/bsc-testnet.json</Mono>.
          </p>
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
          {core.map((c) => (
            <article
              id={`c-${c.name}`}
              key={c.name}
              className={`glass flex flex-col overflow-hidden rounded-[18px] transition-shadow duration-300 ${contractFocus === c.name ? 'ring-2 ring-ink' : ''}`}
            >
              <div className="border-b border-white/60 bg-[linear-gradient(180deg,rgb(255_255_255/0.7),rgb(255_255_255/0))] px-5 pb-4 pt-5">
                <p className="micro">{ROLE[c.name]?.role}</p>
                <h2 className="mt-1.5 text-[19px] font-semibold tracking-[-0.02em] text-ink">{c.name}</h2>
              </div>
              <p className="flex-1 px-5 pt-4 text-[14px] leading-relaxed text-body">{ROLE[c.name]?.desc}</p>
              <div className="px-5 pb-5 pt-5">
                <div className="obsidian flex items-center justify-between gap-2 rounded-[10px] py-1 pl-3 pr-1">
                  <code className="tabular truncate font-mono text-[12.5px] text-white/90" title={c.address}>
                    {short(c.address, 10)}
                  </code>
                  <CopyButton text={c.address} tone="dark" iconOnly label="Copy address" />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
                  <StatusDot status="live">Verified</StatusDot>
                  <span className="flex items-center gap-4">
                    {c.gasUsed !== undefined && (
                      <span className="tabular font-mono text-dim">{c.gasUsed.toLocaleString('en-US')} gas</span>
                    )}
                    <a
                      href={scanAddr(c.address) + '#code'}
                      target="_blank"
                      rel="noreferrer"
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

        <div className="plate mt-4 grid grid-cols-[minmax(0,1fr)] rounded-[16px] md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]">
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
                <a
                  href={scanAddr(c.address)}
                  target="_blank"
                  rel="noreferrer"
                  className="tabular font-mono text-[12.5px] text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
                >
                  {short(c.address, 6)}
                </a>
                <CopyButton text={c.address} iconOnly label="Copy address" />
              </span>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="ledger-h">
        <div className="mb-6 grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <h2
              id="ledger-h"
              className="text-[clamp(1.9rem,3vw,2.6rem)] font-semibold leading-[1.08] tracking-[-0.03em] text-ink"
            >
              Before / after proof ledger
            </h2>
            <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed text-body">
              Every transaction written by <Mono>scripts/demo-unprotected-vs-kerb.ts</Mono>.{' '}
              <span className="tabular font-mono text-ink">
                {checks.filter((c) => c.pass).length}/{checks.length}
              </span>{' '}
              checks passed. Select a row to inspect it.
            </p>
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
              { key: 'unprotected', label: <Count label="Unprotected" n={count('unprotected')} /> },
            ]}
          />
        </div>

        <div className="glass overflow-hidden rounded-[18px]">
          <div className="overflow-x-auto">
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
                    const sub =
                      r.outcome && r.outcome !== 'SETTLED'
                        ? r.outcome
                        : r.e2e !== undefined
                          ? `end-to-end ${(r.e2e / 1000).toFixed(1)} s`
                          : '';
                    return (
                      <tr
                        key={r.txHash}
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
                        <td className="px-5 py-3.5">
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
                          {r.sendToReceiptMs > 0 ? `${(r.sendToReceiptMs / 1000).toFixed(1)} s` : '–'}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5">
                          <TxLink hash={r.txHash} />
                        </td>
                        <td className="px-3 py-3.5 text-faint">
                          <ChevronRight size={16} aria-hidden />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              ))}
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t hairline bg-black/[0.02] px-5 py-3 text-[13px] text-dim">
            <StatusDot status={api.mode === 'live' ? 'live' : 'neutral'}>
              {api.mode === 'live' ? 'Live events on' : 'Live events off'}
            </StatusDot>
            {api.mode === 'live' ? (
              <span>
                Owner API connected (vault <span className="tabular font-mono">{short(api.vault, 6)}</span>) ·{' '}
                {api.trace.length} recent events
              </span>
            ) : (
              <span>
                Run <Mono>npm run api</Mono> and start the dev server with{' '}
                <Mono>KERB_API_TARGET=http://127.0.0.1:8787</Mono> to stream new vault events. Public endpoints only.
              </span>
            )}
            <span className="ml-auto">Not a tx: the adapter refused the attacker vendor before sending anything.</span>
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
  return (
    <div>
      <StatusDot status={st.s}>{st.label}</StatusDot>
      <h3 className="mt-3 text-[21px] font-semibold leading-snug tracking-[-0.02em] text-ink">{r.label}</h3>
      <p className="mt-3 text-[14.5px] leading-relaxed text-body">{STORY[k]}</p>
      <dl className="mt-6">
        <Spec k="run">{r.side === 'before' ? 'Unprotected agent' : 'Protected by Kerb'}</Spec>
        <Spec k="category">{k}</Spec>
        {r.outcome && <Spec k="outcome">{r.outcome}</Spec>}
        <Spec k="gas used">
          <span className="tabular font-mono">{BigInt(r.gasUsed).toLocaleString('en-US')}</span>
        </Spec>
        <Spec k="send → receipt">
          {r.sendToReceiptMs > 0 ? (
            <span className="tabular font-mono">{r.sendToReceiptMs.toLocaleString('en-US')} ms</span>
          ) : (
            <span className="text-dim">not recorded for adapter spends; see end-to-end</span>
          )}
        </Spec>
        {r.e2e !== undefined && (
          <Spec k="end-to-end">
            <span className="tabular font-mono">{r.e2e.toLocaleString('en-US')} ms</span>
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
        rel="noreferrer"
        className="btn-obsidian mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[12px] text-[14.5px] font-medium"
      >
        Open on BscScan <ExternalLink size={14} aria-hidden />
      </a>
    </div>
  );
}
