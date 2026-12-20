import { ArrowLeft, ArrowRight, ChevronDown, KeyRound, Lock, ShieldCheck } from '../icons.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { useReveal } from '../motion.ts';

import { NODE_REQ, chainScripts, envVars, mcpConfig, partial, quickstart, roadmap } from '../content.ts';
import { CHAIN_ID, contracts } from '../data.ts';
import { PasskeyFlow, TrustPipeline } from '../diagrams.tsx';
import { AddrLink, Cipher, CodeBlock, CopyButton, Line, Mono, StatusDot, href } from '../ui.tsx';

// --- prose primitives
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
const H = ({ children }: { children: string }) => (
  <h2
    id={slug(children)}
    data-words
    className="mb-3 mt-12 scroll-mt-28 text-[20px] font-semibold tracking-[-0.02em] text-ink first:mt-0"
  >
    <Line text={children} />
  </h2>
);
const P = ({ children }: { children: ReactNode }) => (
  <p className="mb-4 text-[15.5px] leading-[1.7] text-body">{children}</p>
);
const UL = ({ children }: { children: ReactNode }) => (
  <ul className="mb-5 space-y-2 text-[15.5px] leading-[1.65] text-body [&>li]:relative [&>li]:pl-5 [&>li]:before:absolute [&>li]:before:left-0.5 [&>li]:before:top-[0.6em] [&>li]:before:h-1.5 [&>li]:before:w-1.5 [&>li]:before:rotate-45 [&>li]:before:bg-ink/70">
    {children}
  </ul>
);
const C = ({ children }: { children: ReactNode }) => (
  <Mono className="whitespace-nowrap rounded-[5px] bg-black/[0.05] px-1 py-px">{children}</Mono>
);

function Callout({
  tone,
  title,
  children,
}: {
  tone: 'live' | 'blocked' | 'neutral';
  title: string;
  children: ReactNode;
}) {
  const chip =
    tone === 'live'
      ? 'bg-teal-soft text-teal'
      : tone === 'blocked'
        ? 'bg-ember-soft text-ember'
        : 'bg-obsidian text-white';
  return (
    <aside className="card my-7 flex gap-4 rounded-[22px] p-5">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${chip}`} aria-hidden>
        {tone === 'blocked' ? <Lock size={18} /> : tone === 'live' ? <ShieldCheck size={18} /> : <KeyRound size={18} />}
      </span>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</p>
        <div className="mt-1 text-[14.5px] leading-relaxed text-body">{children}</div>
      </div>
    </aside>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="card mb-6 overflow-x-auto rounded-[20px]">
      <table className="w-full min-w-[520px] text-left text-[14px]">
        <thead className="bg-black/[0.03]">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="micro px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line align-top">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-2.5 ${j === 0 ? 'text-ink' : 'text-body'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Doc = { id: string; title: string; summary: string; keywords: string; body: () => ReactNode };

const DOCS: Doc[] = [
  {
    id: 'introduction',
    title: 'Introduction',
    summary: 'What Kerb is, and what it is not yet',
    keywords: 'overview about wallet eip-712',
    body: () => (
      <>
        <P>
          Kerb is a non-custodial spending firewall for AI agents, live on BSC Testnet (chain {CHAIN_ID}). An agent pays
          for HTTP 402 resources through the <C>kerb-mcp</C> server. Its key can only call <C>KerbVault.spend</C>; the
          per-tx cap, daily budget and spent counter are <Cipher>euint64</Cipher> ciphertexts on chain, and only the
          owner's Passkey can change them.
        </P>
        <H>What Kerb is</H>
        <UL>
          <li>Middleware plus on-chain policy between an agent and its funds. Not a wallet app.</li>
          <li>
            An MCP server with 2 default tools (<C>kerb_spend_b402</C>, <C>kerb_status</C>) plus optional{' '}
            <C>kerb_open_escrow</C> when an escrow gateway is configured.
          </li>
          <li>
            4 contracts on chain {CHAIN_ID}, source-verified on BscScan (<C>KerbVault</C>, <C>RIP7212PasskeyVerifier</C>,{' '}
            <C>SaltedVendorGate</C>, <C>ConfidentialKerbGateway</C>), paying in <C>cUSDCMock</C> (ERC-7984).
          </li>
        </UL>
        <Callout tone="neutral" title="Passkey only, no EIP-712, no wallet login">
          Owner actions are authorised by a WebAuthn Passkey over <C>KerbVault.adminChallenge</C>. This testnet
          deployment pins rpId <C>localhost</C> and origin <C>http://localhost:5173</C> and used a software P-256 key.
          There is no browser wallet login and no EIP-712 signing in the code; the B402 handshake is custom HTTP 402
          JSON.
        </Callout>
        <H>What it is not, yet</H>
        <UL>
          <li>Not on mainnet: Zama on BSC is testnet-only today.</li>
          <li>Not an admin console. Policies, vendors and MCP config are set by scripts and the owner Passkey.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'architecture',
    title: 'Architecture',
    summary: 'Three trust zones and what crosses each boundary',
    keywords: 'layers diagram flow mcp adapter chain',
    body: () => (
      <>
        <P>
          One path for money, three trust zones. Each boundary passes less than the one before it, and every zone fails
          closed.
        </P>
        <div className="my-8">
          <TrustPipeline interactive={false} stacked />
        </div>
        <H>Repository map</H>
        <Table
          head={['Path', 'What it is']}
          rows={[
            [
              <C>contracts/</C>,
              <>KerbVault.sol, ConfidentialKerbGateway.sol, gates/SaltedVendorGate.sol, auth/RIP7212PasskeyVerifier.sol</>,
            ],
            [<C>packages/mcp</C>, 'kerb-mcp stdio server (2 default tools; kerb_open_escrow with gateway)'],
            [<C>packages/adapter</C>, 'Agent SDK: pay flow, URL/DNS and price guards, vendor book, paymaster, Zama encrypt'],
            [<C>packages/api</C>, 'Owner watcher and optional Passkey admin relay (/api/admin/*), self-hosted'],
            [<C>scripts/</C>, 'probe, deploy, deploy-gateway, demo, smoke-escrow, admin, verify, export-abi'],
            [<C>web/</C>, 'This read-only portal'],
          ]}
        />
      </>
    ),
  },
  {
    id: 'quickstart',
    title: 'Quickstart',
    summary: 'npm, Node, env vars and the real test commands',
    keywords: 'install setup npm node env tests hardhat price guard',
    body: () => (
      <>
        <P>
          Tooling is npm (a root lockfile plus a separate one in <C>web/</C>), Node <C>{NODE_REQ}</C>, which runs the
          TypeScript sources directly, and Prettier. There is no lint script.
        </P>
        <H>Install and build</H>
        <CodeBlock code={quickstart.install} file="terminal" />
        <H>Tests</H>
        <P>The suite runs on Hardhat 3 with a cleartext FHEVM mock: no keys, no network.</P>
        <CodeBlock code={quickstart.tests} file="terminal" />
        <H>Run</H>
        <CodeBlock code={quickstart.run} file="terminal" />
        <H>Environment</H>
        <P>
          Names and notes below are read from <C>.env.example</C> at build time. Values are never shown; put
          testnet-only values in your own <C>.env</C>.
        </P>
        <Table head={['Variable', 'Group', 'Note']} rows={envVars.map((e) => [<C>{e.name}</C>, e.group, e.note])} />
        <H>Chain 97 scripts</H>
        <Table
          head={['Command', 'What it does', 'Transactions']}
          rows={chainScripts.map((s) => [
            <C>{s.cmd}</C>,
            s.what,
            s.sends ? (
              <StatusDot status="blocked">Sends testnet txs</StatusDot>
            ) : (
              <StatusDot status="neutral">None</StatusDot>
            ),
          ])}
        />
      </>
    ),
  },
  {
    id: 'mcp',
    title: 'MCP Tools & Safety Guards',
    summary: '2 default tools plus optional escrow, guards before payment, fail-closed behaviour',
    keywords: 'kerb_spend_b402 kerb_status kerb_open_escrow url guard price guard vendor fail closed deferred approval_needed',
    body: () => (
      <>
        <P>
          <C>kerb-mcp</C> is the only surface the LLM sees. It registers 2 tools by default (plus{' '}
          <C>kerb_open_escrow</C> when <C>KERB_ESCROW_GATEWAY</C> and <C>KERB_ESCROW_COMPARTMENT</C> are set), and
          every output is a strict Zod object.
        </P>
        <Table
          head={['Tool', 'Input', 'Output']}
          rows={[
            [
              <C>kerb_spend_b402</C>,
              'url (http/https), purposeHash (bytes32), maxExpectedPrice (integer string)',
              'status SETTLED | APPROVAL_NEEDED | DEFERRED, txHash?, reqId?, resource? (<= 8 KB, untrusted)',
            ],
            [<C>kerb_status</C>, 'compartmentId (bytes32)', 'active, cooldownSec, nextNonce'],
            [
              <C>kerb_open_escrow</C>,
              'same as kerb_spend_b402 (optional: gateway env)',
              'same strict output; holds payment in ConfidentialKerbGateway until HTTP 200 delivery',
            ],
          ]}
        />
        <H>Guards before any payment</H>
        <UL>
          <li>
            URL guard: http/https only, no credentials, DNS-resolved private, loopback and link-local hosts refused,
            redirects refused.
          </li>
          <li>
            Price guard: price ≤ <C>maxExpectedPrice</C>; when <C>KERB_MAX_PRICE_JUMP_BPS</C> is set, price ≤ last paid
            × (1 + bps / 10 000). Otherwise APPROVAL_NEEDED and no tx.
          </li>
          <li>Vendor book: the recipient and category must have a salt. Unknown vendor: APPROVAL_NEEDED and no tx.</li>
          <li>The invoice chain id must match the RPC chain.</li>
        </UL>
        <H>Fail-closed behaviour</H>
        <UL>
          <li>One payment attempt per call. After a tx is sent the adapter never retries with a new h402.</li>
          <li>
            Errors before payment return DEFERRED; a refusal or failure after payment returns APPROVAL_NEEDED with the
            txHash for the owner.
          </li>
          <li>
            Tool handlers catch everything and return a fixed safe value. Errors and reasons never reach the model.
          </li>
        </UL>
        <Callout tone="blocked" title="Zero key and salt exposure">
          kerb-mcp reads only <C>AGENT_PRIVATE_KEY</C>, deletes owner, deployer and merchant keys and{' '}
          <C>OWNER_API_TOKEN</C> from its environment at startup, and builds no decryptor. The agent address has no ACL
          on any policy ciphertext. Logs go to stderr and carry messages, never values.
        </Callout>
        <H>Client config</H>
        <CodeBlock code={mcpConfig} file="claude_desktop_config.json" lang="json" />
      </>
    ),
  },
  {
    id: 'contracts',
    title: 'Contracts & Passkey Auth',
    summary: 'KerbVault FHE checks, SaltedVendorGate, adminChallenge',
    keywords: 'kerbvault saltedvendorgate rip7212 passkey adminchallenge euint64 ebool webauthn',
    body: () => (
      <>
        <div className="mb-8 divide-y divide-line rounded-[12px] ring-1 ring-line">
          {contracts.slice(0, 4).map((c) => (
            <div key={c.name} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span className="font-medium text-ink">{c.name}</span>
              <span className="flex items-center gap-1">
                <AddrLink address={c.address} />
                <CopyButton text={c.address} iconOnly label="Copy address" />
              </span>
            </div>
          ))}
        </div>
        <H>KerbVault</H>
        <UL>
          <li>
            Per compartment: <Cipher>euint64</Cipher> per-tx cap, daily budget and spent-in-window;{' '}
            <Cipher>ebool</Cipher> frozen and soft-paused latches. Window: fixed tumbling <C>EPOCH_DURATION</C> =
            86,400 s (not rolling 24 h; up to <C>2 * L_day</C> can spend across an epoch boundary).
          </li>
          <li>
            <C>spend</C> checks, before any FHE work: emergency pause, session active, sender is the agent signer,
            deadline, nonce, cooldown, and that <C>keccak256(k, h402)</C> was not used.
          </li>
          <li>
            Under FHE, <C>withinTx</C> and <C>withinDay</C> decide <C>select(ok, amt, 0)</C>. Over the per-tx cap
            latches frozen; over the daily budget latches soft-paused. The outcome is never branched on in plaintext.
          </li>
          <li>
            Ciphertexts are readable only by the vault and the owner viewer, plus an optional auditor for settled
            amounts.
          </li>
        </UL>
        <H>SaltedVendorGate</H>
        <UL>
          <li>
            Commitment = <C>keccak256(abi.encode(k, recipient, catId, salt))</C> per policy root. The vendor proof is
            exactly the 32-byte salt.
          </li>
          <li>
            Only the vault can set commitments, through a Passkey-signed <C>setVendorCommitments</C>. A failing gate
            latches the session frozen and moves nothing.
          </li>
        </UL>
        <H>Passkey adminChallenge</H>
        <P>
          Every admin call (configure, vendor commitments, unfreeze, emergency pause, auditor, rotate Passkey) runs this
          sequence:
        </P>
        <PasskeyFlow />
        <CodeBlock
          file="contracts/KerbVault.sol"
          lang="solidity"
          code={`function adminChallenge(bytes4 selector, bytes32 paramsHash) public view returns (bytes32) {
    return keccak256(abi.encode(ADMIN_DOMAIN, block.chainid, address(this), selector, adminNonce, paramsHash));
}
// ADMIN_DOMAIN = keccak256("KERB_ADMIN_V1"); adminNonce increments on every success`}
        />
        <P>
          The verifier pins the rpId hash and the exact <C>"origin":"…"</C> field (<C>localhost</C>,{' '}
          <C>http://localhost:5173</C> for this deployment) and requires user verification. The chain {CHAIN_ID} run
          used a software P-256 key that produces real WebAuthn assertions, not a hardware authenticator.
        </P>
      </>
    ),
  },
  {
    id: 'security',
    title: 'Security Model & Threat Boundaries',
    summary: 'Trust boundaries, what an attacker gets, known limits',
    keywords: 'threat model attacker injection replay side channel',
    body: () => (
      <>
        <H>Trust boundaries</H>
        <UL>
          <li>The LLM is untrusted. It sees a status, a tx hash and merchant data marked untrusted.</li>
          <li>
            The kerb-mcp process holds the agent key and vendor salts. Run it outside the agent's tool sandbox. The
            agent key holds gas only and cannot change policy.
          </li>
          <li>
            The owner watcher (packages/api) holds the owner-viewer key, runs on the owner's machine, and needs the
            owner token for escalations.
          </li>
          <li>Policy changes need the owner's Passkey, checked on chain.</li>
        </UL>
        <H>What an attacker gets</H>
        <Table
          head={['Attempt', 'Result']}
          rows={[
            ['Prompt injection asks for more', 'Over the cap moves an encrypted 0 and freezes the session'],
            [
              'Injected recipient',
              'Refused by the vendor book; a raw tx with a forged salt fails the gate and freezes the session',
            ],
            ['Replay', 'Blocked by nonce, deadline, cooldown and the used-h402 map'],
            [
              'Gas side channel',
              'Settled and blocked spends differ by about 0.17% gas; a failed vendor gate exits early, visible by design',
            ],
            ['Repeated probing', 'Each call reveals one status (paid or not): a few bits per call, not zero'],
          ]}
        />
        <Callout tone="neutral" title="Known limits">
          Open findings and the BscScan compiler-warning review are in <C>docs/AUDIT_SELF_REVIEW.md</C> in the repo.
        </Callout>
      </>
    ),
  },
  {
    id: 'roadmap',
    title: 'Live vs. Roadmap',
    summary: 'What runs on chain 97, what is partial, and what has no code yet',
    keywords: 'roadmap planned paymaster multi-region gateway profile mainnet noir w-ots erc-8004',
    body: () => (
      <>
        <Callout tone="live" title="Live today on chain 97">
          KerbVault (<Cipher>euint64</Cipher> / <Cipher>ebool</Cipher>), RIP7212PasskeyVerifier (precompile{' '}
          <C>0x100</C>, pinned to <C>localhost</C> / <C>http://localhost:5173</C> on this deployment),
          SaltedVendorGate, ConfidentialKerbGateway (smoke run 8/8), cUSDCMock (ERC-7984), kerb-mcp, PriceGuard, the
          adapter guards, the owner watcher with /api/admin/*, and this read-only portal.
        </Callout>
        <H>Partial / in repo</H>
        <Table head={['Item', 'Current status']} rows={partial.map((r) => [r.item, r.note])} />
        <H>Missing / future work</H>
        <Table head={['Item', 'Status']} rows={roadmap.map((r) => [r.item, r.note])} />
      </>
    ),
  },
];

export const DOC_INDEX = DOCS.map(({ id, title, summary, keywords }) => ({ id, title, summary, keywords }));

export default function Docs({ section }: { section?: string }) {
  const root = useReveal<HTMLDivElement>();
  const idx = Math.max(
    0,
    DOCS.findIndex((d) => d.id === section),
  );
  const doc = DOCS[idx]!;
  const prev = DOCS[idx - 1];
  const next = DOCS[idx + 1];
  const article = useRef<HTMLDivElement>(null);
  const [toc, setToc] = useState<{ id: string; text: string }[]>([]);
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    setNavOpen(false);
    const hs = article.current?.querySelectorAll<HTMLHeadingElement>('h2[id]') ?? [];
    setToc([...hs].map((h) => ({ id: h.id, text: h.textContent ?? '' })));
  }, [doc.id]);

  return (
    <div
      ref={root}
      className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_200px] xl:gap-12"
    >
      <nav aria-label="Docs sections" className="lg:sticky lg:top-28 lg:h-fit">
        <button
          type="button"
          onClick={() => setNavOpen((o) => !o)}
          aria-expanded={navOpen}
          aria-controls="docs-nav"
          className="glass flex w-full cursor-pointer items-center justify-between rounded-full px-5 py-3 text-[14px] font-medium text-ink lg:hidden"
        >
          <span>
            <span className="micro mr-2">docs</span>
            {doc.title}
          </span>
          <ChevronDown
            size={16}
            className={`transition-transform duration-200 ${navOpen ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </button>
        <div id="docs-nav" className={`${navOpen ? 'block' : 'hidden'} glass mt-2 rounded-[22px] p-2 lg:mt-0 lg:block`}>
          <p className="micro hidden px-3 pb-2 pt-2 lg:block">documentation</p>
          <ul>
            {DOCS.map((d) => (
              <li key={d.id}>
                <a
                  href={href('docs', d.id)}
                  aria-current={d.id === doc.id ? 'page' : undefined}
                  className={`relative block rounded-[16px] px-4 py-2 text-[14px] transition-colors duration-150 ${
                    d.id === doc.id
                      ? 'bg-obsidian font-medium text-white'
                      : 'text-body hover:bg-black/[0.04] hover:text-ink'
                  }`}
                >
                  {d.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <article ref={article} className="min-w-0" aria-labelledby="doc-title">
        <header className="mb-10 border-b hairline pb-8">
          <p className="text-[13px] font-medium text-dim">
            Docs{' '}
            <span className="tabular text-faint">
              {idx + 1} of {DOCS.length}
            </span>
          </p>
          <h1
            id="doc-title"
            data-words
            className="mt-3 text-[clamp(2rem,3.4vw,2.9rem)] font-medium leading-[1.06] tracking-[-0.045em] text-ink"
          >
            <Line text={doc.title} />
          </h1>
          <p className="mt-3 max-w-[60ch] text-[16px] text-dim">{doc.summary}.</p>
        </header>
        <div key={doc.id} className="enter max-w-[68ch]">
          {doc.body()}
        </div>

        <nav
          aria-label="Previous and next"
          className="mt-16 grid max-w-[68ch] grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2"
        >
          {prev ? (
            <a
              href={href('docs', prev.id)}
              className="card group flex flex-col rounded-[22px] px-5 py-4 transition-colors duration-150 hover:bg-white/70"
            >
              <span className="micro flex items-center gap-1.5">
                <ArrowLeft size={12} aria-hidden /> previous
              </span>
              <span className="mt-1.5 text-[15px] font-medium text-ink">{prev.title}</span>
            </a>
          ) : (
            <span className="hidden sm:block" />
          )}
          {next && (
            <a
              href={href('docs', next.id)}
              className="card group flex flex-col items-end rounded-[22px] px-5 py-4 text-right transition-colors duration-150 hover:bg-white/70"
            >
              <span className="micro flex items-center gap-1.5">
                next <ArrowRight size={12} aria-hidden />
              </span>
              <span className="mt-1.5 text-[15px] font-medium text-ink">{next.title}</span>
            </a>
          )}
        </nav>
      </article>

      <aside aria-label="On this page" className="hidden xl:sticky xl:top-28 xl:block xl:h-fit">
        {toc.length > 0 && (
          <>
            <p className="micro mb-3">on this page</p>
            <ul className="space-y-2 border-l hairline">
              {toc.map((t) => (
                <li key={t.id}>
                  <a
                    href={href('docs', doc.id)}
                    onClick={(e) => {
                      e.preventDefault();
                      document.getElementById(t.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="-ml-px block border-l border-transparent pl-3 text-[13.5px] text-dim transition-colors duration-150 hover:border-ink hover:text-ink"
                  >
                    {t.text}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </div>
  );
}
