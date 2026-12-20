// Guards, spend flow, FAQ and closing call to action for the Overview page.
import {
  BookOpen,
  Bot,
  BotLine,
  Fingerprint,
  KeyRound,
  Lock,
  LockLine,
  Plus,
  Server,
  ServerLine,
  ShieldCheck,
  ShieldLine,
  Store,
  Zap,
} from '../icons.tsx';
import { Fragment, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { CHAIN_ID } from '../data.ts';
import { DotCorner } from '../halftone.tsx';
import { BrandIcon, GooseLogo, MetaMaskLogo, ZamaWordmark } from '../logos.tsx';
import { Cipher, Line, Mono, Segmented, href, useReducedMotion } from '../ui.tsx';
import { pinProgress } from '../motion.ts';

function Head({
  id,
  eyebrow,
  muted,
  title,
  children,
}: {
  id: string;
  eyebrow: string;
  muted: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto mb-9 flex max-w-[44rem] flex-col items-center text-center">
      <span className="eyebrow">{eyebrow}</span>
      <h2 id={id} data-words className="h-duo mt-5">
        <Line text={muted} className="muted" />
        <Line text={title} start={muted.split(' ').length} />
      </h2>
      {children && <p className="mt-5 max-w-[56ch] text-[15.5px] leading-relaxed text-dim">{children}</p>}
    </div>
  );
}

/* --- simple static charts for the guard cards, one accent hue --- */
const ACC = '#4a5684';

function Fill({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-f`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={ACC} stopOpacity="0.22" />
        <stop offset="1" stopColor={ACC} stopOpacity="0" />
      </linearGradient>
      <radialGradient id={`${id}-g`}>
        <stop offset="0" stopColor={ACC} stopOpacity="0.35" />
        <stop offset="1" stopColor={ACC} stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

function ArtUrl() {
  const id = useId();
  return (
    <svg viewBox="0 0 220 100" className="h-full w-full" aria-hidden>
      <Fill id={id} />
      <path d="M8 86 L70 36 H212 V100 H8Z" fill={`url(#${id}-f)`} />
      <path d="M8 86 L70 36 H212" fill="none" stroke={ACC} strokeWidth="2" strokeLinejoin="round" />
      <circle cx="70" cy="36" r="4" fill={ACC} />
      <circle cx="212" cy="36" r="4" fill={ACC} />
    </svg>
  );
}

function ArtPrice() {
  const id = useId();
  return (
    <svg viewBox="0 0 220 100" className="h-full w-full" aria-hidden>
      <Fill id={id} />
      <path d="M6 90 C70 90 86 86 100 52 C106 32 114 32 120 52 C134 86 150 90 214 90 V100 H6Z" fill={`url(#${id}-f)`} />
      <path
        d="M6 90 C70 90 86 86 100 52 C106 32 114 32 120 52 C134 86 150 90 214 90"
        fill="none"
        stroke={ACC}
        strokeWidth="2"
      />
      <circle cx="110" cy="36" r="14" fill={`url(#${id}-g)`} />
      <circle cx="110" cy="36" r="4.5" fill={ACC} />
    </svg>
  );
}

function ArtVendor() {
  const id = useId();
  return (
    <svg viewBox="0 0 220 100" className="h-full w-full" aria-hidden>
      <Fill id={id} />
      <path d="M8 92 C80 90 140 70 200 22 V100 H8Z" fill={`url(#${id}-f)`} />
      <path d="M8 92 C80 90 140 70 200 22" fill="none" stroke={ACC} strokeWidth="2" strokeLinecap="round" />
      <circle cx="200" cy="22" r="14" fill={`url(#${id}-g)`} />
      <circle cx="200" cy="22" r="5" fill="#fff" stroke={ACC} strokeWidth="2.5" />
    </svg>
  );
}

function ArtCaps() {
  const hs = [30, 42, 36, 50, 44, 58, 80];
  return (
    <svg viewBox="0 0 220 100" className="h-full w-full" aria-hidden>
      {hs.map((h, i) => (
        <rect
          key={i}
          x={14 + i * 29}
          y={96 - h}
          width="15"
          height={h}
          rx="4"
          fill={ACC}
          opacity={i === hs.length - 1 ? 1 : 0.16}
        />
      ))}
    </svg>
  );
}

type GuardSide = 'adapter' | 'chain';
const GUARDS: { side: GuardSide; sub: string; name: string; art: ReactNode; body: ReactNode }[] = [
  {
    side: 'adapter',
    sub: 'Before sending',
    name: 'Schema & URL guard',
    art: <ArtUrl />,
    body: 'Zod checks the tool input, then private hosts and redirects are refused.',
  },
  {
    side: 'adapter',
    sub: 'Before sending',
    name: 'Price guard',
    art: <ArtPrice />,
    body: (
      <>
        Price must stay under your <Mono>maxExpectedPrice</Mono>. The jump check runs only when{' '}
        <Mono>KERB_MAX_PRICE_JUMP_BPS</Mono> is set (sample config: 2500).
      </>
    ),
  },
  {
    side: 'chain',
    sub: 'On chain',
    name: 'SaltedVendorGate',
    art: <ArtVendor />,
    body: 'Only salted vendor commitments you approved can be paid. Unknown vendors stop earlier, in the adapter.',
  },
  {
    side: 'chain',
    sub: 'On chain',
    name: 'KerbVault FHE caps',
    art: <ArtCaps />,
    body: (
      <>
        Per-tx and daily caps compared as Zama <Cipher>euint64</Cipher> ciphertexts, live on chain {CHAIN_ID}.
      </>
    ),
  },
];

export function Guards() {
  const [side, setSide] = useState<'all' | GuardSide>('all');
  return (
    <section aria-labelledby="guards-h">
      <Head id="guards-h" eyebrow="Guards" muted="Four checks on every payment," title="in the order they run." />
      <div className="mb-8 flex justify-center">
        <Segmented
          label="Filter checks"
          role="radiogroup"
          value={side}
          onChange={setSide}
          items={[
            { key: 'all', label: 'All checks' },
            { key: 'adapter', label: 'Before sending' },
            { key: 'chain', label: 'On chain' },
          ]}
        />
      </div>
      <ol className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {GUARDS.map((g, i) => {
          const dim = side !== 'all' && side !== g.side;
          return (
            <li
              key={g.name}
              data-reveal
              style={{ '--d': `${i * 90}ms` } as CSSProperties}
              className={`card flex min-h-[21rem] flex-col rounded-[24px] p-5 transition-opacity duration-300 ${dim ? 'opacity-35' : ''}`}
            >
              <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-cipher-soft px-2.5 py-1 text-[12px] font-medium text-cipher">
                <span className="h-1.5 w-1.5 rotate-45 bg-cipher" aria-hidden />
                {g.side === 'adapter' ? 'Adapter' : 'Chain'}
              </span>
              <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.015em] text-ink">{g.name}</h3>
              <p className="mt-5 text-[13px] text-faint">{g.sub}</p>
              <p className="tabular text-[3.25rem] font-medium leading-none tracking-[-0.05em] text-ink">
                {String(i + 1).padStart(2, '0')}
              </p>
              <div className="mt-6 h-24">{g.art}</div>
              <p className="mt-auto pt-5 text-[14px] leading-relaxed text-dim">{g.body}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const STEPS: { icon: ReactNode; title: string; body: ReactNode; out: string }[] = [
  {
    icon: <BotLine size={24} aria-hidden />,
    title: 'Agent asks to pay',
    body: (
      <>
        Your agent calls <Mono>kerb_spend_b402</Mono>.
      </>
    ),
    out: 'MCP request',
  },
  {
    icon: <ServerLine size={24} aria-hidden />,
    title: 'Adapter checks and encrypts',
    body: 'Guards run, then the amount is encrypted.',
    out: 'One encrypted amount',
  },
  {
    icon: <LockLine size={24} aria-hidden />,
    title: 'Vault decides on chain',
    body: (
      <>
        <Mono>KerbVault</Mono> checks vendor and caps.
      </>
    ),
    out: 'Encrypted yes or no',
  },
  {
    icon: <ShieldLine size={24} aria-hidden />,
    title: 'Paid, or held for you',
    body: 'Within limits it settles. Otherwise it freezes and waits for you.',
    out: 'SETTLED or APPROVAL_NEEDED',
  },
];

export function Flow() {
  const outer = useRef<HTMLElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  // the content pins on screen while the scroll runs the line; each step lights once the scroll reaches it
  const [reachedCount, setReached] = useState(reduced ? STEPS.length : 0);
  useEffect(() => {
    const el = outer.current;
    const pin = inner.current;
    if (!el || !pin || reduced) {
      if (bar.current) bar.current.style.transform = 'scaleY(1)';
      return;
    }
    let raf = 0;
    let last = -1;
    const n = STEPS.length;
    const measure = () => {
      raf = 0;
      const p = pinProgress(el, pin);
      if (bar.current) bar.current.style.transform = `scaleY(${Math.min(1, p / 0.9).toFixed(4)})`;
      // step i is reached at p = i / (n - 1) * 0.9, so the line's tip lands on the last step at 0.9
      const count = Math.min(n, Math.floor((p * (n - 1)) / 0.9 + 1e-6) + 1);
      if (count !== last) {
        last = count;
        setReached(count);
      }
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, [reduced]);
  return (
    // desktop: a tall wrapper, so the pinned steps stay on screen while the scroll runs the line
    <section ref={outer} aria-labelledby="flow-h" className="relative md:h-[190vh]">
      <div ref={inner} className="md:sticky md:top-[max(5.5rem,calc(50vh-22rem))]">
        <Head id="flow-h" eyebrow="Flow" muted="One payment," title="from request to receipt." />
        <ol className="relative mx-auto max-w-[52rem]">
          <span aria-hidden className="absolute bottom-2 left-[19px] top-2 w-px bg-line-strong md:left-1/2">
            <span ref={bar} className="absolute inset-0 origin-top bg-ink" style={{ transform: 'scaleY(0)' }} />
          </span>
          {STEPS.map((s, i) => {
            const reached = i < reachedCount;
            const left = i % 2 === 1; // text on the left for odd steps
            const tile = (
              <div className={`flex items-center gap-3 ${left ? 'md:justify-start' : 'md:justify-end'}`}>
                {!left && (
                  <span className="tabular rounded-full bg-white px-2 py-0.5 font-mono text-[12px] text-dim shadow-[0_0_0_1px_var(--color-line)]">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                )}
                <span className="grid h-12 w-12 place-items-center rounded-[16px] border border-line bg-white text-[#4a5684] shadow-[0_1px_2px_rgb(12_14_18/0.04),0_10px_24px_-14px_rgb(12_14_18/0.28)]">
                  {s.icon}
                </span>
                {left && (
                  <span className="tabular rounded-full bg-white px-2 py-0.5 font-mono text-[12px] text-dim shadow-[0_0_0_1px_var(--color-line)]">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                )}
              </div>
            );
            const text = (
              <div className={left ? 'md:text-right' : ''}>
                <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-ink">{s.title}</h3>
                <p className="mt-1 text-[14.5px] leading-relaxed text-dim">{s.body}</p>
                <p className="mt-2 text-[13px] text-faint">Output: {s.out}</p>
              </div>
            );
            return (
              <li
                key={s.title}
                className={`relative grid grid-cols-[40px_minmax(0,1fr)] items-center gap-x-4 gap-y-3 pb-10 transition-opacity duration-500 last:pb-0 md:grid-cols-[minmax(0,1fr)_40px_minmax(0,1fr)] md:gap-x-8 ${
                  reached ? 'opacity-100' : 'opacity-35'
                }`}
              >
                <span
                  data-dot
                  className="relative z-[1] col-start-1 row-span-2 grid h-10 w-10 place-items-center self-start md:col-start-2 md:row-span-1 md:row-start-1 md:self-center"
                >
                  <span
                    className={`h-3 w-3 rounded-full border-2 transition-colors duration-500 ${
                      reached ? 'border-ink bg-ink' : 'border-line-strong bg-canvas'
                    }`}
                  />
                </span>
                <div className={`col-start-2 md:row-start-1 ${left ? 'md:col-start-3' : 'md:col-start-1'}`}>{tile}</div>
                <div className={`col-start-2 md:row-start-1 ${left ? 'md:col-start-1' : 'md:col-start-3'}`}>{text}</div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: 'Can the agent read or change its own limits?',
    a: (
      <>
        No. The caps are <Cipher>euint64</Cipher> ciphertexts on chain and the agent has no permission to decrypt them.
        Its key can only call <Mono>spend</Mono>. Only the owner's Passkey can change policy.
      </>
    ),
  },
  {
    q: 'What happens when a payment is over the limit?',
    a: 'The vault transfers an encrypted 0 instead of the amount, freezes the session and the MCP tool returns APPROVAL_NEEDED. The owner unfreezes it with their Passkey.',
  },
  {
    q: 'Can someone tell a blocked payment from a paid one?',
    a: 'Not by gas. A blocked spend runs the same encrypted path as a settled one, so the two cost almost the same. The measured gap is on the Proofs page.',
  },
  {
    q: 'Is the encryption live, or a roadmap item?',
    a: (
      <>
        Live. <Mono>KerbVault</Mono> on BSC Testnet (chain {CHAIN_ID}) keeps the caps as Zama <Cipher>euint64</Cipher>{' '}
        and the freeze latches as <Cipher>ebool</Cipher>. The Passkey verifier (RIP-7212, precompile <Mono>0x100</Mono>),{' '}
        <Mono>SaltedVendorGate</Mono>, and <Mono>ConfidentialKerbGateway</Mono> are live too. All four are
        source-verified on BscScan.
      </>
    ),
  },
  {
    q: 'What does 16/16 mean?',
    a: 'It counts the scripted checks in scripts/demo-unprotected-vs-kerb.ts that passed in the proof run on chain 97. It is not an external audit; open findings are in docs/AUDIT_SELF_REVIEW.md.',
  },
  {
    q: 'Is Kerb on mainnet?',
    a: `Not yet. Kerb runs on BSC Testnet (chain ${CHAIN_ID}) because Zama on BSC is testnet-only today.`,
  },
  {
    q: 'How do I connect my agent?',
    a: 'Add the kerb-mcp server to an MCP client such as Claude Code or Claude Desktop. The Quickstart in the Docs has the config.',
  },
  {
    q: 'Is there a dashboard to set limits?',
    a: 'Not yet. This site is read-only. Limits and vendors are set with scripts and the owner Passkey; a web dashboard is on the roadmap.',
  },
];

export function Faq() {
  return (
    <section aria-labelledby="faq-h" className="card rounded-[28px] p-6 sm:p-10" data-reveal="right">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
        <div>
          <span className="eyebrow">FAQ</span>
          <h2 id="faq-h" data-words className="h-duo mt-5">
            <Line text="Before you run it," className="muted" />
            <Line text="common questions." start={4} />
          </h2>
          <p className="mt-5 max-w-[40ch] text-[15px] leading-relaxed text-dim">
            Anything else is in the{' '}
            <a href={href('docs')} className="text-ink underline decoration-line-strong underline-offset-[3px]">
              Docs
            </a>
            .
          </p>
        </div>
        <div className="divide-y divide-line border-y border-line">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-[10px] py-4 text-[15.5px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                {f.q}
                <Plus
                  size={18}
                  className="shrink-0 text-dim transition-transform duration-200 group-open:rotate-45"
                  aria-hidden
                />
              </summary>
              <p className="max-w-[60ch] pb-5 text-[14.5px] leading-relaxed text-dim">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

// MCP agents (left, 5) and EVM wallets (right, 5) Kerb is designed alongside. None is an integration or a tested
// pairing, so the caption says "designed for". Each sits on its own brand colour, like its app icon. Every mark is the
// brand's own file: Simple Icons (CC0) or an official source (public/logos: OpenAI brand kit, openclaw.ai,
// trustwallet.com, RabbyHub/logo). Phantom was dropped: it is not a BNB Chain wallet, and it broke the 5 / 5 balance.
const img = (src: string, cls = 'h-[18px] w-[18px]') => <img src={src} alt="" className={cls} draggable={false} />;
const ORBIT: { label: string; bg: string; mark: ReactNode }[] = [
  {
    label: 'Claude (Claude Code / Desktop)',
    bg: '#D97757',
    mark: <BrandIcon name="claude" size={16} className="text-white" />,
  },
  { label: 'OpenAI (Codex / ChatGPT)', bg: '#000000', mark: img('/logos/openai.svg') },
  { label: 'OpenClaw', bg: '#181A1F', mark: img('/logos/openclaw.svg', 'h-[22px] w-[22px]') },
  { label: 'Goose', bg: '#ffffff', mark: <GooseLogo size={18} /> },
  { label: 'Cline', bg: '#18181B', mark: <BrandIcon name="cline" size={16} className="text-white" /> },
  { label: 'MetaMask', bg: '#ffffff', mark: <MetaMaskLogo size={17} /> },
  { label: 'Trust Wallet', bg: '#001EE3', mark: img('/logos/trustwallet.svg', 'h-full w-full') },
  { label: 'Binance Wallet', bg: '#0B0E11', mark: <BrandIcon name="binance" size={16} className="text-[#F0B90B]" /> },
  { label: 'Rabby', bg: '#EEF1FF', mark: img('/logos/rabby.svg', 'h-[20px] w-[20px]') },
  { label: 'OKX Wallet', bg: '#000000', mark: <BrandIcon name="okx" size={15} className="text-white" /> },
];

// arc geometry in a 1100 x 560 box, centre at the bottom middle
const W = 760;
const H = 390;
const CX = W / 2;
const CY = H;
const R_TICK = 300;
const R_ORBIT = 348;

export function Closing() {
  // logos sit still along the upper arc; the tick ring turns clockwise behind them
  const slots = ORBIT;
  const n = slots.length;
  const ticks = Array.from({ length: 200 }, (_, i) => (i / 200) * Math.PI * 2);
  const ring = useRef<SVGGElement>(null);
  const logos = useRef<(HTMLSpanElement | null)[]>([]);
  const reduced = useReducedMotion();
  useEffect(() => {
    let raf = 0;
    const place = (off: number) => {
      ring.current?.setAttribute('transform', `rotate(${(off * 180) / Math.PI} ${CX} ${CY})`);
      logos.current.forEach((el, i) => {
        if (!el) return;
        // logos stay put, spread evenly over the upper arc; only the tick ring turns
        const a = Math.PI * 1.1 + (i / (n - 1)) * Math.PI * 0.8;
        const x = ((CX + Math.cos(a) * R_ORBIT) / W) * 100;
        const y = ((CY + Math.sin(a) * R_ORBIT) / H) * 100;
        el.style.left = `${x}%`;
        el.style.top = `${y}%`;
        el.style.opacity = '1';
      });
    };
    if (reduced) {
      place(Math.PI / n);
      return;
    }
    const start = performance.now();
    const tick = (t: number) => {
      place(((t - start) / 1000) * 0.12);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, n]);
  return (
    <section aria-labelledby="close-h" className="relative pt-4" data-reveal="blur">
      <div className="relative mx-auto w-full max-w-[760px]" style={{ aspectRatio: `${W} / ${H}` }}>
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full text-ink" aria-hidden>
          <g ref={ring}>
            {ticks.map((a, i) => {
              const long = i % 10 === 0;
              const r1 = R_TICK - (long ? 18 : 10);
              return (
                <line
                  key={i}
                  x1={CX + Math.cos(a) * r1}
                  y1={CY + Math.sin(a) * r1}
                  x2={CX + Math.cos(a) * R_TICK}
                  y2={CY + Math.sin(a) * R_TICK}
                  stroke="currentColor"
                  strokeOpacity={long ? 0.8 : 0.45}
                  strokeWidth={long ? 1.6 : 1.2}
                  strokeLinecap="round"
                />
              );
            })}
          </g>
          <path
            d={`M ${CX - R_ORBIT} ${CY} A ${R_ORBIT} ${R_ORBIT} 0 0 1 ${CX + R_ORBIT} ${CY}`}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.12}
            strokeDasharray="2 7"
            strokeLinecap="round"
          />
        </svg>
        {slots.map((o, i) => (
          <span
            key={i}
            ref={(el) => {
              logos.current[i] = el;
            }}
            aria-hidden
            title={o.label}
            className="absolute grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden rounded-full opacity-0 shadow-[0_6px_16px_-8px_rgb(12_14_18/0.45)] sm:h-9 sm:w-9 [&_svg]:scale-75 sm:[&_svg]:scale-100"
            style={{ background: o.bg }}
          >
            {o.mark}
          </span>
        ))}
        <div className="absolute inset-x-0 bottom-0 hidden flex-col items-center px-4 text-center sm:flex">
          <h2 id="close-h" data-words className="h-duo !text-[clamp(1.75rem,2.8vw,2.4rem)]">
            <Line text="Give your agent a budget" className="muted" />
            <Line text="it can't break." start={5} />
          </h2>
          <Buttons />
        </div>
      </div>
      <p className="mt-6 text-center text-[13.5px] text-dim">Designed for MCP agents alongside major wallets.</p>
      <div className="mt-6 flex flex-col items-center px-4 text-center sm:hidden">
        <h2 data-words className="h-duo">
          <Line text="Give your agent a budget" className="muted" />
          <Line text="it can't break." start={5} />
        </h2>
        <Buttons />
      </div>
    </section>
  );
}

function Buttons() {
  return (
    <div className="mt-7 flex flex-wrap justify-center gap-3">
      <a
        href={href('playground')}
        className="btn-obsidian inline-flex h-12 items-center rounded-full px-7 text-[15px] font-medium"
      >
        Try the Playground
      </a>
      <a
        href={href('docs', 'quickstart')}
        className="btn-glass inline-flex h-12 items-center rounded-full px-7 text-[15px] font-medium"
      >
        Read the Quickstart
      </a>
    </div>
  );
}

/* --- Architecture: one payment travels through three trust zones as you scroll --- */
const ZONES = [
  { tag: 'Untrusted', name: 'AI agent', holds: ['2 default tools (+escrow)', 'No key, no limits'], fails: 'Can only ask to pay' },
  {
    tag: 'Your machine',
    name: 'Kerb adapter',
    holds: ['Gas-only key', 'Vendor salts, price history'],
    fails: 'Anything odd: asks you first',
  },
  {
    tag: 'On chain',
    name: 'KerbVault',
    holds: ['Encrypted caps', 'Freeze latch, Passkey admin'],
    fails: 'Over limit: moves 0, freezes',
  },
];

function Packet({ t }: { t: number }) {
  if (t < 0.5)
    return (
      <span className="whitespace-nowrap rounded-full bg-white px-4 py-2 font-mono text-[13px] text-ink shadow-[0_0_0_1px_var(--color-line-strong),0_10px_30px_-12px_rgb(12_14_18/0.4)]">
        pay 1 USDC → vendor
      </span>
    );
  if (t < 0.97)
    return (
      <span className="whitespace-nowrap rounded-full bg-obsidian px-4 py-2 font-mono text-[13px] text-[#aab4dd] shadow-[0_10px_30px_-12px_rgb(12_14_18/0.6)]">
        0x8c1f…a93e <span className="text-white/40">euint64</span>
      </span>
    );
  return (
    <span className="whitespace-nowrap rounded-full bg-teal px-4 py-2 text-[13px] font-medium text-white shadow-[0_10px_30px_-12px_rgb(14_122_107/0.7)]">
      Settled within limits
    </span>
  );
}

export function Architecture() {
  const outer = useRef<HTMLElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  // discrete stage (0 plaintext, 1 ciphertext, 2 settled; plus zone lights) is React state and
  // changes only a few times; the packet position and line fill read the CSS var --t, written
  // straight to the DOM on scroll, so scrolling never re-renders the section
  const [t, setT] = useState(reduced ? 1 : 0);
  useEffect(() => {
    const el = outer.current;
    const pin = inner.current;
    const tr = track.current;
    if (!el || !pin || !tr) return;
    if (reduced) {
      tr.style.setProperty('--t', '1');
      setT(1);
      return;
    }
    let raf = 0;
    let last = -1;
    const measure = () => {
      raf = 0;
      const vh = window.innerHeight;
      // the content pins at the same top offset as its CSS sticky (max(5.5rem, 50vh - 22rem)); the packet
      // is driven by how far the tall wrapper has scrolled past that point, so the screen holds still while it runs
      const stickyTop = Math.max(88, vh / 2 - 352);
      const r = el.getBoundingClientRect();
      const range = r.height - pin.offsetHeight;
      const k = range > 0 ? Math.min(1, Math.max(0, (stickyTop - r.top) / range)) : 1;
      tr.style.setProperty('--t', k.toFixed(4));
      const stage = k >= 0.97 ? 1 : k >= 0.48 ? 0.5 : 0;
      if (stage !== last) {
        last = stage;
        setT(stage);
      }
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, [reduced]);
  return (
    // desktop: a tall wrapper, so the pinned content stays on screen while the scroll runs the packet
    <section ref={outer} aria-labelledby="pipeline-h" className="relative md:h-[190vh]">
      <div ref={inner} className="md:sticky md:top-[max(5.5rem,calc(50vh-22rem))]">
        <Head id="pipeline-h" eyebrow="Architecture" muted="One payment," title="three trust zones." />

        {/* desktop: horizontal track with a travelling packet */}
        <div ref={track} className="relative mx-auto hidden max-w-[1100px] md:block" style={{ ['--t' as string]: 0 }}>
          <div className="relative h-24">
            <span className="absolute left-[16.66%] right-[16.66%] top-1/2 h-px bg-line-strong" aria-hidden />
            <span
              className="absolute left-[16.66%] top-1/2 h-[2px] -translate-y-1/2 bg-ink"
              style={{ width: 'calc(var(--t) * 66.66%)' }}
              aria-hidden
            />
            {ZONES.map((z, i) => {
              const on = t >= i * 0.5 - 0.02;
              return (
                <span
                  key={z.name}
                  aria-hidden
                  className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors duration-300 ${
                    on ? 'border-ink bg-ink' : 'border-line-strong bg-canvas'
                  }`}
                  style={{ left: `${16.66 + i * 33.33}%` }}
                />
              );
            })}
            <div
              className="absolute top-1/2 -translate-x-1/2 -translate-y-[calc(100%+14px)] will-change-[left]"
              style={{ left: 'calc(16.66% + var(--t) * 66.66%)' }}
              aria-live="polite"
            >
              <Packet t={t} />
            </div>
          </div>
          <ol className="grid grid-cols-3 gap-8">
            {ZONES.map((z, i) => {
              const on = t >= i * 0.5 - 0.02;
              return (
                <li
                  key={z.name}
                  className={`text-center transition-[opacity,transform] duration-500 ease-[var(--ease-machined)] ${
                    on ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-25'
                  }`}
                >
                  <p className="text-[13px] font-medium text-faint">{z.tag}</p>
                  <h3 className="mt-1 text-[30px] font-medium tracking-[-0.04em] text-ink">{z.name}</h3>
                  <p className="mt-3 text-[15px] leading-relaxed text-dim">
                    {z.holds[0]}
                    <br />
                    {z.holds[1]}
                  </p>
                  <p className="mt-4 text-[13.5px] font-medium text-teal">{z.fails}</p>
                </li>
              );
            })}
          </ol>
          <p
            className={`mt-10 text-center text-[14px] text-dim transition-opacity duration-500 ${t >= 0.97 ? 'opacity-100' : 'opacity-0'}`}
          >
            Back to the agent: a status and a tx hash. Never the limits.
          </p>
        </div>

        {/* mobile: the same zones stacked on a line */}
        <ol className="relative ml-2 border-l border-line-strong pl-6 md:hidden">
          {ZONES.map((z) => (
            <li key={z.name} className="relative pb-8 last:pb-0">
              <span className="absolute -left-[31px] top-1.5 h-3 w-3 rounded-full bg-ink" aria-hidden />
              <p className="text-[13px] font-medium text-faint">{z.tag}</p>
              <h3 className="text-[24px] font-medium tracking-[-0.035em] text-ink">{z.name}</h3>
              <p className="mt-1 text-[14.5px] text-dim">
                {z.holds[0]}, {z.holds[1].toLowerCase()}
              </p>
              <p className="mt-2 text-[13.5px] font-medium text-teal">{z.fails}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
