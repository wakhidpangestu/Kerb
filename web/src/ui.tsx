import { Check, Copy, ExternalLink, X } from './icons.tsx';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import { scanAddr, scanTx, short } from './data.ts';

// --- path router: /overview, /playground[/preset], /proofs[/txHash], /docs[/section]
export type Page = 'overview' | 'playground' | 'proofs' | 'docs';
export type Route = { page: Page; sub?: string };
const PAGES: readonly Page[] = ['overview', 'playground', 'proofs', 'docs'];

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function parse(pathname: string): Route {
  const [p, sub] = pathname.replace(/^\/+/, '').split('/');
  const page = PAGES.includes(p as Page) ? (p as Page) : 'overview';
  return sub ? { page, sub: safeDecode(sub) } : { page };
}

export function useRoute(): Route {
  const [r, setR] = useState(() => parse(window.location.pathname));
  useEffect(() => {
    let prev = parse(window.location.pathname).page;
    const on = () => {
      const next = parse(window.location.pathname);
      setR(next);
      // only reset scroll when the page itself changes, not when a drawer or preset opens
      if (next.page !== prev) window.scrollTo({ top: 0, behavior: 'instant' });
      prev = next.page;
    };
    // back and forward, plus our own pushState below
    window.addEventListener('popstate', on);
    // in-app links are plain <a href="/page">; keep them inside the app (no reload) unless a modifier key is held
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || a.target || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || !PAGES.includes(url.pathname.split('/')[1] as Page)) return;
      e.preventDefault();
      go(
        url.pathname.split('/')[1] as Page,
        url.pathname.split('/')[2] && safeDecode(url.pathname.split('/')[2]),
      );
    };
    document.addEventListener('click', click);
    return () => {
      window.removeEventListener('popstate', on);
      document.removeEventListener('click', click);
    };
  }, []);
  return r;
}

export const href = (page: Page, sub?: string) => `/${page}${sub ? `/${encodeURIComponent(sub)}` : ''}`;
export const go = (page: Page, sub?: string) => {
  window.history.pushState({}, '', href(page, sub));
  window.dispatchEvent(new PopStateEvent('popstate'));
};

export const useReducedMotion = () => {
  const [r, setR] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return r;
};

// --- clipboard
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

/** Copy control whose icon morphs into a check. `tone` picks light or obsidian context. */
export function CopyButton({
  text,
  label = 'Copy',
  tone = 'light',
  iconOnly,
  className = '',
}: {
  text: string;
  label?: string;
  tone?: 'light' | 'dark';
  iconOnly?: boolean;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(t.current), []);
  return (
    <button
      type="button"
      aria-label={done ? 'Copied' : `${label} ${text.length > 48 ? short(text, 6) : text}`}
      onClick={async (e) => {
        e.stopPropagation();
        if (await writeClipboard(text)) {
          setDone(true);
          window.clearTimeout(t.current);
          t.current = window.setTimeout(() => setDone(false), 1300);
        }
      }}
      className={`relative inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[8px] px-2 text-[12px] font-medium transition-colors duration-150 ${
        tone === 'dark'
          ? 'text-white/60 hover:bg-white/10 hover:text-white'
          : 'text-dim hover:bg-black/[0.05] hover:text-ink'
      } ${className}`}
    >
      <span className="relative inline-grid h-3.5 w-3.5 place-items-center" aria-hidden>
        <Copy
          size={13}
          className={`absolute transition-all duration-200 ease-[var(--ease-machined)] ${done ? 'scale-50 opacity-0' : 'scale-100 opacity-100'}`}
        />
        <Check
          size={14}
          strokeWidth={2.5}
          className={`absolute transition-all duration-200 ease-[var(--ease-machined)] ${done ? 'scale-100 opacity-100' : 'scale-50 opacity-0'} ${tone === 'dark' ? 'text-[#7fd6c6]' : 'text-teal'}`}
        />
      </span>
      {!iconOnly && <span className="tabular">{done ? 'Copied' : label}</span>}
    </button>
  );
}

/** Machined obsidian code block with a filename/language header. */
export function CodeBlock({ code, file, lang = 'bash' }: { code: string; file?: string; lang?: string }) {
  return (
    <figure className="obsidian my-5 overflow-hidden rounded-[14px]">
      <figcaption className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.03] px-4 py-1.5">
        <span className="flex items-center gap-2 font-mono text-[12px] text-white/55">
          <span className="flex gap-1" aria-hidden>
            <span className="h-2 w-2 rounded-full bg-white/15" />
            <span className="h-2 w-2 rounded-full bg-white/15" />
            <span className="h-2 w-2 rounded-full bg-white/15" />
          </span>
          {file ?? lang}
        </span>
        <CopyButton text={code} tone="dark" />
      </figcaption>
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-[13px] leading-[1.75]">
        <code>
          {code.split('\n').map((line, i) => (
            <span key={i} className="block">
              <CodeLine line={line} lang={lang} />
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}

/** Minimal, deterministic highlighting: comments dim, command head bright, flags/strings tinted. */
function CodeLine({ line, lang }: { line: string; lang: string }) {
  if (lang === 'json' || lang === 'solidity') {
    const parts = line.split(/("(?:[^"\\]|\\.)*"|\/\/.*$)/);
    return (
      <>
        {parts.map((p, i) =>
          p.startsWith('//') ? (
            <span key={i} className="text-white/35">
              {p}
            </span>
          ) : p.startsWith('"') ? (
            <span key={i} className="text-[#b9c3e6]">
              {p}
            </span>
          ) : (
            <span key={i} className="text-white/85">
              {p}
            </span>
          ),
        )}
      </>
    );
  }
  const hash = line.indexOf('#');
  const cmd = hash >= 0 ? line.slice(0, hash) : line;
  const comment = hash >= 0 ? line.slice(hash) : '';
  const [head, ...rest] = cmd.split(/(\s+)/);
  return (
    <>
      <span className="text-white">{head}</span>
      {rest.map((t, i) => (
        <span
          key={i}
          className={t.startsWith('-') ? 'text-[#b9c3e6]' : t.startsWith('"') ? 'text-[#d9c9a3]' : 'text-white/80'}
        >
          {t}
        </span>
      ))}
      {comment && <span className="text-white/35">{comment}</span>}
    </>
  );
}

// --- brand: the Kerb claw mark on a transparent background (web/public/kerb-mark-*.png) + wordmark
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <img
        src="/kerb-mark-64.png"
        srcSet="/kerb-mark-64.png 1x, /kerb-mark-128.png 2x, /kerb-mark-256.png 4x"
        width={size}
        height={size}
        alt=""
        decoding="async"
        className="shrink-0"
      />
      <span className="block translate-y-px text-[17px] font-semibold leading-none tracking-[-0.03em] text-ink">
        Kerb
      </span>
    </span>
  );
}

// --- status: thin dot + label. One per row.
export type Status = 'allowed' | 'blocked' | 'neutral' | 'live' | 'roadmap' | 'cipher';
const DOT: Record<Status, string> = {
  allowed: 'bg-teal',
  live: 'bg-teal',
  blocked: 'bg-ember',
  neutral: 'bg-faint',
  roadmap: 'border border-faint bg-transparent',
  cipher: 'bg-cipher',
};
const TXT: Record<Status, string> = {
  allowed: 'text-teal',
  live: 'text-teal',
  blocked: 'text-ember',
  neutral: 'text-dim',
  roadmap: 'text-dim',
  cipher: 'text-cipher',
};
export function StatusDot({
  status,
  children,
  className = '',
}: {
  status: Status;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2 text-[13px] font-medium ${TXT[status]} ${className}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[status]}`} aria-hidden />
      {children}
    </span>
  );
}

const CHIP: Record<Status, string> = {
  allowed: 'bg-teal-soft text-teal',
  live: 'bg-teal-soft text-teal',
  blocked: 'bg-ember-soft text-ember',
  neutral: 'bg-black/[0.05] text-dim',
  roadmap: 'bg-black/[0.04] text-dim',
  cipher: 'bg-cipher-soft text-cipher',
};
/** Tinted status pill for tables and dense lists. */
export function StatusChip({ status, children }: { status: Status; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium ${CHIP[status]}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[status]}`} aria-hidden />
      {children}
    </span>
  );
}

export const Cipher = ({ children }: { children: ReactNode }) => (
  <code className="cipher text-[0.9em]">{children}</code>
);
export const Mono = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <code className={`font-mono text-[0.9em] text-ink ${className}`}>{children}</code>
);

export function TxLink({ hash, label, className = '' }: { hash: string; label?: string; className?: string }) {
  return (
    <a
      href={scanTx(hash)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`tabular relative inline-flex items-center gap-1 font-mono text-[13px] text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink ${className}`}
    >
      {label ?? short(hash)}
      <ExternalLink size={11} className="text-dim" aria-hidden />
      <span className="sr-only">(BscScan, opens in a new tab)</span>
    </a>
  );
}

export function AddrLink({ address, chars = 6 }: { address: string; chars?: number }) {
  return (
    <a
      href={scanAddr(address) + '#code'}
      target="_blank"
      rel="noopener noreferrer"
      className="tabular inline-flex items-center gap-1 font-mono text-[13px] text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink"
    >
      {short(address, chars)}
      <ExternalLink size={11} className="text-dim" aria-hidden />
      <span className="sr-only">(BscScan, opens in a new tab)</span>
    </a>
  );
}

/**
 * Segmented control with a sliding glass indicator. Works as tabs (role=tablist) or radios.
 * The indicator is measured from the active button so labels of any width line up.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  items,
  label,
  role = 'tablist',
  size = 'md',
  className = '',
}: {
  value: T;
  onChange: (v: T) => void;
  items: { key: T; label: ReactNode }[];
  label: string;
  role?: 'tablist' | 'radiogroup';
  size?: 'sm' | 'md';
  className?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  const measure = useCallback(() => {
    const el = wrap.current?.querySelector<HTMLElement>('[data-active="true"]');
    setBox(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    const w = wrap.current;
    if (el && w && w.scrollWidth > w.clientWidth) {
      const left = el.offsetLeft - (w.clientWidth - el.offsetWidth) / 2;
      w.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
    }
  }, []);
  useLayoutEffect(measure, [value, measure, items.length]);
  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(measure);
    ro.observe(wrap.current);
    document.fonts?.ready.then(measure).catch(() => undefined);
    return () => ro.disconnect();
  }, [measure]);
  const onKey = (e: React.KeyboardEvent) => {
    const i = items.findIndex((x) => x.key === value);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : -99;
    if (n === -99) return;
    e.preventDefault();
    const next = items[(n + items.length) % items.length]!;
    onChange(next.key);
    wrap.current?.querySelector<HTMLElement>(`[data-key="${next.key}"]`)?.focus();
  };
  const pad = size === 'sm' ? 'px-3.5 py-1.5 text-[13px]' : 'px-4 py-2 text-[14px]';
  return (
    <div
      ref={wrap}
      role={role}
      aria-label={label}
      onKeyDown={onKey}
      className={`relative inline-flex max-w-full overflow-x-auto rounded-full bg-white p-1 shadow-[0_0_0_1px_var(--color-line),0_1px_2px_rgb(12_14_18/0.05)] ${className}`}
    >
      {box && (
        <span
          aria-hidden
          className="absolute bottom-1 top-1 rounded-full bg-obsidian transition-[transform,width] duration-300 ease-[var(--ease-machined)]"
          style={{ transform: `translateX(${box.x - 4}px)`, width: box.w, left: 4 }}
        />
      )}
      {items.map((it) => {
        const active = it.key === value;
        return (
          <button
            key={it.key}
            type="button"
            data-key={it.key}
            data-active={active}
            role={role === 'tablist' ? 'tab' : 'radio'}
            aria-selected={role === 'tablist' ? active : undefined}
            aria-checked={role === 'radiogroup' ? active : undefined}
            tabIndex={active || (!items.some((x) => x.key === value) && it === items[0]) ? 0 : -1}
            onClick={() => onChange(it.key)}
            className={`relative z-[1] shrink-0 cursor-pointer whitespace-nowrap rounded-full font-medium transition-colors duration-300 ${pad} ${
              active ? 'text-white [&_*]:!text-white/60' : 'text-dim hover:text-ink'
            }`}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** Right slide-over drawer. Esc and backdrop close it; focus moves in and returns on close. */
export function Drawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    back.current = document.activeElement;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('a[href],button,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0]!;
        const last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      (back.current as HTMLElement | null)?.focus?.();
    };
  }, [open, onClose]);
  return createPortal(
    <div className={`fixed inset-0 z-50 overflow-hidden ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
      <div
        className={`absolute inset-0 bg-[rgb(20_23_30/0.22)] backdrop-blur-[2px] transition-opacity duration-300 ease-[var(--ease-machined)] ${open ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`glass-strong absolute bottom-2 right-2 top-2 flex w-[min(460px,calc(100vw-16px))] flex-col overflow-hidden rounded-[18px] outline-none transition-transform duration-[380ms] ease-[var(--ease-machined)] ${
          open ? 'translate-x-0' : 'translate-x-[calc(100%+16px)]'
        }`}
      >
        <div className="flex items-center justify-between border-b hairline px-5 py-3.5">
          <span className="micro">{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-[8px] text-dim hover:bg-black/[0.05] hover:text-ink"
            aria-label="Close inspector"
          >
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** A label/value row on a hairline, for spec sheets and the inspector. */
export function Spec({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] items-baseline gap-4 border-b hairline py-2.5 last:border-b-0">
      <dt className="micro">{k}</dt>
      <dd className="min-w-0 text-[14px] text-ink">{children}</dd>
    </div>
  );
}

/** A heading line split into words; each word gets --i so CSS can stagger the blur-in (see [data-words]). */
export function Line({ text, start = 0, className }: { text: string; start?: number; className?: string }) {
  return (
    <span className={className}>
      {text.split(' ').map((w, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="w" style={{ '--i': start + i } as CSSProperties}>
            {w}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
