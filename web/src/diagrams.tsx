import { useState, type ReactNode } from 'react';

import { Cipher, Mono } from './ui.tsx';

type Stage = {
  key: 'agent' | 'host' | 'chain';
  name: string;
  where: string;
  holds: ReactNode;
  trust: string;
  failClosed: string;
};

const STAGES: Stage[] = [
  {
    key: 'agent',
    name: 'AI agent',
    where: 'Any MCP client',
    holds: <>A prompt, tool outputs, and two tools (three with escrow gateway). No key, no caps, no salts.</>,
    trust: 'Untrusted. Assume any tool output can carry a prompt injection.',
    failClosed: 'It can only ask. Inputs are Zod-strict; there is no parameter for a limit or a recipient.',
  },
  {
    key: 'host',
    name: 'kerb-mcp + adapter',
    where: 'Agent host, separate process',
    holds: <>Agent key (gas only), vendor book with salts, price history. Encrypts the amount with the Zama SDK.</>,
    trust:
      'Trusted not to leak: outputs are status, tx hash and merchant data marked untrusted. Run it outside the agent sandbox.',
    failClosed:
      'URL guard, price guard or unknown vendor → APPROVAL_NEEDED before any tx. Any other pre-payment error → DEFERRED. One payment attempt per call.',
  },
  {
    key: 'chain',
    name: 'Chain 97',
    where: 'KerbVault · SaltedVendorGate · RIP7212PasskeyVerifier',
    holds: (
      <>
        <Cipher>euint64</Cipher> caps and spent counter, <Cipher>ebool</Cipher> frozen and paused latches. Only the
        owner Passkey can change policy.
      </>
    ),
    trust: 'Enforced by contract. The agent address has no ACL on any policy ciphertext.',
    failClosed:
      'Gate false or over-limit → an encrypted 0 moves and a latch is set. The tx does not revert, so nothing leaks through a revert reason.',
  },
];

const CROSSINGS: { label: string; items: ReactNode[] }[] = [
  {
    label: 'agent → host',
    items: [
      <>
        <Mono>url</Mono>, <Mono>purposeHash</Mono>, <Mono>maxExpectedPrice</Mono> (plaintext)
      </>,
    ],
  },
  {
    label: 'host → chain',
    items: [
      <>
        <Cipher>externalEuint64</Cipher> amount + input proof
      </>,
      <>
        salted <Mono>vendorProof</Mono> (calldata only, never shown to the LLM)
      </>,
    ],
  },
];

/** Three trust zones with what crosses each boundary. `interactive` lets a stage expand its trust note. */
export function TrustPipeline({ interactive = true, stacked = false }: { interactive?: boolean; stacked?: boolean }) {
  const [open, setOpen] = useState<Stage['key']>('host');
  const active = STAGES.find((s) => s.key === open)!;
  return (
    <div>
      <div
        className={`grid grid-cols-[minmax(0,1fr)] items-stretch gap-0 ${stacked ? '' : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.15fr)_minmax(0,0.9fr)_minmax(0,1.25fr)]'}`}
      >
        {STAGES.map((s, i) => (
          <Frag key={s.key}>
            <StageCard
              s={s}
              active={interactive && open === s.key}
              onSelect={interactive ? () => setOpen(s.key) : undefined}
              dark={s.key === 'chain'}
            />
            {i < CROSSINGS.length && <Boundary c={CROSSINGS[i]!} stacked={stacked} />}
          </Frag>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-dim">
          <span className="micro">chain → agent</span>
          <span>
            <Mono>status</Mono> (SETTLED · APPROVAL_NEEDED · DEFERRED), <Mono>txHash</Mono>, merchant{' '}
            <Mono>resource</Mono> marked untrusted. Never a cap, budget, flag, salt or reason.
          </span>
        </p>
      </div>
      {interactive && (
        <div
          key={active.key}
          className="enter mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 border-t hairline pt-5 md:grid-cols-2"
          aria-live="polite"
        >
          <div>
            <p className="micro mb-1.5">{active.name} · trust assumption</p>
            <p className="max-w-[60ch] text-[15px] leading-relaxed text-body">{active.trust}</p>
          </div>
          <div>
            <p className="micro mb-1.5 text-ember">fail-closed rule</p>
            <p className="max-w-[60ch] text-[15px] leading-relaxed text-body">{active.failClosed}</p>
          </div>
        </div>
      )}
    </div>
  );
}

const Frag = ({ children }: { children: ReactNode }) => <>{children}</>;

function StageCard({
  s,
  active,
  onSelect,
  dark,
}: {
  s: Stage;
  active: boolean;
  onSelect?: () => void;
  dark?: boolean;
}) {
  const Tag = onSelect ? 'button' : 'div';
  return (
    <Tag
      type={onSelect ? 'button' : undefined}
      onClick={onSelect}
      onMouseEnter={onSelect}
      aria-pressed={onSelect ? active : undefined}
      className={`group relative flex h-full flex-col rounded-[16px] p-5 text-left transition-[box-shadow,transform] duration-300 ease-[var(--ease-machined)] ${
        dark ? 'obsidian' : 'glass'
      } ${onSelect ? 'cursor-pointer' : ''} ${active ? (dark ? 'ring-2 ring-white/30' : 'ring-2 ring-ink/70') : ''}`}
    >
      <span className={`micro ${dark ? 'text-white/65' : ''}`}>{s.where}</span>
      <span className={`mt-2 text-[19px] font-semibold tracking-[-0.02em] ${dark ? 'text-white' : 'text-ink'}`}>
        {s.name}
      </span>
      <span
        className={`mt-2 text-[14px] leading-relaxed ${dark ? 'text-white/70 [&_.cipher]:text-[#aab4dd] [&_code]:text-white' : 'text-body'}`}
      >
        {s.holds}
      </span>
    </Tag>
  );
}

function Boundary({ c, stacked }: { c: { label: string; items: ReactNode[] }; stacked?: boolean }) {
  const L = (cls: string) => (stacked ? '' : cls);
  return (
    <div className={`relative flex flex-col justify-center px-1 py-4 ${L('lg:px-3 lg:py-0')}`}>
      {/* rail with a travelling signal */}
      <div className={`relative mx-auto h-8 w-px ${L('lg:mx-0 lg:h-px lg:w-full')}`} aria-hidden>
        <span className="absolute inset-0 bg-line-strong" />
        <span
          className={`signal absolute top-1/2 hidden h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-ink shadow-[0_0_0_3px_rgb(255_255_255/0.8)] ${L('lg:block')}`}
        />
      </div>
      <div className={`mt-2 text-center ${L('lg:mt-3 lg:text-left')}`}>
        <p className="micro mb-1">{c.label}</p>
        <ul className="space-y-1 text-[12.5px] leading-snug text-body">
          {c.items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Passkey admin flow, as executed by KerbVault._requirePasskey. */
export function PasskeyFlow() {
  const steps: { who: string; what: ReactNode }[] = [
    {
      who: 'KerbVault',
      what: (
        <>
          <Mono>adminChallenge(selector, paramsHash)</Mono> → keccak256 of <Mono>ADMIN_DOMAIN</Mono>,{' '}
          <Mono>chainid</Mono>, vault, selector, <Mono>adminNonce</Mono>, params
        </>
      ),
    },
    { who: 'Owner Passkey', what: <>WebAuthn assertion over the challenge, user verification required</> },
    {
      who: 'RIP7212PasskeyVerifier',
      what: (
        <>
          rpId hash + exact <Mono>"origin":"…"</Mono> field, then P-256 via precompile <Mono>0x100</Mono>
        </>
      ),
    },
    {
      who: 'KerbVault',
      what: (
        <>
          valid → <Mono>adminNonce++</Mono> and the action runs; invalid → revert <Mono>PasskeyInvalid</Mono>
        </>
      ),
    },
  ];
  return (
    <ol className="relative my-6 grid grid-cols-[minmax(0,1fr)] gap-0 sm:grid-cols-4">
      {steps.map((s, i) => (
        <li key={i} className="relative border-l hairline py-3 pl-5 sm:border-l-0 sm:border-t sm:pl-0 sm:pr-4 sm:pt-5">
          <span
            className="absolute -left-[5px] top-4 h-2.5 w-2.5 rounded-full border-2 border-ink bg-canvas sm:-top-[5px] sm:left-0"
            aria-hidden
          />
          <p className="micro mb-1">
            {i + 1} · {s.who}
          </p>
          <p className="text-[13.5px] leading-relaxed text-body">{s.what}</p>
        </li>
      ))}
    </ol>
  );
}
