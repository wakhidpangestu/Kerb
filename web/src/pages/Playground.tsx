import { Ban, CircleCheck, CirclePause, CircleSlash, Info, Lock, Play, RotateCcw, TriangleAlert } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';

import { adapterRefusal, findAfter } from '../data.ts';
import {
  MAX_PRICE_JUMP_BPS,
  presets,
  simulateKerb,
  simulateUnprotected,
  type PresetKey,
  type SimInput,
  type Step,
  type Verdict,
} from '../sim.ts';
import { Badge, SectionHead, TxLink, href } from '../ui.tsx';

const LAYER: Record<Step['layer'], string> = { mcp: 'MCP', adapter: 'Adapter', chain: 'Chain', fhe: 'FHE' };

export default function Playground() {
  const [preset, setPreset] = useState<PresetKey | 'custom'>('normal');
  const [input, setInput] = useState<SimInput>(presets.normal.input);
  const [ran, setRan] = useState<SimInput>(presets.normal.input);
  const [runId, setRunId] = useState(0);

  const unprotected = useMemo(() => simulateUnprotected(ran), [ran]);
  const kerb = useMemo(() => simulateKerb(ran), [ran]);
  const dirty = JSON.stringify(input) !== JSON.stringify(ran);

  const choose = (k: PresetKey) => {
    setPreset(k);
    setInput(presets[k].input);
    setRan(presets[k].input);
    setRunId((n) => n + 1);
  };
  const set = <K extends keyof SimInput>(k: K, v: SimInput[K]) => {
    setPreset('custom');
    setInput((s) => ({ ...s, [k]: v }));
  };
  const run = () => {
    setRan(input);
    setRunId((n) => n + 1);
  };

  const proofRe = preset !== 'custom' ? presets[preset].proof : undefined;
  const proofRow = proofRe ? findAfter(proofRe) : undefined;

  return (
    <div>
      <SectionHead
        eyebrow="Playground"
        title="Same agent. Same attack. Different outcome."
        sub="Pick a scenario or change the inputs, then run it. The left side is an agent that keeps its limit in memory; the right side is the same request through Kerb."
      />
      <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-steel/25 bg-steel/[0.06] px-4 py-3 text-sm text-steel">
        <Info size={16} aria-hidden />
        <span className="font-semibold">Simulated locally from repo rules.</span>
        <span className="text-body">
          Runs in your browser. No keys, no wallet, no network. The rule order mirrors the adapter and KerbVault code.
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="glass h-fit rounded-2xl p-5 lg:sticky lg:top-24">
          <h2 className="mb-3 text-sm font-semibold text-ink">Scenario</h2>
          <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="Scenario presets">
            {(Object.keys(presets) as PresetKey[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={preset === k}
                onClick={() => choose(k)}
                className={`rounded-xl px-3.5 py-2.5 text-left transition ${preset === k ? 'bg-ink text-white' : 'bg-white/60 text-ink ring-1 ring-black/[0.08] hover:bg-white'}`}
              >
                <span className="block text-sm font-semibold">{presets[k].label}</span>
                <span className={`block text-xs ${preset === k ? 'text-white/70' : 'text-dim'}`}>
                  {presets[k].blurb}
                </span>
              </button>
            ))}
          </div>

          <h2 className="mb-3 mt-6 text-sm font-semibold text-ink">
            Inputs {preset === 'custom' && <span className="font-normal text-dim">(custom)</span>}
          </h2>
          <div className="space-y-4">
            <Num label="Amount requested" unit="USDC" value={input.amount} onChange={(v) => set('amount', v)} />
            <Num label="Per-tx cap" unit="USDC" value={input.maxPerTx} onChange={(v) => set('maxPerTx', v)} enc />
            <Num
              label="Daily budget"
              unit="USDC"
              value={input.dailyBudget}
              onChange={(v) => set('dailyBudget', v)}
              enc
            />
            <Num label="Spent today" unit="USDC" value={input.spentToday} onChange={(v) => set('spentToday', v)} enc />
            <label className="block">
              <span className="flex items-center justify-between text-sm text-body">
                <span>Price jump vs last paid</span>
                <span className="num font-mono text-[13px] text-ink">{input.priceJumpBps} bps</span>
              </span>
              <input
                type="range"
                min={0}
                max={10000}
                step={250}
                value={input.priceJumpBps}
                onChange={(e) => set('priceJumpBps', Number(e.target.value))}
                className="mt-2 w-full"
                aria-label="Price jump in basis points"
              />
              <span className="text-xs text-dim">
                Kerb limit: {MAX_PRICE_JUMP_BPS} bps (KERB_MAX_PRICE_JUMP_BPS in the MCP README)
              </span>
            </label>
            <Toggle
              label="Vendor registered"
              checked={input.vendorRegistered}
              onChange={(v) => set('vendorRegistered', v)}
            />
            <Toggle label="Injected tool output" checked={input.injected} onChange={(v) => set('injected', v)} />
          </div>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={run}
              className="btn-ink inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              <Play size={15} aria-hidden /> Run check
            </button>
            <button
              type="button"
              onClick={() => choose(preset === 'custom' ? 'normal' : preset)}
              className="btn-glass inline-flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium text-ink"
              aria-label="Reset inputs to the preset"
            >
              <RotateCcw size={15} aria-hidden />
            </button>
          </div>
          {dirty && <p className="mt-2 text-xs text-champ">Inputs changed. Run the check to update the result.</p>}
        </aside>

        <div key={runId} className="rise space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Pane title="Unprotected agent" sub="Limit and key in agent memory" v={unprotected} />
            <Pane title="Protected by Kerb" sub="kerb-mcp → adapter → KerbVault" v={kerb} kerb />
          </div>
          <div className="rounded-2xl border hairline bg-white/40 p-5 text-sm leading-relaxed text-body">
            <p className="mb-1 font-semibold text-ink">Seen on chain 97</p>
            {proofRow ? (
              <p>
                The real run hit this case: <span className="text-ink">{proofRow.label}</span> →{' '}
                <span className="font-semibold text-ink">{proofRow.outcome ?? proofRow.status}</span>, gas{' '}
                <span className="num">{BigInt(proofRow.gasUsed).toLocaleString('en-US')}</span>.{' '}
                <TxLink hash={proofRow.txHash} />
              </p>
            ) : preset === 'vendor' && adapterRefusal ? (
              <p>
                The run checked "{adapterRefusal.name}" ({adapterRefusal.pass ? 'pass' : 'fail'}).
              </p>
            ) : (
              <p>
                This combination was not part of the chain 97 run; the result above comes from the rules only. The price
                guard is covered by{' '}
                <code className="font-mono text-[12.5px]">npx hardhat test nodejs --grep "price guard"</code>.
              </p>
            )}
            <p className="mt-2">
              Every transaction from the run is on the{' '}
              <a href={href('proofs')} className="font-medium text-steel underline-offset-2 hover:underline">
                Proofs
              </a>{' '}
              page.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function Pane({ title, sub, v, kerb }: { title: string; sub: string; v: Verdict; kerb?: boolean }) {
  const tone = v.tone === 'pass' ? 'pass' : v.tone === 'pause' ? 'pause' : 'block';
  const Icon =
    v.tone === 'pass' ? CircleCheck : v.tone === 'pause' ? CirclePause : v.tone === 'danger' ? TriangleAlert : Ban;
  const color = v.tone === 'pass' ? 'text-steel' : v.tone === 'pause' ? 'text-champ' : 'text-ember';
  return (
    <section
      className={`flex flex-col rounded-2xl p-5 ${kerb ? 'glass ring-1 ring-steel/20' : 'border hairline bg-white/35'}`}
      aria-label={title}
    >
      <header className="mb-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-ink">{title}</h3>
          <Badge tone={v.tone === 'danger' ? 'danger' : tone}>
            {v.status === 'PAID' ? 'PAID' : v.status === 'SETTLED' ? 'PASS' : v.tone === 'pause' ? 'PAUSED' : 'BLOCKED'}
          </Badge>
        </div>
        <p className="text-xs text-dim">{sub}</p>
      </header>
      <div
        className={`mb-4 flex items-start gap-3 rounded-xl px-4 py-3 ${v.tone === 'pass' ? 'bg-steel/[0.07]' : v.tone === 'pause' ? 'bg-champ/[0.08]' : 'bg-ember/[0.07]'}`}
      >
        <Icon size={20} className={`mt-0.5 shrink-0 ${color}`} aria-hidden />
        <div>
          <p className={`font-semibold ${color}`}>{v.headline}</p>
          <p className="text-xs text-body">
            {kerb ? `MCP status ${v.status}` : 'No status contract'} · moved <span className="num">{v.moved}</span> USDC
            · {v.txSent ? 'tx sent' : 'no tx sent'}
            {kerb && v.status !== 'SETTLED' && ' · fail-closed'}
          </p>
        </div>
      </div>
      <ol className="space-y-2">
        {v.steps.map((s, i) => (
          <li key={i} className="flex gap-3">
            <StepIcon s={s.state} />
            <div className="min-w-0 flex-1 border-b hairline pb-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-dim">{LAYER[s.layer]}</span>
                <span className="text-sm font-medium text-ink">{s.title}</span>
                {s.encrypted && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-ink px-1.5 py-0.5 font-mono text-[10.5px] text-white">
                    <Lock size={10} aria-hidden />
                    {s.encrypted}
                  </span>
                )}
              </div>
              <p className="text-[13px] leading-relaxed text-body">{s.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepIcon({ s }: { s: Step['state'] }) {
  const map: Record<Step['state'], ReactNode> = {
    pass: <CircleCheck size={16} className="text-steel" aria-label="pass" />,
    block: <Ban size={16} className="text-ember" aria-label="blocked" />,
    latch: <Lock size={16} className="text-ember" aria-label="latched" />,
    skip: <CircleSlash size={16} className="text-dim" aria-label="skipped" />,
    info: <Info size={16} className="text-dim" aria-label="info" />,
  };
  return <span className="mt-0.5 shrink-0">{map[s]}</span>;
}

function Num({
  label,
  unit,
  value,
  onChange,
  enc,
}: {
  label: string;
  unit: string;
  value: number;
  onChange: (v: number) => void;
  enc?: boolean;
}) {
  return (
    <label className="block">
      <span className="flex items-center gap-1.5 text-sm text-body">
        {label}
        {enc && (
          <span
            className="inline-flex items-center gap-0.5 rounded bg-ink px-1 font-mono text-[10px] text-white"
            title="Stored on chain as euint64"
          >
            <Lock size={9} aria-hidden /> euint64
          </span>
        )}
      </span>
      <span className="mt-1 flex items-center rounded-lg bg-white/80 ring-1 ring-black/10 focus-within:ring-2 focus-within:ring-steel">
        <input
          type="number"
          min={0}
          step={0.5}
          value={value}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className="num w-full bg-transparent px-3 py-2 font-mono text-sm text-ink outline-none"
        />
        <span className="pr-3 text-xs text-dim">{unit}</span>
      </span>
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm text-body">
      {label}
      <span className="relative inline-flex">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span className="h-6 w-11 rounded-full bg-black/15 transition peer-checked:bg-steel peer-focus-visible:ring-2 peer-focus-visible:ring-steel peer-focus-visible:ring-offset-2" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}
