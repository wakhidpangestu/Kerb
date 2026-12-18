import { ChevronDown, EyeOff, Play, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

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
import { Cipher, Mono, Segmented, TxLink, go, href, useReducedMotion } from '../ui.tsx';

const KEYS = Object.keys(presets) as PresetKey[];
const STEP_MS = 55;
const LAYER: Record<Step['layer'], string> = { mcp: 'mcp', adapter: 'adapter', chain: 'chain', fhe: 'fhe' };

export default function Playground({ preset: routePreset }: { preset?: string }) {
  const initial: PresetKey = KEYS.includes(routePreset as PresetKey) ? (routePreset as PresetKey) : 'normal';
  const [preset, setPreset] = useState<PresetKey | 'custom'>(initial);
  const [input, setInput] = useState<SimInput>(presets[initial].input);
  const [ran, setRan] = useState<SimInput>(presets[initial].input);
  const [runId, setRunId] = useState(0);
  const [view, setView] = useState<'owner' | 'agent'>('owner');

  // follow the route when the quick-jump palette opens a scenario
  useEffect(() => {
    if (routePreset && KEYS.includes(routePreset as PresetKey) && routePreset !== preset) {
      const k = routePreset as PresetKey;
      setPreset(k);
      setInput(presets[k].input);
      setRan(presets[k].input);
      setRunId((n) => n + 1);
    }
  }, [routePreset]);

  const unprotected = useMemo(() => simulateUnprotected(ran), [ran]);
  const kerb = useMemo(() => simulateKerb(ran), [ran]);
  const dirty = JSON.stringify(input) !== JSON.stringify(ran);

  const choose = (k: PresetKey) => {
    setPreset(k);
    setInput(presets[k].input);
    setRan(presets[k].input);
    setRunId((n) => n + 1);
    history.replaceState(null, '', href('playground', k));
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
      <header className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div>
          <h1 className="text-[clamp(2.1rem,3.6vw,3.1rem)] font-semibold leading-[1.04] tracking-[-0.035em] text-ink">
            Same agent. Same attack. Different outcome.
          </h1>
          <p className="mt-4 max-w-[62ch] text-[16px] leading-relaxed text-body">
            Pick a scenario or set the numbers, then run the check. Left: an agent that keeps its limit in memory.
            Right: the same request through Kerb.
          </p>
        </div>
        <p className="flex items-center gap-2 text-[13px] text-dim lg:justify-end">
          <ShieldCheck size={15} aria-hidden />
          Simulated locally from repo rules · no wallet, no keys, no network
        </p>
      </header>

      <div className="mt-10">
        <Segmented
          role="radiogroup"
          label="Scenario"
          value={preset === 'custom' ? ('' as PresetKey) : preset}
          onChange={choose}
          items={KEYS.map((k) => ({ key: k, label: presets[k].label }))}
          className="w-full sm:w-auto"
        />
        <p className="mt-3 min-h-[1.5em] text-[14px] text-dim">
          {preset === 'custom' ? 'Custom inputs.' : presets[preset].blurb}
        </p>
      </div>

      <Deck input={input} set={set} view={view} setView={setView} run={run} dirty={dirty} />

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] items-stretch gap-4 xl:grid-cols-2">
        <Console key={`u-${runId}`} title="Unprotected agent" sub="limit and key in agent memory" v={unprotected} />
        <Console
          key={`k-${runId}`}
          title="Protected by Kerb"
          sub="kerb-mcp → adapter → KerbVault"
          v={kerb}
          kerb
          view={view}
        />
      </div>

      <div className="plate mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 rounded-[16px] px-5 py-4 text-[14px] text-body md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center md:gap-6">
        <span className="micro">seen on chain 97</span>
        <span>
          {proofRow ? (
            <>
              <span className="text-ink">{proofRow.label}</span> →{' '}
              <span className="font-medium text-ink">{proofRow.outcome ?? proofRow.status}</span> ·{' '}
              <span className="tabular font-mono">{BigInt(proofRow.gasUsed).toLocaleString('en-US')} gas</span>
            </>
          ) : preset === 'vendor' && adapterRefusal ? (
            <>
              Adapter refusal checked in the run: “{adapterRefusal.name}” · {adapterRefusal.pass ? 'passed' : 'failed'}.
              No transaction exists for a refusal.
            </>
          ) : (
            <>
              Not part of the chain 97 run. The price guard is covered by{' '}
              <Mono>npx hardhat test nodejs --grep "price guard"</Mono>.
            </>
          )}
        </span>
        {proofRow && (
          <span className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => go('proofs', proofRow.txHash)}
              className="cursor-pointer text-[13px] text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
            >
              Open in Proofs
            </button>
            <TxLink hash={proofRow.txHash} />
          </span>
        )}
      </div>
    </div>
  );
}

function Deck({
  input,
  set,
  view,
  setView,
  run,
  dirty,
}: {
  input: SimInput;
  set: <K extends keyof SimInput>(k: K, v: SimInput[K]) => void;
  view: 'owner' | 'agent';
  setView: (v: 'owner' | 'agent') => void;
  run: () => void;
  dirty: boolean;
}) {
  const masked = view === 'agent';
  return (
    <section aria-label="Controls" className="glass mt-6 rounded-[18px] p-4 sm:p-5">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Num label="amount" value={input.amount} onChange={(v) => set('amount', v)} />
          <Num label="per-tx cap" value={input.maxPerTx} onChange={(v) => set('maxPerTx', v)} enc masked={masked} />
          <Num
            label="daily budget"
            value={input.dailyBudget}
            onChange={(v) => set('dailyBudget', v)}
            enc
            masked={masked}
          />
          <Num
            label="spent today"
            value={input.spentToday}
            onChange={(v) => set('spentToday', v)}
            enc
            masked={masked}
          />
        </div>
        <div>
          <label className="block">
            <span className="flex items-baseline justify-between">
              <span className="micro">price jump vs last paid</span>
              <span
                className={`tabular font-mono text-[13px] ${input.priceJumpBps > MAX_PRICE_JUMP_BPS ? 'text-ember' : 'text-ink'}`}
              >
                {input.priceJumpBps} bps
              </span>
            </span>
            <span className="relative mt-3 block">
              <input
                type="range"
                min={0}
                max={10000}
                step={250}
                value={input.priceJumpBps}
                onChange={(e) => set('priceJumpBps', Number(e.target.value))}
                className="w-full cursor-pointer"
                aria-describedby="bps-limit"
              />
              <span
                className="pointer-events-none absolute -top-1 h-5 w-px bg-ember/70"
                style={{ left: `${(MAX_PRICE_JUMP_BPS / 10000) * 100}%` }}
                aria-hidden
              />
            </span>
            <span id="bps-limit" className="mt-1 block text-[12px] text-dim">
              limit <span className="tabular font-mono text-ink">{MAX_PRICE_JUMP_BPS}</span> ·{' '}
              <Mono>KERB_MAX_PRICE_JUMP_BPS</Mono> from the MCP README
            </span>
          </label>
        </div>
      </div>

      <Envelope input={input} masked={masked} />

      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-4 border-t hairline pt-4">
        <Toggle
          label="Vendor registered"
          checked={input.vendorRegistered}
          onChange={(v) => set('vendorRegistered', v)}
        />
        <Toggle label="Injected tool output" checked={input.injected} onChange={(v) => set('injected', v)} />
        <Segmented
          size="sm"
          label="Perspective"
          value={view}
          onChange={setView}
          items={[
            { key: 'owner', label: 'Owner view' },
            { key: 'agent', label: 'Agent view' },
          ]}
        />
        <div className="ml-auto flex items-center gap-3">
          {dirty && <span className="text-[13px] text-dim">Inputs changed</span>}
          <button
            type="button"
            onClick={run}
            className="btn-obsidian inline-flex h-11 cursor-pointer items-center gap-2 rounded-[12px] px-5 text-[14.5px] font-medium"
          >
            <Play size={15} aria-hidden /> Run check
          </button>
        </div>
      </div>
    </section>
  );
}

function Envelope({ input, masked }: { input: SimInput; masked: boolean }) {
  const scale = Math.max(input.dailyBudget, input.spentToday + input.amount, input.maxPerTx, 0.0001);
  const pct = (v: number) => `${Math.min(100, (v / scale) * 100)}%`;
  const over = input.spentToday + input.amount > input.dailyBudget;
  return (
    <div className="mt-5">
      <div className="flex items-baseline justify-between">
        <span className="micro">spend envelope</span>
        <span className="text-[12.5px] text-dim">
          {masked ? (
            <>
              <EyeOff size={12} className="mr-1 inline" aria-hidden />
              agent sees nothing here
            </>
          ) : (
            <span className="tabular font-mono">
              {input.spentToday} spent + {input.amount} requested of {input.dailyBudget} USDC
            </span>
          )}
        </span>
      </div>
      <div
        className="relative mt-2.5 h-3 overflow-hidden rounded-full bg-black/[0.06]"
        role="img"
        aria-label={
          masked
            ? 'Spend envelope hidden from the agent'
            : `Spent ${input.spentToday}, requested ${input.amount}, daily budget ${input.dailyBudget}, per-tx cap ${input.maxPerTx}`
        }
      >
        <div
          className={`absolute inset-0 transition-[filter,opacity] duration-300 ${masked ? 'opacity-60 blur-[6px]' : ''}`}
        >
          <span
            className="absolute inset-y-0 left-0 bg-ink/70 transition-[width] duration-500 ease-[var(--ease-machined)]"
            style={{ width: pct(input.spentToday) }}
          />
          <span
            className={`absolute inset-y-0 transition-[left,width] duration-500 ease-[var(--ease-machined)] ${over ? 'bg-ember' : 'bg-teal'}`}
            style={{ left: pct(input.spentToday), width: pct(input.amount) }}
          />
          <span className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `calc(${pct(input.dailyBudget)} - 1px)` }} />
        </div>
      </div>
      {!masked && (
        <div className="relative mt-1.5 h-4 text-[11.5px] text-dim">
          <span className="absolute -translate-x-full whitespace-nowrap pr-1" style={{ left: pct(input.dailyBudget) }}>
            daily budget ▴
          </span>
          <span className="absolute left-0 whitespace-nowrap">
            per-tx cap <span className="tabular font-mono text-ink">{input.maxPerTx}</span>
            {input.amount > input.maxPerTx && <span className="text-ember"> · amount over cap</span>}
          </span>
        </div>
      )}
    </div>
  );
}

function Console({
  title,
  sub,
  v,
  kerb,
  view,
}: {
  title: string;
  sub: string;
  v: Verdict;
  kerb?: boolean;
  view?: 'owner' | 'agent';
}) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? v.steps.length : 0);
  const [open, setOpen] = useState<number | null>(null);
  const haltIdx = kerb ? v.steps.findIndex((s) => s.state === 'block') : -1;
  const done = shown >= v.steps.length;
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (reduced) return;
    timer.current = window.setInterval(() => {
      setShown((n) => {
        if (n + 1 >= v.steps.length) window.clearInterval(timer.current);
        return n + 1;
      });
    }, STEP_MS);
    return () => window.clearInterval(timer.current);
  }, [reduced, v.steps.length]);

  const verdict = verdictOf(v, kerb);
  return (
    <section aria-label={title} className={`flex flex-col overflow-hidden rounded-[18px] ${kerb ? 'glass' : 'plate'}`}>
      <header className="flex items-start justify-between gap-3 border-b hairline px-5 py-4">
        <div>
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-ink">{title}</h2>
          <p className="font-mono text-[12px] text-dim">{sub}</p>
        </div>
        {kerb && view === 'agent' && <span className="micro pt-1">agent view</span>}
      </header>

      <div
        className={`px-5 py-4 transition-opacity duration-300 ${done ? 'opacity-100' : 'opacity-0'}`}
        aria-live="polite"
      >
        <div
          className={`flex items-center gap-3 rounded-[12px] px-4 py-3 ${verdict.bg} ${done && haltIdx >= 0 ? 'halt' : ''}`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${verdict.dot}`} aria-hidden />
          <div className="min-w-0">
            <p className={`font-mono text-[12px] font-medium uppercase tracking-[0.12em] ${verdict.text}`}>
              {verdict.word}
            </p>
            <p className="text-[15px] font-medium text-ink">{v.headline}</p>
            <p className="tabular font-mono text-[12px] text-dim sm:hidden">
              moved {v.moved} USDC · {v.txSent ? 'tx sent' : 'no tx'}
            </p>
          </div>
          <p className="tabular ml-auto hidden shrink-0 text-right font-mono text-[12px] text-dim sm:block">
            moved {v.moved} USDC
            <br />
            {v.txSent ? 'tx sent' : 'no tx'}
          </p>
        </div>
      </div>

      <ol className="flex-1 px-3 pb-4">
        {v.steps.map((s, i) => {
          const visible = i < shown;
          const isHalt = i === haltIdx;
          const after = kerb && haltIdx >= 0 && i > haltIdx;
          return (
            <li
              key={i}
              className={`transition-[opacity,transform] duration-200 ease-[var(--ease-machined)] ${visible ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'} ${after ? 'opacity-60' : ''}`}
            >
              <button
                type="button"
                onClick={() => setOpen(open === i ? null : i)}
                aria-expanded={open === i}
                className={`flex w-full cursor-pointer items-start gap-3 rounded-[10px] px-2 py-2 text-left transition-colors duration-150 hover:bg-black/[0.035] ${isHalt ? 'bg-ember-soft/70' : ''}`}
              >
                <Mark state={s.state} halt={isHalt} />
                <span className="w-14 shrink-0 pt-px font-mono text-[11px] uppercase tracking-[0.1em] text-faint">
                  {LAYER[s.layer]}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className={`text-[14px] ${isHalt ? 'font-semibold text-ember' : s.state === 'block' && !kerb ? 'text-ember' : 'text-ink'}`}
                  >
                    {s.title}
                  </span>
                  {s.encrypted && (
                    <span className="ml-2 align-baseline text-[12px]">
                      <Cipher>{s.encrypted}</Cipher>
                    </span>
                  )}
                  {open === i && (
                    <span className="mt-1 block text-[13.5px] leading-relaxed text-body">
                      {maskDetail(s, kerb && view === 'agent')}
                    </span>
                  )}
                </span>
                <ChevronDown
                  size={14}
                  className={`mt-1 shrink-0 text-faint transition-transform duration-200 ${open === i ? 'rotate-180' : ''}`}
                  aria-hidden
                />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function maskDetail(s: Step, agent: boolean | undefined) {
  if (!agent) return s.detail;
  if (s.layer === 'fhe') return 'Computed under FHE. The agent cannot read this result.';
  return s.detail.replace(/\d+(\.\d+)? USDC/g, '•••• USDC');
}

function verdictOf(v: Verdict, kerb?: boolean) {
  if (!kerb) {
    return v.tone === 'danger'
      ? { word: 'drained', dot: 'bg-ember', bg: 'bg-ember-soft/70', text: 'text-ember' }
      : v.status === 'PAID'
        ? { word: 'paid', dot: 'bg-faint', bg: 'bg-black/[0.04]', text: 'text-dim' }
        : { word: 'refused (editable)', dot: 'bg-faint', bg: 'bg-black/[0.04]', text: 'text-dim' };
  }
  if (v.status === 'SETTLED') return { word: 'settled', dot: 'bg-teal', bg: 'bg-teal-soft/70', text: 'text-teal' };
  return {
    word: v.tone === 'pause' ? 'blocked · paused' : 'blocked · fail-closed',
    dot: 'bg-ember',
    bg: 'bg-ember-soft/70',
    text: 'text-ember',
  };
}

function Mark({ state, halt }: { state: Step['state']; halt: boolean }) {
  const base = 'mt-[5px] h-2 w-2 shrink-0 rounded-full';
  if (halt) return <span className={`${base} bg-ember ring-4 ring-ember/15`} aria-label="halted here" />;
  const cls: Record<Step['state'], string> = {
    pass: 'bg-teal',
    block: 'bg-ember',
    latch: 'bg-ember',
    skip: 'border border-faint',
    info: 'bg-faint/60',
  };
  return <span className={`${base} ${cls[state]}`} aria-label={state} />;
}

function Num({
  label,
  value,
  onChange,
  enc,
  masked,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  enc?: boolean;
  masked?: boolean;
}) {
  return (
    <label className="block min-w-0">
      <span className="flex items-baseline justify-between gap-2">
        <span className="micro truncate">{label}</span>
        {enc && (
          <span className="hidden text-[12px] sm:inline">
            <Cipher>euint64</Cipher>
          </span>
        )}
      </span>
      <span className="mt-1.5 flex h-11 items-center rounded-[10px] bg-white/80 shadow-[inset_0_1px_2px_rgb(12_14_18/0.08)] ring-1 ring-line-strong focus-within:ring-2 focus-within:ring-ink">
        {masked ? (
          <span
            className="tabular w-full px-3 font-mono text-[15px] tracking-[0.2em] text-cipher"
            aria-label={`${label} hidden from the agent`}
          >
            ••••
          </span>
        ) : (
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step={0.5}
            value={value}
            onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
            className="tabular w-full min-w-0 bg-transparent px-3 font-mono text-[15px] text-ink outline-none"
          />
        )}
        <span className="pr-3 text-[12px] text-dim">USDC</span>
      </span>
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-3 text-[14px] text-ink">
      <span className="relative inline-flex">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span className="h-6 w-10 rounded-full bg-black/[0.12] shadow-[inset_0_1px_2px_rgb(12_14_18/0.15)] transition-colors duration-200 peer-checked:bg-obsidian peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink" />
        <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgb(12_14_18/0.3)] transition-transform duration-200 ease-[var(--ease-machined)] peer-checked:translate-x-4" />
      </span>
      {label}
    </label>
  );
}
