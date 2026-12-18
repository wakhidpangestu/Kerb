import { ExternalLink, Radio } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useOwnerApi } from '../api.ts';
import { CHAIN_ID, checks, contracts, ledger, scanAddr, short, type LedgerRow } from '../data.ts';
import { Badge, CopyButton, SectionHead, Tabs, TxLink } from '../ui.tsx';

const ROLE: Record<string, { role: string; desc: string; tone: 'live' | 'neutral' }> = {
  KerbVault: {
    role: 'Core · policy vault',
    desc: 'Encrypted per-tx cap, daily budget, spent counter (euint64); frozen / soft-paused latches (ebool); ERC-7984 payouts.',
    tone: 'live',
  },
  RIP7212PasskeyVerifier: {
    role: 'Core · admin auth',
    desc: 'WebAuthn Passkey check via the RIP-7212 precompile 0x100, pinned to rpId and origin. Signs KerbVault.adminChallenge.',
    tone: 'live',
  },
  SaltedVendorGate: {
    role: 'Core · vendor gate',
    desc: 'Allowlist of keccak256(k, recipient, catId, salt) commitments per policy root. Only the vault can write it.',
    tone: 'live',
  },
  cUSDCMock: {
    role: 'Helper · token',
    desc: 'Zama registry ERC-7984 confidential USDC mock used for payments.',
    tone: 'neutral',
  },
  USDCMock: { role: 'Helper · token', desc: 'Underlying ERC-20 that cUSDCMock wraps.', tone: 'neutral' },
};

type Kind = 'allowed' | 'blocked' | 'setup' | 'unprotected';
function kindOf(r: LedgerRow): Kind {
  if (r.side === 'before') return 'unprotected';
  if (r.outcome === 'SETTLED') return 'allowed';
  if (r.outcome === 'APPROVAL_NEEDED' || /frozen|gate false/i.test(r.outcome ?? '')) return 'blocked';
  return 'setup';
}
const KIND_BADGE: Record<Kind, { tone: 'pass' | 'block' | 'neutral' | 'danger'; text: (r: LedgerRow) => string }> = {
  allowed: { tone: 'pass', text: () => 'Allowed' },
  blocked: {
    tone: 'block',
    text: (r) =>
      r.badges.includes('softPaused')
        ? 'Blocked · paused'
        : r.badges.includes('frozen') || /frozen/.test(r.outcome ?? '')
          ? 'Blocked · frozen'
          : 'Blocked',
  },
  setup: { tone: 'neutral', text: (r) => (/Passkey/.test(r.label) ? 'Passkey admin' : 'Setup') },
  unprotected: { tone: 'danger', text: (r) => (r.badges.includes('drained') ? 'Drained' : 'Unprotected') },
};

export default function Proofs() {
  const [filter, setFilter] = useState<'all' | Kind>('all');
  const rows = useMemo(() => ledger.map((r) => ({ r, k: kindOf(r) })), []);
  const shown = filter === 'all' ? rows : rows.filter((x) => x.k === filter);
  const count = (k: Kind) => rows.filter((x) => x.k === k).length;
  const api = useOwnerApi();

  return (
    <div className="space-y-16">
      <section>
        <SectionHead
          eyebrow={`BSC Testnet · chain ${CHAIN_ID}`}
          title="Contract registry"
          sub="Addresses from deployments/bsc-testnet.json and the proof run. The three core contracts are source-verified on BscScan (solc 0.8.27, viaIR, 800 runs, cancun)."
        />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {contracts.map((c) => {
            const meta = ROLE[c.name];
            return (
              <article
                key={c.name}
                className={`flex flex-col rounded-2xl p-5 ${meta?.tone === 'live' ? 'glass' : 'border hairline bg-white/35'}`}
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-ink">{c.name}</h3>
                  {meta && <Badge tone={meta.tone}>{meta.tone === 'live' ? 'Verified' : 'Helper'}</Badge>}
                </div>
                {meta && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-dim">{meta.role}</p>}
                {meta && <p className="mb-4 text-sm leading-relaxed text-body">{meta.desc}</p>}
                <div className="mt-auto space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-black/[0.04] px-3 py-2">
                    <code className="truncate font-mono text-[12.5px] text-ink" title={c.address}>
                      {short(c.address, 8)}
                    </code>
                    <CopyButton text={c.address} label="Copy" />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                    <a
                      href={scanAddr(c.address) + (meta?.tone === 'live' ? '#code' : '')}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-steel hover:underline"
                    >
                      BscScan <ExternalLink size={12} aria-hidden />
                    </a>
                    {c.deployTx && <TxLink hash={c.deployTx} label="deploy tx" />}
                    {c.gasUsed !== undefined && (
                      <span className="num text-dim">{c.gasUsed.toLocaleString('en-US')} gas</span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section>
        <SectionHead
          eyebrow="Proof run"
          title="Every transaction from the before / after run"
          sub={`Written by scripts/demo-unprotected-vs-kerb.ts into deployments/bsc-testnet-proof.json. ${checks.filter((c) => c.pass).length}/${checks.length} checks passed.`}
        />
        <div className="mb-4 overflow-x-auto">
          <Tabs
            label="Filter transactions"
            value={filter}
            onChange={setFilter}
            items={[
              { key: 'all', label: `All ${rows.length}` },
              { key: 'allowed', label: `Allowed ${count('allowed')}` },
              { key: 'blocked', label: `Blocked ${count('blocked')}` },
              { key: 'setup', label: `Setup ${count('setup')}` },
              { key: 'unprotected', label: `Unprotected ${count('unprotected')}` },
            ]}
          />
        </div>
        <div className="glass overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b hairline bg-white/40 text-xs uppercase tracking-wide text-dim">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Step
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Result
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">
                    Gas
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">
                    Send → receipt
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Tx
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {shown.map(({ r, k }) => (
                  <tr key={r.txHash} className="align-top hover:bg-white/40">
                    <td className="px-4 py-3">
                      <span className="block font-medium text-ink">{r.label}</span>
                      <span className="text-xs text-dim">
                        {r.side === 'before' ? 'Unprotected agent' : 'Behind Kerb'}
                        {r.outcome && r.outcome !== 'SETTLED' && r.outcome !== 'APPROVAL_NEEDED'
                          ? ` · ${r.outcome}`
                          : ''}
                        {r.e2e !== undefined ? ` · end-to-end ${(r.e2e / 1000).toFixed(1)} s` : ''}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={KIND_BADGE[k].tone}>{KIND_BADGE[k].text(r)}</Badge>
                        {r.outcome && (r.outcome === 'SETTLED' || r.outcome === 'APPROVAL_NEEDED') && (
                          <Badge tone="neutral">{r.outcome}</Badge>
                        )}
                      </div>
                    </td>
                    <td className="num px-4 py-3 text-right font-mono text-[13px] text-body">
                      {BigInt(r.gasUsed).toLocaleString('en-US')}
                    </td>
                    <td className="num px-4 py-3 text-right font-mono text-[13px] text-body">
                      {r.sendToReceiptMs ? `${(r.sendToReceiptMs / 1000).toFixed(1)} s` : '–'}
                    </td>
                    <td className="px-4 py-3">
                      <TxLink hash={r.txHash} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="mt-3 text-xs text-dim">
          Not a transaction: the adapter refused the attacker vendor before sending anything (
          {checks.find((c) => c.name.includes('adapter refuses'))?.pass ? 'check passed' : 'see proof JSON'}).
        </p>
      </section>

      <section>
        <div className="flex items-center gap-2 text-sm">
          <Radio size={16} className={api.mode === 'live' ? 'text-steel' : 'text-dim'} aria-hidden />
          {api.mode === 'live' ? (
            <span className="text-body">
              Live owner API connected (vault <code className="font-mono text-[12.5px]">{short(api.vault, 6)}</code>).
              Latest events:
            </span>
          ) : (
            <span className="text-dim">
              Live events: off. Start the owner API (<code className="font-mono text-[12.5px]">npm run api</code>) and
              run the dev server with{' '}
              <code className="font-mono text-[12.5px]">KERB_API_TARGET=http://127.0.0.1:8787</code> to stream new vault
              events here. Public endpoints only.
            </span>
          )}
        </div>
        {api.mode === 'live' && api.trace.length > 0 && (
          <ul className="mt-3 divide-y divide-black/[0.06] rounded-2xl border hairline bg-white/40">
            {api.trace.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span className="font-medium text-ink">{t.event}</span>
                <span className="num font-mono text-[12.5px] text-dim">block {t.blockNumber}</span>
                <TxLink hash={t.txHash} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
