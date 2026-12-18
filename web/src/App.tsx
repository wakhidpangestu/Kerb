import { Search } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { CommandPalette } from './CommandPalette.tsx';
import { CHAIN_ID, meta } from './data.ts';
import Docs from './pages/Docs.tsx';
import Overview from './pages/Overview.tsx';
import Playground from './pages/Playground.tsx';
import Proofs from './pages/Proofs.tsx';
import { Logo, href, useRoute, type Page } from './ui.tsx';

const NAV: { page: Page; label: string }[] = [
  { page: 'overview', label: 'Overview' },
  { page: 'playground', label: 'Playground' },
  { page: 'proofs', label: 'Proofs' },
  { page: 'docs', label: 'Docs' },
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export default function App() {
  const route = useRoute();
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  const close = useCallback(() => setPalette(false), []);

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[70] focus:rounded-[10px] focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <Navbar current={route.page} onSearch={() => setPalette(true)} />
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-24 pt-[9.5rem] outline-none sm:px-8 md:pt-28"
      >
        <div key={route.page} className="enter">
          {route.page === 'overview' && <Overview />}
          {route.page === 'playground' && <Playground preset={route.sub} />}
          {route.page === 'proofs' && <Proofs focus={route.sub} />}
          {route.page === 'docs' && <Docs section={route.sub} />}
        </div>
      </main>
      <Footer />
      <CommandPalette open={palette} onClose={close} />
    </div>
  );
}

function Navbar({ current, onSearch }: { current: Page; onSearch: () => void }) {
  const ul = useRef<HTMLUListElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);
  const measure = useCallback(() => {
    const el = ul.current?.querySelector<HTMLElement>(`[data-page="${current}"]`);
    if (el) setBox({ x: el.offsetLeft, w: el.offsetWidth });
  }, [current]);
  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    document.fonts?.ready.then(measure).catch(() => undefined);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return (
    <header className="fixed inset-x-0 top-3 z-40 px-3 sm:top-4 sm:px-6">
      <nav
        aria-label="Main"
        className="glass-strong mx-auto flex h-14 max-w-[1320px] items-center gap-2 rounded-[16px] pl-4 pr-2 sm:pl-5"
      >
        <a href={href('overview')} aria-label="Kerb, overview" className="mr-auto shrink-0 rounded-[8px] sm:mr-4">
          <Logo />
        </a>
        <ul ref={ul} className="relative hidden items-center rounded-[11px] bg-black/[0.045] p-1 md:flex">
          {box && (
            <li
              aria-hidden
              className="pointer-events-none absolute bottom-1 top-1 rounded-[8px] bg-white shadow-[inset_0_1px_0_rgb(255_255_255),0_1px_2px_rgb(12_14_18/0.12),0_4px_12px_-6px_rgb(12_14_18/0.3)] transition-[transform,width] duration-300 ease-[var(--ease-machined)]"
              style={{ left: 0, width: box.w, transform: `translateX(${box.x}px)` }}
            />
          )}
          {NAV.map((n) => (
            <li key={n.page}>
              <a
                data-page={n.page}
                href={href(n.page)}
                aria-current={current === n.page ? 'page' : undefined}
                className={`relative z-[1] block rounded-[8px] px-4 py-1.5 text-[14px] font-medium transition-colors duration-200 ${current === n.page ? 'text-ink' : 'text-dim hover:text-ink'}`}
              >
                {n.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="ml-auto flex items-center gap-1.5">
          <span
            className="hidden items-center gap-2 px-2 font-mono text-[12px] text-dim lg:inline-flex"
            title="Proof data from BSC Testnet"
          >
            <span className="relative grid h-2 w-2 place-items-center" aria-hidden>
              <span className="absolute h-2 w-2 rounded-full bg-teal/30" />
              <span className="h-1.5 w-1.5 rounded-full bg-teal" />
            </span>
            chain {CHAIN_ID}
          </span>
          <button
            type="button"
            onClick={onSearch}
            className="btn-glass inline-flex h-9 cursor-pointer items-center gap-2 rounded-[10px] px-3 text-[13px] text-dim"
            aria-label="Open quick jump"
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Search size={14} aria-hidden />
            <span className="hidden sm:inline">Jump to…</span>
            <kbd className="hidden font-mono text-[11px] text-faint sm:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
        </div>
      </nav>
      <MobileTabs current={current} />
    </header>
  );
}

/** Below md the four routes become a glass tab strip under the bar: always visible, no hidden menu. */
function MobileTabs({ current }: { current: Page }) {
  return (
    <ul className="glass-strong mx-auto mt-2 grid max-w-[1320px] grid-cols-4 gap-1 rounded-[14px] p-1 md:hidden">
      {NAV.map((n) => (
        <li key={n.page}>
          <a
            href={href(n.page)}
            aria-current={current === n.page ? 'page' : undefined}
            className={`block rounded-[10px] py-2 text-center text-[13px] font-medium transition-colors duration-200 ${current === n.page ? 'bg-white text-ink shadow-[0_1px_2px_rgb(12_14_18/0.12)]' : 'text-dim'}`}
          >
            {n.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Footer() {
  return (
    <footer className="border-t hairline">
      <div className="mx-auto grid max-w-[1320px] gap-3 px-4 py-8 text-[13px] text-dim sm:px-8 md:grid-cols-[auto_1fr_auto] md:items-center md:gap-8">
        <Logo />
        <p className="max-w-[70ch]">
          Read-only portal. Every address, transaction and metric is read at build time from{' '}
          <span className="font-mono text-ink">deployments/</span> and{' '}
          <span className="font-mono text-ink">docs/TESTNET_BENCHMARKS.md</span>. No wallet, no keys, no transactions
          from this page.
        </p>
        <p className="tabular font-mono text-[12px]">proof run {meta.startedAt.slice(0, 10)}</p>
      </div>
    </footer>
  );
}
