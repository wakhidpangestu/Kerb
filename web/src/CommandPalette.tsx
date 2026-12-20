import { BookOpen, CornerDownLeft, FlaskConical, Lock, Receipt, Search, Server, X } from './icons.tsx';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { contracts, ledger, short } from './data.ts';
import { DOC_INDEX } from './pages/Docs.tsx';
import { presets, type PresetKey } from './sim.ts';
import { go, type Page } from './ui.tsx';

type Item = {
  id: string;
  group: string;
  title: string;
  hint: string;
  icon: ReactNode;
  run: () => void;
  keywords: string;
};

const PAGE_ICON: Record<Page, ReactNode> = {
  overview: <Lock size={17} />,
  playground: <FlaskConical size={17} />,
  proofs: <Receipt size={17} />,
  docs: <BookOpen size={17} />,
};

function buildItems(): Item[] {
  const pages: Item[] = (
    [
      ['overview', 'Overview', 'What Kerb is, proof numbers, live vs roadmap'],
      ['playground', 'Playground', 'Run an attack against the local rule model'],
      ['proofs', 'Proofs', 'Contracts and every chain 97 transaction'],
      ['docs', 'Docs', 'Setup, MCP tools, contracts, security'],
    ] as [Page, string, string][]
  ).map(([p, t, h]) => ({
    id: `page:${p}`,
    group: 'Pages',
    title: t,
    hint: h,
    icon: PAGE_ICON[p],
    run: () => go(p),
    keywords: `${t} ${h}`,
  }));

  const docs: Item[] = DOC_INDEX.map((d) => ({
    id: `doc:${d.id}`,
    group: 'Docs',
    title: d.title,
    hint: d.summary,
    icon: <BookOpen size={17} />,
    run: () => go('docs', d.id),
    keywords: `${d.title} ${d.summary} ${d.keywords}`,
  }));

  const cs: Item[] = contracts.map((c) => ({
    id: `contract:${c.name}`,
    group: 'Contracts',
    title: c.name,
    hint: short(c.address, 6),
    icon: <Server size={17} />,
    run: () => go('proofs', `contract-${c.name}`),
    keywords: `${c.name} ${c.address}`,
  }));

  const ps: Item[] = (Object.keys(presets) as PresetKey[]).map((k) => ({
    id: `preset:${k}`,
    group: 'Playground scenarios',
    title: presets[k].label,
    hint: presets[k].blurb,
    icon: <FlaskConical size={17} />,
    run: () => go('playground', k),
    keywords: `${presets[k].label} ${presets[k].blurb} attack`,
  }));

  const txs: Item[] = ledger.map((r) => ({
    id: `tx:${r.txHash}`,
    group: 'Chain 97 transactions',
    title: r.label,
    hint: short(r.txHash),
    icon: <Receipt size={17} />,
    run: () => go('proofs', r.txHash),
    keywords: `${r.label} ${r.txHash} ${r.outcome ?? ''} ${r.side}`,
  }));

  return [...pages, ...docs, ...ps, ...cs, ...txs];
}

const score = (it: Item, q: string) => {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${it.title} ${it.keywords}`.toLowerCase();
  let s = 0;
  for (const t of terms) {
    if (!hay.includes(t)) return -1;
    s += it.title.toLowerCase().startsWith(t) ? 3 : it.title.toLowerCase().includes(t) ? 2 : 1;
  }
  return s;
};

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = useMemo(buildItems, []);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    if (!q.trim()) return items.filter((i) => i.group !== 'Chain 97 transactions').slice(0, 14);
    return items
      .map((i) => ({ i, s: score(i, q) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 24)
      .map((x) => x.i);
  }, [items, q]);

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  if (!open) return null;

  const run = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    it.run();
  };

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-3 pt-[12vh]" role="presentation">
      <div className="enter absolute inset-0 bg-[rgb(12_14_18/0.32)]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="enter relative w-full max-w-[600px] overflow-hidden rounded-[26px] bg-white shadow-[0_0_0_1px_rgb(12_14_18/0.06),0_30px_80px_-20px_rgb(12_14_18/0.45)]"
      >
        <div className="flex items-center gap-3 px-5 pt-5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-obsidian text-white">
            <Search size={18} aria-hidden />
          </span>
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, results.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(results[sel]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Search pages, docs, contracts, transactions"
            aria-label="Search"
            aria-controls="palette-list"
            aria-activedescendant={results[sel] ? `pal-${sel}` : undefined}
            role="combobox"
            aria-expanded="true"
            className="h-10 w-full bg-transparent text-[17px] tracking-[-0.01em] text-ink outline-none placeholder:text-faint no-ring"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full text-faint transition-colors hover:bg-black/[0.05] hover:text-ink"
          >
            <X size={17} aria-hidden />
          </button>
        </div>
        <ul
          id="palette-list"
          ref={list}
          role="listbox"
          aria-label="Results"
          className="thin-scroll mt-3 max-h-[52vh] overflow-y-auto px-3 pb-3"
        >
          {results.length === 0 && (
            <li className="px-3 py-10 text-center text-[14px] text-dim">
              Nothing found. Try a contract name or a tx hash.
            </li>
          )}
          {results.map((it, idx) => {
            const head = it.group !== lastGroup;
            lastGroup = it.group;
            const on = idx === sel;
            return (
              <li key={it.id} role="none">
                {head && <p className="px-3 pb-1.5 pt-4 text-[12.5px] font-medium text-faint">{it.group}</p>}
                <div
                  id={`pal-${idx}`}
                  role="option"
                  aria-selected={on}
                  data-idx={idx}
                  onMouseMove={() => setSel(idx)}
                  onClick={() => run(it)}
                  className={`flex cursor-pointer items-center gap-3 rounded-[16px] px-2.5 py-2 transition-colors duration-100 ${on ? 'bg-[#eef0f3]' : ''}`}
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-[12px] transition-colors duration-100 ${
                      on ? 'bg-obsidian text-white' : 'bg-black/[0.05] text-body'
                    }`}
                    aria-hidden
                  >
                    {it.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium text-ink">{it.title}</span>
                    <span className="block truncate text-[12.5px] text-dim">{it.hint}</span>
                  </span>
                  {on && <CornerDownLeft size={15} className="shrink-0 text-faint" aria-hidden />}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-line px-5 py-3 text-[12.5px] text-dim">
          <span className="flex items-center gap-1.5">
            <kbd className="rounded-[6px] bg-black/[0.05] px-1.5 py-0.5 font-sans text-[11.5px] text-body">↑↓</kbd>
            Move
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded-[6px] bg-black/[0.05] px-1.5 py-0.5 font-sans text-[11.5px] text-body">Enter</kbd>
            Open
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded-[6px] bg-black/[0.05] px-1.5 py-0.5 font-sans text-[11.5px] text-body">Esc</kbd>
            Close
          </span>
        </div>
      </div>
    </div>
  );
}
