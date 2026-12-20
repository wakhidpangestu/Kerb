import { Bot, ChevronDown, EyeOff, Play } from '../icons.tsx';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { adapterRefusal, contracts, CHAIN_ID, drains, findAfter, scanAddr } from '../data.ts';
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
import { readChain } from '../chain.ts';
import { useReveal } from '../motion.ts';
import { Cipher, CopyButton, Line, Mono, Segmented, TxLink, href, useReducedMotion } from '../ui.tsx';

const KEYS = Object.keys(presets) as PresetKey[];
const DEFAULT_PRESET: PresetKey = 'injection';
const STEP_MS = 55;
const LAYER: Record<Step['layer'], string> = { mcp: 'MCP', adapter: 'Adapter', chain: 'Chain', fhe: 'FHE' };
const REFRESH_MS = 30_000;

type Live =
  | { state: 'checking' }
  | { state: 'live'; block: number; hasCode: boolean; at: number }
  | { state: 'down'; last?: number };

/**
 * One-row telemetry. The block number is read from the public BSC Testnet RPC (chain.ts: eth_chainId check,
 * eth_blockNumber, eth_getCode on KerbVault, 6 s timeout) and refreshed every 30 s. If the RPC fails, the strip
 * says so; it keeps the last block it actually read, labelled as such, and never shows a typed-in number.
 */
function Telemetry() {
  const vault = contracts.find((c) => c.name === 'KerbVault')?.address ?? '';
  const [live, setLive] = useState<Live>({ state: 'checking' });
  useEffect(() => {
    let alive = true;
    let last: number | undefined;
    const read = async () => {
      try {
        const r = await readChain(CHAIN_ID, [vault]);
        last = r.block;
        if (alive) setLive({ state: 'live', block: r.block, hasCode: r.hasCode[0] ?? false, at: Date.now() });
      } catch {
        if (alive) setLive({ state: 'down', last });
      }
    };
    void read();
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void read();
    }, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [vault]);

  const dot =
    live.state === 'live' && live.hasCode
      ? 'bg-teal'
      : live.state === 'checking'
        ? 'bg-faint animate-pulse'
        : 'bg-ember';
  const block =
    live.state === 'live'
      ? live.block.toLocaleString('en-US')
      : live.state === 'checking'
        ? 'checking…'
        : live.last !== undefined
          ? `${live.last.toLocaleString('en-US')} (last read, RPC unreachable)`
          : 'unavailable (RPC unreachable)';
  return (
    <div
      aria-label="Testnet status"
      className="mx-auto mt-6 flex max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-full px-4 py-2 text-[13px] text-dim ring-1 ring-line"
    >
      <span className="inline-flex items-center gap-2 text-ink">
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />
        BNB Chain testnet <span className="tabular">{CHAIN_ID}</span>
      </span>
      <span aria-hidden className="text-faint">
        ·
      </span>
      <span>
        Block <span className="tabular font-mono text-ink">{block}</span>
      </span>
      {live.state === 'live' && !live.hasCode && (
        <span className="text-ember">KerbVault has no code at this address</span>
      )}
      <span aria-hidden className="text-faint">
        ·
      </span>
      <span className="inline-flex items-center gap-1">
        KerbVault
        <a
          href={scanAddr(vault)}
          target="_blank"
          rel="noopener noreferrer"
          className="tabular font-mono text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
        >
          {vault.slice(0, 8)}…{vault.slice(-6)}
          <span className="sr-only"> (BscScan, opens in a new tab)</span>
        </a>
        <CopyButton text={vault} iconOnly label="Copy KerbVault address" />
      </span>
    </div>
  );
}

/** A shell command with its own copy button. */
function Cmd({ cmd }: { cmd: string }) {
  return (
    <div className="mt-2 flex items-center gap-2 rounded-[10px] bg-obsidian py-1 pl-3 pr-1">
      <code className="thin-scroll min-w-0 flex-1 overflow-x-auto whitespace-nowrap py-1 font-mono text-[12.5px] text-[#e8ebf0]">
        {cmd}
      </code>
      <CopyButton text={cmd} iconOnly tone="dark" label="Copy command" className="shrink-0" />
    </div>
  );
}

/** How to run the same rules for real. Steps follow packages/mcp/README.md, package.json and .env.example. */
function RunYourOwn() {
  const steps: { t: ReactNode; cmds?: string[] }[] = [
    {
      t: (
        <>
          Clone the repo and install at the root (npm, Node <Mono>&gt;=22.23.4</Mono>).
        </>
      ),
      cmds: ['npm ci'],
    },
    {
      t: (
        <>
          Create a vendor book outside the repo, e.g. <Mono>~/.kerb/vendors.json</Mono>. The owner registers the same
          commitments on chain with their Passkey (<Mono>setVendorCommitments</Mono>).
        </>
      ),
    },
    {
      t: (
        <>
          Add kerb-mcp to your MCP client config (Claude Code / Claude Desktop). It reads env from that config, not from{' '}
          <Mono>.env</Mono>: <Mono>AGENT_PRIVATE_KEY</Mono> (testnet, gas only), <Mono>KERB_VAULT_ADDRESS</Mono>,{' '}
          <Mono>KERB_COMPARTMENT</Mono>, <Mono>KERB_VENDOR_BOOK</Mono>, <Mono>BSC_TESTNET_RPC_URL</Mono>, optionally{' '}
          <Mono>KERB_MAX_PRICE_JUMP_BPS</Mono>. To smoke-test the server on stdio:
        </>
      ),
      cmds: ['npm run mcp'],
    },
    {
      t: (
        <>
          Ask your agent to call <Mono>kerb_status</Mono>, then pay a test resource with <Mono>kerb_spend_b402</Mono>.
          The Proofs page shows the recorded chain 97 run (<Mono>deployments/bsc-testnet-proof.json</Mono>) by default;
          your own vault events stream there only while the owner watcher runs and the portal is started with{' '}
          <Mono>KERB_API_TARGET</Mono>:
        </>
      ),
      cmds: ['npm run api', 'cd web && KERB_API_TARGET=http://127.0.0.1:8787 npm run dev'],
    },
  ];
  return (
    <section aria-labelledby="connect-h" className="card mx-auto mt-16 max-w-[52rem] rounded-[22px] p-6 sm:p-8">
      <h2 id="connect-h" className="text-[18px] font-semibold tracking-[-0.015em] text-ink">
        Run with your own MCP agent
      </h2>
      <p className="mt-1.5 text-[14px] leading-relaxed text-dim">
        Kerb runs next to your agent. This page never asks for a key and sends no transactions. Browser wallet connect
        and in-browser spending are roadmap items.
      </p>
      <ol className="mt-5 space-y-4 text-[14px] leading-relaxed text-ink">
        {steps.map((st, i) => (
          <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3">
            <span className="tabular mt-px grid h-6 w-6 place-items-center rounded-full bg-[#f1f3f6] text-[12px] font-medium">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p>{st.t}</p>
              {st.cmds?.map((c) => (
                <Cmd key={c} cmd={c} />
              ))}
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-[13px] text-faint">
        Full client config: <Mono>packages/mcp/README.md</Mono>. Never put a key into this page.
      </p>
    </section>
  );
}

/* --- progress rail: 01 MCP → 02 Adapter → 03 Chain → 04 Result, synced with the Kerb trace --- */
type StageState = 'idle' | 'pass' | 'halt' | 'skip';
const STAGES = [
  { k: 'MCP', d: 'kerb_spend_b402, Zod-checked input. The agent cannot pass a limit.' },
  { k: 'Adapter', d: 'URL, price jump and vendor book. Refuses pre-tx with APPROVAL_NEEDED or DEFERRED.' },
  { k: 'Chain', d: 'KerbVault.spend: replay checks, SaltedVendorGate, then the FHE caps.' },
  { k: 'Result', d: '' },
];

/** Which rail stage each Kerb step belongs to: 0 MCP, 1 adapter, 2 chain/FHE, 3 the final "Agent sees" step. */
function stageOf(steps: Step[], i: number): number {
  const s = steps[i]!;
  if (i === 0) return 0;
  if (s.layer === 'adapter') return 1;
  if (s.layer === 'chain' || s.layer === 'fhe') return 2;
  if (s.layer === 'mcp' && i === steps.length - 1 && s.title === 'Agent sees') return 3;
  return i > 0 ? stageOf(steps, i - 1) : 0;
}

function resultOf(v: Verdict): { label: string; d: string; tone: 'teal' | 'ember' } {
  if (v.status === 'SETTLED')
    return { label: 'Settled', d: 'Within both encrypted caps: the amount moves.', tone: 'teal' };
  if (!v.txSent)
    return { label: 'Refused pre-tx', d: 'No transaction sent. The owner decides (APPROVAL_NEEDED).', tone: 'ember' };
  if (v.tone === 'pause')
    return {
      label: 'Paused',
      d: 'Daily soft cap hit: encrypted 0 moves. Clears at the next daily epoch or by owner Passkey (unfreezeSession).',
      tone: 'ember',
    };
  return {
    label: 'Frozen',
    d: 'Over the cap: encrypted 0 moves and the session latches. Only the owner Passkey (unfreezeSession) clears it.',
    tone: 'ember',
  };
}

function Rail({ v, shown }: { v: Verdict; shown: number }) {
  const done = shown >= v.steps.length;
  const states: StageState[] = [0, 1, 2].map((st) => {
    const idx = v.steps.map((_, i) => i).filter((i) => stageOf(v.steps, i) === st);
    if (!idx.length) return 'skip';
    const seen = idx.filter((i) => i < shown);
    if (!seen.length) return 'idle';
    if (seen.some((i) => v.steps[i]!.state === 'block')) return 'halt';
    if (idx.every((i) => v.steps[i]!.state === 'skip')) return seen.length === idx.length ? 'skip' : 'idle';
    return seen.length === idx.length ? 'pass' : 'idle';
  });
  // a stage after the halt never ran
  const haltAt = states.indexOf('halt');
  if (haltAt >= 0) for (let i = haltAt + 1; i < 3; i++) if (states[i] !== 'halt') states[i] = 'skip';
  const result = resultOf(v);
  const all: StageState[] = [...states, done ? (result.tone === 'teal' ? 'pass' : 'halt') : 'idle'];
  return (
    <ol aria-label="Kerb pipeline progress" className="mt-6 grid grid-cols-2 gap-2 md:grid-cols-4">
      {STAGES.map((st, i) => {
        const s = all[i]!;
        const tone = s === 'pass' ? 'text-teal' : s === 'halt' ? 'text-ember' : 'text-faint';
        const bar = s === 'pass' ? 'bg-teal' : s === 'halt' ? 'bg-ember' : s === 'skip' ? 'bg-line' : 'bg-line-strong';
        const word = s === 'pass' ? 'passed' : s === 'halt' ? 'halted here' : s === 'skip' ? 'not reached' : 'waiting';
        return (
          <li key={st.k} className="rounded-[14px] px-3 py-2.5 ring-1 ring-line">
            <span className={`block h-[3px] rounded-full transition-colors duration-200 ${bar}`} aria-hidden />
            <p className="mt-2 flex items-baseline justify-between gap-2">
              <span className="tabular font-mono text-[12px] text-dim">
                {String(i + 1).padStart(2, '0')} {st.k}
              </span>
              <span className={`text-[12px] font-medium ${tone}`}>{i === 3 && done ? result.label : word}</span>
            </p>
            <p className="mt-1 text-[12.5px] leading-snug text-dim">{i === 3 ? result.d : st.d}</p>
          </li>
        );
      })}
    </ol>
  );
}

export default function Playground({ preset: routePreset }: { preset?: string }) {
  const root = useReveal<HTMLDivElement>();
  const initial: PresetKey = KEYS.includes(routePreset as PresetKey) ? (routePreset as PresetKey) : DEFAULT_PRESET;
  const [preset, setPreset] = useState<PresetKey | 'custom'>(initial);
  const [base, setBase] = useState<PresetKey>(initial);
  const [input, setInput] = useState<SimInput>(presets[initial].input);
  const [ran, setRan] = useState<SimInput>(presets[initial].input);
  const [runId, setRunId] = useState(0);
  const [view, setView] = useState<'owner' | 'agent'>('owner');
  const reduced = useReducedMotion();

  // follow the route when the quick-jump palette opens a scenario
  useEffect(() => {
    if (routePreset && KEYS.includes(routePreset as PresetKey) && routePreset !== preset) {
      const k = routePreset as PresetKey;
      setPreset(k);
      setBase(k);
      setInput(presets[k].input);
      setRan(presets[k].input);
      setRunId((n) => n + 1);
    }
  }, [routePreset]);

  const unprotected = useMemo(() => simulateUnprotected(ran), [ran]);
  const kerb = useMemo(() => simulateKerb(ran), [ran]);
  const dirty = JSON.stringify(input) !== JSON.stringify(ran);
  const changed = JSON.stringify(input) !== JSON.stringify(presets[base].input);

  // one clock for both traces and the rail: a step every STEP_MS after each run
  const total = Math.max(unprotected.steps.length, kerb.steps.length);
  const [shown, setShown] = useState(reduced ? total : 0);
  useEffect(() => {
    if (reduced) {
      setShown(total);
      return;
    }
    setShown(0);
    let n = 0;
    const t = window.setInterval(() => {
      n += 1;
      setShown(n);
      if (n >= total) window.clearInterval(t);
    }, STEP_MS);
    return () => window.clearInterval(t);
  }, [runId, total, reduced]);

  const choose = (k: PresetKey) => {
    setPreset(k);
    setBase(k);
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
  const reset = () => choose(base);

  const proofRe = preset !== 'custom' ? presets[preset].proof : undefined;
  const proofRow = proofRe ? findAfter(proofRe) : undefined;

  return (
    <div ref={root}>
      <header className="mx-auto flex max-w-[46rem] flex-col items-center text-center">
        <span className="eyebrow">Local simulation, no wallet</span>
        <h1 data-words className="h-duo mt-5 text-[clamp(2.2rem,4vw,3.25rem)]">
          <Line text="Same agent, same attack." className="muted" />
          <Line text="Different outcome." start={5} />
        </h1>
        <p className="mt-4 max-w-[58ch] text-[16px] leading-relaxed text-dim">
          Pick an attack and run it. Left: a plain agent. Right: Kerb. Simulated locally from repo rules.
        </p>
        <Telemetry />
      </header>

      <div className="mt-8 flex flex-col items-center text-center">
        <div className="relative w-full sm:w-auto">
          <Segmented
            role="radiogroup"
            label="Scenario"
            value={preset === 'custom' ? ('' as PresetKey) : preset}
            onChange={choose}
            items={KEYS.map((k) => ({ key: k, label: presets[k].label }))}
            className="w-full px-6 sm:w-auto sm:px-1"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 w-7 rounded-l-full bg-[linear-gradient(270deg,transparent,var(--color-canvas))] sm:hidden"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-7 rounded-r-full bg-[linear-gradient(90deg,transparent,var(--color-canvas))] sm:hidden"
          />
        </div>
        <p className="mt-3 min-h-[1.5em] text-[14px] text-dim">
          {preset === 'custom' ? `Custom inputs, based on ${presets[base].label}.` : presets[preset].blurb}
        </p>
      </div>

      <Deck
        input={input}
        set={set}
        view={view}
        setView={setView}
        run={run}
        dirty={dirty}
        changed={changed}
        reset={reset}
      />

      <Rail v={kerb} shown={shown} />

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-stretch gap-4 xl:grid-cols-2">
        <Console
          key={`u-${runId}`}
          title="Unprotected agent"
          sub="limit lives in the agent"
          v={unprotected}
          shown={shown}
          input={ran}
        />
        <Console
          key={`k-${runId}`}
          title="Protected by Kerb"
          sub="limit lives on chain, encrypted"
          v={kerb}
          kerb
          view={view}
          shown={shown}
          input={ran}
        />
      </div>

      <div className="card mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 rounded-[22px] px-5 py-4 text-[14px] text-body md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center md:gap-6">
        <span className="micro">seen on chain {CHAIN_ID}</span>
        <span>
          {proofRow ? (
            <>
              <span className="text-ink">{proofRow.label}</span> →{' '}
              <span className="font-medium text-ink">{proofRow.outcome ?? proofRow.status}</span> ·{' '}
              <span className="tabular font-mono">{BigInt(proofRow.gasUsed).toLocaleString('en-US')} gas</span>
            </>
          ) : preset === 'vendor' && adapterRefusal ? (
            <>Refused before any transaction · check {adapterRefusal.pass ? 'passed' : 'failed'}</>
          ) : (
            <>Not in the chain run; covered by the local test suite.</>
          )}
        </span>
        {proofRow && (
          <span className="flex items-center gap-4">
            <a
              href={href('proofs', proofRow.txHash)}
              className="text-[13px] text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
            >
              Open in Proofs
            </a>
            <TxLink hash={proofRow.txHash} />
          </span>
        )}
      </div>

      <RunYourOwn />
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
  changed,
  reset,
}: {
  input: SimInput;
  set: <K extends keyof SimInput>(k: K, v: SimInput[K]) => void;
  view: 'owner' | 'agent';
  setView: (v: 'owner' | 'agent') => void;
  run: () => void;
  dirty: boolean;
  changed: boolean;
  reset: () => void;
}) {
  const masked = view === 'agent';
  return (
    <section aria-label="Controls" className={`${SOFT} mt-6 rounded-[24px] bg-white p-4 sm:p-6`}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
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
              Limit:{' '}
              <span className="tabular font-mono text-ink">
                {MAX_PRICE_JUMP_BPS.toLocaleString('en-US')} bps ({MAX_PRICE_JUMP_BPS / 100}%)
              </span>{' '}
              · <Mono>KERB_MAX_PRICE_JUMP_BPS</Mono> (sample config; off when unset)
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
          {changed && (
            <button
              type="button"
              onClick={reset}
              className="btn-glass inline-flex h-11 cursor-pointer items-center rounded-full px-4 text-[14px] font-medium"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={run}
            className="btn-obsidian inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-5 text-[14.5px] font-medium"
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
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="micro shrink-0 whitespace-nowrap">spend envelope</span>
        <span className="text-[12.5px] text-dim">
          {masked ? (
            <>
              <EyeOff size={12} className="mr-1 inline" aria-hidden />
              agent sees ciphertext handles only
            </>
          ) : (
            <span className="tabular whitespace-nowrap font-mono">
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
          <span
            className="absolute inset-y-0 w-0.5 bg-ink"
            style={{ left: `clamp(0px, calc(${pct(input.dailyBudget)} - 1px), calc(100% - 2px))` }}
          />
        </div>
      </div>
      {!masked && (
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[11.5px] text-dim">
          <span className="whitespace-nowrap">
            per-tx cap <span className="tabular font-mono text-ink">{input.maxPerTx}</span>
            {input.amount > input.maxPerTx && <span className="text-ember"> · amount over cap</span>}
          </span>
          <span className="whitespace-nowrap">
            daily budget <span className="tabular font-mono text-ink">{input.dailyBudget}</span>
            {over && <span className="text-ember"> · over daily limit</span>}
          </span>
        </div>
      )}
    </div>
  );
}

// soft, machined shadow for the deck and both traces (lighter than .glass)
const SOFT = 'shadow-[0_0_0_1px_rgb(12_14_18/0.08),0_1px_2px_rgb(12_14_18/0.03),0_12px_30px_-24px_rgb(12_14_18/0.22)]';

/** Facts about what the plain agent exposed in this scenario. Every line follows from the inputs that ran. */
function blastRadius(i: SimInput, v: Verdict): { t: string; bad: boolean }[] {
  const overDay = i.spentToday + i.amount > i.dailyBudget;
  const out: { t: string; bad: boolean }[] = [
    { t: `Limit exposed in the agent's memory (${i.maxPerTx} USDC), editable by any tool output`, bad: true },
  ];
  if (i.injected) out.push({ t: 'Injected text rewrote the limit and nothing outside the agent objected', bad: true });
  out.push(
    i.vendorRegistered
      ? { t: 'No vendor check: any recipient would have been paid', bad: false }
      : { t: 'No vendor check: paid a recipient taken from the tool output', bad: true },
  );
  out.push(
    i.priceJumpBps > MAX_PRICE_JUMP_BPS
      ? { t: `No price guard: a ${i.priceJumpBps / 100}% jump was paid`, bad: true }
      : { t: 'No price guard on the next quote', bad: false },
  );
  out.push(
    overDay
      ? { t: `No daily cap: ${i.spentToday} + ${i.amount} passed the ${i.dailyBudget} USDC budget`, bad: true }
      : { t: 'No daily cap across calls or restarts', bad: false },
  );
  out.push({
    t:
      v.status === 'PAID'
        ? 'No replay guard: an attack can pay again after a restart (chain 97 before-run: 3, then 1.5 USDC)'
        : 'No replay guard: the next injection or restart can pay',
    bad: v.tone === 'danger',
  });
  return out;
}

function Console({
  title,
  sub,
  v,
  kerb,
  view,
  shown,
  input,
}: {
  title: string;
  sub: string;
  v: Verdict;
  kerb?: boolean;
  view?: 'owner' | 'agent';
  shown: number;
  input: SimInput;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const haltIdx = kerb ? v.steps.findIndex((s) => s.state === 'block') : -1;
  const done = shown >= v.steps.length;
  const agent = kerb && view === 'agent';

  const verdict = verdictOf(v, kerb);
  return (
    <section aria-label={title} className={`flex flex-col overflow-hidden rounded-[24px] bg-white ${SOFT}`}>
      <header className="flex items-center gap-3 px-5 pb-2 pt-5">
        <span
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-[12px] ${kerb ? 'bg-obsidian' : 'bg-[#f1f3f6] text-dim ring-1 ring-line'}`}
        >
          {kerb ? (
            <img src="/kerb-logo-128.webp" alt="" width={26} height={26} className="h-[26px] w-[26px]" />
          ) : (
            <Bot size={20} aria-hidden />
          )}
        </span>
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-ink">{title}</h2>
          <p className="text-[13px] text-dim">{sub}</p>
        </div>
        {agent && (
          <span className="ml-auto flex items-center gap-1.5 rounded-full bg-black/[0.05] px-2.5 py-1 text-[12px] text-dim">
            <EyeOff size={13} aria-hidden /> Agent view
          </span>
        )}
      </header>

      <div className="px-5 py-4" aria-live="polite">
        <div
          className={`flex items-end gap-4 rounded-[18px] px-5 py-4 transition-colors duration-200 ${done ? verdict.bg : 'bg-black/[0.03]'} ${done && haltIdx >= 0 ? 'halt' : ''}`}
        >
          <div className="min-w-0">
            <p className={`flex items-center gap-2 text-[13px] font-medium ${done ? verdict.text : 'text-faint'}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${done ? verdict.dot : 'bg-faint'}`} aria-hidden />
              {done ? verdict.word.charAt(0).toUpperCase() + verdict.word.slice(1) : 'Running…'}
            </p>
            <p className="mt-1 text-[16px] font-medium leading-snug text-ink">{done ? v.headline : ' '}</p>
          </div>
          <p className="ml-auto shrink-0 text-right">
            <span className="tabular block font-mono text-[28px] font-medium leading-none tracking-[-0.04em] text-ink">
              {done ? v.moved : '–'}
            </span>
            <span className="text-[12px] text-dim">USDC moved{v.txSent ? '' : ', no tx'}</span>
          </p>
        </div>
        {agent && (
          <p className="mt-2 flex items-center gap-1.5 px-1 text-[12.5px] text-dim">
            <EyeOff size={12} aria-hidden /> Agent sees only ciphertext handles, not plaintext limits.
          </p>
        )}
      </div>

      <ol className="px-3 pb-3">
        {v.steps.map((s, i) => {
          const visible = i < shown;
          const isHalt = i === haltIdx;
          const after = kerb && haltIdx >= 0 && i > haltIdx;
          return (
            <li
              key={i}
              className={`transition-[opacity,transform] duration-200 ease-[var(--ease-machined)] ${visible ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'} ${after && visible ? 'opacity-70' : ''}`}
            >
              <button
                type="button"
                onClick={() => setOpen(open === i ? null : i)}
                aria-expanded={open === i}
                className={`flex w-full cursor-pointer items-start gap-3 rounded-[14px] px-2 py-2 text-left transition-colors duration-150 hover:bg-black/[0.035] ${isHalt ? 'bg-ember-soft/70' : ''}`}
              >
                <Mark state={s.state} halt={isHalt} />
                <span className="w-[4.5rem] shrink-0">
                  <span className="inline-block rounded-full bg-black/[0.05] px-2 py-0.5 text-[11.5px] text-dim">
                    {LAYER[s.layer]}
                  </span>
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
                    <span className="mt-1 block text-[13.5px] leading-relaxed text-body">{maskDetail(s, agent)}</span>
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

      {!kerb && (
        <div className="mx-5 mb-5 flex flex-1 flex-col rounded-[16px] bg-[#f6f7f9] px-4 py-3.5 ring-1 ring-line">
          <p className="micro">{v.tone === 'danger' ? 'what went wrong · blast radius' : 'risk still open'}</p>
          <ul className="mt-2 space-y-1.5 text-[13.5px] leading-snug text-body">
            {blastRadius(input, v).map((r) => (
              <li key={r.t} className="flex gap-2">
                <span
                  className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${r.bad ? 'bg-ember' : 'bg-faint'}`}
                  aria-hidden
                />
                {r.t}
              </li>
            ))}
          </ul>
          <div className="mt-auto border-t hairline pt-3">
            <p className="text-[12.5px] text-dim">Blast radius: every token the agent's own key can sign for.</p>
            {drains.length > 0 && (
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-dim">
                Drained in the chain {CHAIN_ID} before-run:
                {drains.map((d) => (
                  <TxLink key={d.txHash} hash={d.txHash} />
                ))}
              </p>
            )}
          </div>
        </div>
      )}
      {kerb && (
        <div className="mx-5 mb-5 flex flex-1 flex-col rounded-[16px] bg-[#f6f7f9] px-4 py-3.5 ring-1 ring-line">
          <p className="micro">what kerb kept</p>
          <ul className="mt-2 space-y-1.5 text-[13.5px] leading-snug text-body">
            <li className="flex gap-2">
              <span
                className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${v.status === 'SETTLED' ? 'bg-teal' : 'bg-ember'}`}
                aria-hidden
              />
              <span>
                <span className="font-medium text-ink">{resultOf(v).label}.</span> {resultOf(v).d}
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden />
              <span>The agent got only a status{v.txSent ? ' and a tx hash' : ''}: no cap, no budget, no reason.</span>
            </li>
            <li className="flex gap-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-teal" aria-hidden />
              <span>
                Caps stayed on chain as <Cipher>euint64</Cipher>; the agent key can only call{' '}
                <Mono>KerbVault.spend</Mono>.
              </span>
            </li>
          </ul>
          <p className="mt-auto border-t hairline pt-3 text-[12.5px] text-dim">
            Policy changes and unfreezing need the owner's Passkey, verified on chain via RIP-7212 (<Mono>0x100</Mono>).
          </p>
        </div>
      )}
    </section>
  );
}

function maskDetail(s: Step, agent: boolean | undefined) {
  if (!agent) return s.detail;
  if (s.layer === 'fhe') return 'Computed under FHE on ciphertext handles. The agent cannot read this result.';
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
      <span className="micro block truncate">{label}</span>
      <span className="mt-1 block h-[18px] text-[11.5px] leading-[18px]">
        {enc ? <Cipher>euint64</Cipher> : <span className="text-faint">plaintext request</span>}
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
