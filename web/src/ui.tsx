import { Check, Copy, ExternalLink } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { scanAddr, scanTx, short } from './data.ts';

// --- hash router: #/overview, #/playground, #/proofs, #/docs/<section>
export type Route = { page: 'overview' | 'playground' | 'proofs' | 'docs'; sub?: string };
const PAGES = ['overview', 'playground', 'proofs', 'docs'] as const;

function parse(hash: string): Route {
  const [p, sub] = hash.replace(/^#\/?/, '').split('/');
  const page = (PAGES as readonly string[]).includes(p ?? '') ? (p as Route['page']) : 'overview';
  return sub ? { page, sub } : { page };
}

export function useRoute(): Route {
  const [r, setR] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => {
      setR(parse(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export const href = (page: Route['page'], sub?: string) => `#/${page}${sub ? `/${sub}` : ''}`;

// --- copy
async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function CopyButton({
  text,
  label = 'Copy',
  dark,
  className = '',
}: {
  text: string;
  label?: string;
  dark?: boolean;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      aria-label={`${label}: ${text.length > 60 ? text.slice(0, 60) + '…' : text}`}
      onClick={async () => {
        if (await writeClipboard(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        }
      }}
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition ${
        dark ? 'text-white/70 hover:bg-white/10 hover:text-white' : 'text-dim hover:bg-black/5 hover:text-ink'
      } ${className}`}
    >
      {done ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
      <span>{done ? 'Copied' : label}</span>
    </button>
  );
}

export function CodeBlock({ code, title }: { code: string; title?: string }) {
  return (
    <div className="overflow-hidden rounded-xl bg-code text-[13px] shadow-[0_12px_30px_-18px_rgb(13_17_23/0.6)]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-1.5">
        <span className="font-mono text-[11px] text-white/50">{title ?? 'bash'}</span>
        <CopyButton text={code} dark />
      </div>
      <pre className="overflow-x-auto px-4 py-3 font-mono leading-relaxed text-white/90">
        <code>{code}</code>
      </pre>
    </div>
  );
}

// --- logo: monochrome geometric mark (a kerb: two offset blocks with a step) + wordmark
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <rect x="1" y="1" width="30" height="30" rx="8" fill="#0d1117" />
        <path
          d="M9 8v16M9 16l9-8M13 13l10 11"
          stroke="#fff"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      <span className="text-lg font-semibold tracking-tight text-ink">Kerb</span>
    </span>
  );
}

// --- badges
type Tone = 'pass' | 'block' | 'pause' | 'danger' | 'neutral' | 'roadmap' | 'live';
const toneCls: Record<Tone, string> = {
  pass: 'bg-steel/10 text-steel ring-steel/25',
  live: 'bg-steel/10 text-steel ring-steel/25',
  block: 'bg-ember/10 text-ember ring-ember/25',
  danger: 'bg-ember/12 text-ember ring-ember/30',
  pause: 'bg-champ/10 text-champ ring-champ/25',
  neutral: 'bg-black/[0.04] text-body ring-black/10',
  roadmap: 'bg-transparent text-dim ring-black/15',
};
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset ${toneCls[tone]}`}
    >
      {children}
    </span>
  );
}

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a
      href={scanTx(hash)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 font-mono text-[13px] text-steel underline-offset-2 hover:underline"
    >
      {label ?? short(hash)}
      <ExternalLink size={12} aria-hidden />
    </a>
  );
}

export function AddrLink({ address }: { address: string }) {
  return (
    <a
      href={scanAddr(address) + '#code'}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 font-mono text-[13px] text-steel underline-offset-2 hover:underline"
    >
      {short(address, 6)}
      <ExternalLink size={12} aria-hidden />
    </a>
  );
}

export function SectionHead({ eyebrow, title, sub }: { eyebrow?: string; title: string; sub?: ReactNode }) {
  return (
    <div className="mb-6 max-w-3xl">
      {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-dim">{eyebrow}</p>}
      <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{title}</h2>
      {sub && <p className="mt-2 text-[15px] leading-relaxed text-body">{sub}</p>}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { key: T; label: string }[];
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-black/[0.05] p-1">
      {items.map((it) => (
        <button
          key={it.key}
          role="tab"
          aria-selected={value === it.key}
          type="button"
          onClick={() => onChange(it.key)}
          className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${value === it.key ? 'bg-white text-ink shadow-sm' : 'text-dim hover:text-ink'}`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}
