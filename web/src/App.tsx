import { Menu, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { CHAIN_ID, meta } from './data.ts';
import Docs from './pages/Docs.tsx';
import Overview from './pages/Overview.tsx';
import Playground from './pages/Playground.tsx';
import Proofs from './pages/Proofs.tsx';
import { Logo, href, useRoute, type Route } from './ui.tsx';

const NAV: { page: Route['page']; label: string }[] = [
  { page: 'overview', label: 'Overview' },
  { page: 'playground', label: 'Playground' },
  { page: 'proofs', label: 'Proofs' },
  { page: 'docs', label: 'Docs' },
];

export default function App() {
  const route = useRoute();
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <Navbar current={route.page} />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <div key={route.page} className="rise">
          {route.page === 'overview' && <Overview />}
          {route.page === 'playground' && <Playground />}
          {route.page === 'proofs' && <Proofs />}
          {route.page === 'docs' && <Docs section={route.sub} />}
        </div>
      </main>
      <Footer />
    </div>
  );
}

function Navbar({ current }: { current: Route['page'] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [current]);
  return (
    <header className="glass-bar sticky top-0 z-40">
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <a href={href('overview')} aria-label="Kerb home" onClick={() => setOpen(false)}>
          <Logo />
        </a>
        <ul className="hidden items-center gap-1 md:flex">
          {NAV.map((n) => (
            <li key={n.page}>
              <a
                href={href(n.page)}
                aria-current={current === n.page ? 'page' : undefined}
                className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${current === n.page ? 'bg-white text-ink shadow-sm' : 'text-body hover:bg-white/60 hover:text-ink'}`}
              >
                {n.label}
              </a>
            </li>
          ))}
        </ul>
        <div className="hidden items-center gap-2 md:flex">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-medium text-body ring-1 ring-black/10">
            <span className="h-1.5 w-1.5 rounded-full bg-steel" aria-hidden />
            BSC Testnet · chain {CHAIN_ID}
          </span>
        </div>
        <button
          type="button"
          className="rounded-lg p-2 text-ink md:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </nav>
      {open && (
        <ul className="border-t hairline px-4 pb-4 pt-2 md:hidden">
          {NAV.map((n) => (
            <li key={n.page}>
              <a
                href={href(n.page)}
                onClick={() => setOpen(false)}
                aria-current={current === n.page ? 'page' : undefined}
                className={`block rounded-lg px-3 py-2.5 text-[15px] font-medium ${current === n.page ? 'bg-white text-ink' : 'text-body'}`}
              >
                {n.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t hairline">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-dim sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          Read-only portal. Every address, tx and metric comes from{' '}
          <span className="font-mono text-[13px]">deployments/</span> and{' '}
          <span className="font-mono text-[13px]">docs/TESTNET_BENCHMARKS.md</span>. Proof run started{' '}
          {meta.startedAt.slice(0, 10)}.
        </p>
        <p className="inline-flex items-center gap-1.5">
          <ShieldCheck size={14} aria-hidden /> No wallet, no keys, no transactions from this page.
        </p>
      </div>
    </footer>
  );
}
