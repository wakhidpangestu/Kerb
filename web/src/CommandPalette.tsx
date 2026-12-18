import { ArrowRight, BookOpen, Boxes, CornerDownLeft, FlaskConical, Receipt, Search } from 'lucide-react';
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
    icon: <ArrowRight size={15} />,
    run: () => go(p),
    keywords: `${t} ${h}`,
  }));

  const docs: Item[] = DOC_INDEX.map((d) => ({
    id: `doc:${d.id}`,
    group: 'Docs',
    title: d.title,
    hint: d.summary,
    icon: <BookOpen size={15} />,
    run: () => go('docs', d.id),
    keywords: `${d.title} ${d.summary} ${d.keywords}`,
  }));

  const cs: Item[] = contracts.map((c) => ({
    id: `contract:${c.name}`,
    group: 'Contracts',
    title: c.name,
    hint: short(c.address, 6),
    icon: <Boxes size={15} />,
    run: () => go('proofs', `contract-${c.name}`),
    keywords: `${c.name} ${c.address}`,
  }));

  const ps: Item[] = (Object.keys(presets) as PresetKey[]).map((k) => ({
    id: `preset:${k}`,
    group: 'Playground scenarios',
    title: presets[k].label,
    hint: presets[k].blurb,
    icon: <FlaskConical size={15} />,
    run: () => go('playground', k),
    keywords: `${presets[k].label} ${presets[k].blurb} attack`,
  }));

  const txs: Item[] = ledger.map((r) => ({
    id: `tx:${r.txHash}`,
    group: 'Chain 97 transactions',
    title: r.label,
    hint: short(r.txHash),
    icon: <Receipt size={15} />,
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
      <div className="enter absolute inset-0 bg-[rgb(20_23_30/0.28)] backdrop-blur-[3px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick jump"
        className="glass-strong enter relative w-full max-w-[620px] overflow-hidden rounded-[18px]"
      >
        <div className="flex items-center gap-3 border-b hairline px-4">
          <Search size={17} className="text-dim" aria-hidden />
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
            placeholder="Jump to a doc, contract, scenario or transaction"
            aria-label="Search"
            aria-controls="palette-list"
            aria-activedescendant={results[sel] ? `pal-${sel}` : undefined}
            role="combobox"
            aria-expanded="true"
            className="h-14 w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
          />
          <kbd className="micro rounded-[6px] px-1.5 py-0.5 ring-1 ring-line-strong">Esc</kbd>
        </div>
        <ul
          id="palette-list"
          ref={list}
          role="listbox"
          aria-label="Results"
          className="max-h-[52vh] overflow-y-auto p-2"
        >
          {results.length === 0 && (
            <li className="px-3 py-8 text-center text-[14px] text-dim">
              No match. Try a contract name, “injection” or a tx hash prefix.
            </li>
          )}
          {results.map((it, idx) => {
            const head = it.group !== lastGroup;
            lastGroup = it.group;
            return (
              <li key={it.id} role="none">
                {head && <p className="micro px-3 pb-1.5 pt-3">{it.group}</p>}
                <div
                  id={`pal-${idx}`}
                  role="option"
                  aria-selected={idx === sel}
                  data-idx={idx}
                  onMouseMove={() => setSel(idx)}
                  onClick={() => run(it)}
                  className={`flex cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 ${idx === sel ? 'bg-obsidian text-white' : 'text-ink'}`}
                >
                  <span className={idx === sel ? 'text-white/70' : 'text-dim'} aria-hidden>
                    {it.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{it.title}</span>
                    <span className={`block truncate text-[12.5px] ${idx === sel ? 'text-white/60' : 'text-dim'}`}>
                      {it.hint}
                    </span>
                  </span>
                  {idx === sel && <CornerDownLeft size={14} className="text-white/60" aria-hidden />}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center justify-between border-t hairline px-4 py-2 text-[12px] text-dim">
          <span>↑ ↓ to move · Enter to open</span>
          <span>Client-side only</span>
        </div>
      </div>
    </div>
  );
}
