import { Menu, Search, X } from './icons.tsx';
import { BrandIcon } from './logos.tsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { CommandPalette } from './CommandPalette.tsx';
import { CHAIN_ID, contracts, meta, scanAddr } from './data.ts';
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
        className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-16 pt-28 outline-none sm:px-8"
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
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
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
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => setOpen(false), [current]);

  return (
    <header className="fixed inset-x-0 top-3 z-40 px-3 sm:top-4 sm:px-6">
      <nav
        aria-label="Main"
        className={`mx-auto flex h-14 items-center gap-2 rounded-full pl-4 pr-2 transition-[max-width,background-color,box-shadow] duration-500 ease-[var(--ease-machined)] sm:pl-5 ${
          scrolled || open ? 'glass-strong max-w-[920px]' : 'max-w-[1180px] bg-transparent'
        }`}
      >
        <a href={href('overview')} aria-label="Kerb, overview" className="mr-auto shrink-0 rounded-[8px] md:mr-0">
          <Logo />
        </a>
        <ul ref={ul} className="relative mx-auto hidden items-center rounded-full p-1 md:flex">
          {box && (
            <li
              aria-hidden
              className="pointer-events-none absolute bottom-1 top-1 rounded-full bg-obsidian transition-[transform,width] duration-300 ease-[var(--ease-machined)]"
              style={{ left: 0, width: box.w, transform: `translateX(${box.x}px)` }}
            />
          )}
          {NAV.map((n) => (
            <li key={n.page}>
              <a
                data-page={n.page}
                href={href(n.page)}
                aria-current={current === n.page ? 'page' : undefined}
                className={`relative z-[1] block rounded-full px-4 py-1.5 text-[14px] font-medium transition-colors duration-300 ${current === n.page ? 'text-white' : 'text-dim hover:text-ink'}`}
              >
                {n.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSearch}
            className="inline-grid h-10 w-10 cursor-pointer place-items-center rounded-full text-dim transition-colors hover:bg-black/[0.05] hover:text-ink"
            aria-label="Search"
            title={isMac ? 'Search (⌘K)' : 'Search (Ctrl K)'}
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Search size={17} aria-hidden />
          </button>
          <a
            href={href('docs', 'quickstart')}
            className="hidden h-10 items-center rounded-full bg-ink px-5 text-[14px] font-medium text-white transition-colors hover:bg-[#2a2e37] sm:inline-flex"
          >
            Get started
          </a>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? 'Close menu' : 'Open menu'}
            className="btn-glass inline-grid h-10 w-10 cursor-pointer place-items-center rounded-full md:hidden"
          >
            {open ? <X size={17} aria-hidden /> : <Menu size={17} aria-hidden />}
          </button>
        </div>
      </nav>
      {open && (
        <div id="mobile-menu" className="glass-strong enter mx-auto mt-2 max-w-[920px] rounded-[24px] p-2 md:hidden">
          <ul className="grid gap-1">
            {NAV.map((n) => (
              <li key={n.page}>
                <a
                  href={href(n.page)}
                  aria-current={current === n.page ? 'page' : undefined}
                  className={`block rounded-[16px] px-4 py-3 text-[16px] font-medium ${current === n.page ? 'bg-obsidian text-white' : 'text-ink'}`}
                >
                  {n.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="mt-10 border-t hairline">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-4 py-8 sm:px-8 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center">
        <a
          href={href('overview')}
          aria-label="Kerb, overview"
          className="self-start justify-self-start rounded-[8px] md:self-auto"
        >
          <Logo />
        </a>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-7 gap-y-2 text-[14px] text-dim">
            {NAV.map((n) => (
              <li key={n.page}>
                <a href={href(n.page)} className="transition-colors hover:text-ink">
                  {n.label}
                </a>
              </li>
            ))}
            <li>
              <a
                href={scanAddr(contracts[0]!.address)}
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-ink"
              >
                BscScan
              </a>
            </li>
            <li>
              <a
                href="https://x.com/KerbSec"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Kerb on X (@KerbSec)"
                className="inline-flex items-center gap-1.5 transition-colors hover:text-ink"
              >
                <BrandIcon name="x" size={13} />
                @KerbSec
              </a>
            </li>
          </ul>
        </nav>
        <p className="text-[13px] text-faint md:justify-self-end">
          © {new Date(meta.startedAt).getFullYear()} Kerb · BNB Chain testnet {CHAIN_ID}
        </p>
      </div>
    </footer>
  );
}
