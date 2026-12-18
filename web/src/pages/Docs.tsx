import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';

import { NODE_REQ, chainScripts, envVars, mcpConfig, quickstart, roadmap } from '../content.ts';
import { CHAIN_ID, contracts } from '../data.ts';
import { AddrLink, Badge, CodeBlock, href } from '../ui.tsx';

type Doc = { id: string; title: string; body: () => ReactNode };

const C = ({ children }: { children: ReactNode }) => (
  <code className="rounded bg-black/[0.05] px-1 py-0.5 font-mono text-[0.86em] text-ink">{children}</code>
);
const P = ({ children }: { children: ReactNode }) => <p className="mb-4 leading-relaxed text-body">{children}</p>;
const H = ({ children }: { children: ReactNode }) => (
  <h3 className="mb-2 mt-8 text-lg font-semibold text-ink">{children}</h3>
);
const UL = ({ children }: { children: ReactNode }) => (
  <ul className="mb-4 list-disc space-y-1.5 pl-5 leading-relaxed text-body marker:text-dim">{children}</ul>
);

const DOCS: Doc[] = [
  {
    id: 'introduction',
    title: 'Introduction',
    body: () => (
      <>
        <P>
          Kerb is a non-custodial spending firewall for AI agents, live on BSC Testnet (chain {CHAIN_ID}). An agent pays
          for HTTP 402 resources through the <C>kerb-mcp</C> server. Its key can only call <C>KerbVault.spend</C>; the
          per-tx cap, daily budget and spent counter are Zama FHE ciphertexts on chain; only the owner's Passkey can
          change them.
        </P>
        <H>What Kerb is</H>
        <UL>
          <li>Middleware plus on-chain policy between an agent and its funds, not a wallet app.</li>
          <li>An MCP server with 2 tools whose outputs never contain caps, budgets, flags, salts or keys.</li>
          <li>Three contracts on chain {CHAIN_ID}, verified on BscScan.</li>
        </UL>
        <H>What it isn't (yet)</H>
        <UL>
          <li>
            No browser wallet login and no EIP-712 signatures. Admin auth is a WebAuthn Passkey over{' '}
            <C>KerbVault.adminChallenge</C>.
          </li>
          <li>This portal is read-only. A write dashboard for policies, vendors and MCP config is roadmap.</li>
          <li>Not on mainnet: Zama on BSC is testnet-only today.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'architecture',
    title: 'Architecture',
    body: () => (
      <>
        <P>Three layers. A payment can only take one path, and every layer fails closed.</P>
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          {[
            [
              '1 · Agent host',
              'AI agent (any MCP client) → kerb-mcp (stdio) → adapter: URL guard, price guard, vendor book, Zama encrypt.',
            ],
            [
              '2 · Chain 97',
              'KerbVault.spend: plaintext checks, SaltedVendorGate staticcall, FHE cap checks, ERC-7984 transfer of amount or encrypted 0.',
            ],
            [
              '3 · Owner',
              'Passkey → RIP7212PasskeyVerifier for admin calls. packages/api watches events and decrypts latches for the owner.',
            ],
          ].map(([t, d]) => (
            <div key={t} className="glass rounded-xl p-4">
              <p className="mb-1 text-sm font-semibold text-ink">{t}</p>
              <p className="text-[13.5px] leading-relaxed text-body">{d}</p>
            </div>
          ))}
        </div>
        <CodeBlock
          title="flow"
          code={`AI agent ──MCP──▶ kerb-mcp ──▶ adapter (URL guard · price guard · vendor book)
                                   │ spend(k, intent, encAmt, vendorProof)
                                   ▼
                       KerbVault ──staticcall──▶ SaltedVendorGate
                       │  euint64 caps · ebool latches
                       └──confidentialTransfer──▶ cUSDCMock (ERC-7984)
Owner Passkey ──adminChallenge──▶ RIP7212PasskeyVerifier ──▶ KerbVault
KerbVault events ──▶ packages/api (owner watcher, self-hosted)`}
        />
        <H>Repository</H>
        <UL>
          <li>
            <C>contracts/</C>: <C>KerbVault.sol</C>, <C>gates/SaltedVendorGate.sol</C>,{' '}
            <C>auth/RIP7212PasskeyVerifier.sol</C>
          </li>
          <li>
            <C>packages/mcp</C>, <C>packages/adapter</C>, <C>packages/api</C>
          </li>
          <li>
            <C>scripts/</C> (probe, deploy, demo, verify), <C>test/</C>, <C>deployments/</C>, <C>web/</C> (this portal)
          </li>
        </UL>
      </>
    ),
  },
  {
    id: 'quickstart',
    title: 'Quickstart',
    body: () => (
      <>
        <P>
          Tooling: npm (root lockfile, plus a separate one in <C>web/</C>), Node <C>{NODE_REQ}</C>, which runs the
          TypeScript sources directly, and Prettier. There is no lint script.
        </P>
        <H>Install and build</H>
        <CodeBlock code={quickstart.install} />
        <H>Tests</H>
        <P>The suite runs on Hardhat 3 with a cleartext FHEVM mock: no keys, no network.</P>
        <CodeBlock code={quickstart.tests} />
        <H>Run</H>
        <CodeBlock code={quickstart.run} />
        <H>Environment (.env.example)</H>
        <P>
          Names and notes below are read from .env.example at build time. Values are never shown here; fill testnet-only
          values in your own .env.
        </P>
        <div className="mb-4 overflow-x-auto rounded-xl border hairline bg-white/40">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead className="border-b hairline text-xs uppercase tracking-wide text-dim">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Variable
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Group
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Note
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {envVars.map((e) => (
                <tr key={e.name}>
                  <td className="px-3 py-2 font-mono text-[12.5px] text-ink">{e.name}</td>
                  <td className="px-3 py-2 text-dim">{e.group}</td>
                  <td className="px-3 py-2 text-body">{e.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <H>Chain 97 scripts</H>
        <ul className="mb-4 space-y-2">
          {chainScripts.map((s) => (
            <li key={s.cmd} className="flex flex-wrap items-center gap-2 text-sm text-body">
              <C>{s.cmd}</C> {s.what}{' '}
              {s.sends ? <Badge tone="pause">Sends testnet txs</Badge> : <Badge tone="neutral">No txs</Badge>}
            </li>
          ))}
        </ul>
      </>
    ),
  },
  {
    id: 'mcp',
    title: 'MCP Tools & Safety Guards',
    body: () => (
      <>
        <P>
          kerb-mcp is the only surface the LLM sees. It registers exactly two tools; every output is a strict Zod
          object.
        </P>
        <div className="mb-6 overflow-x-auto rounded-xl border hairline bg-white/40">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b hairline text-xs uppercase tracking-wide text-dim">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Tool
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Input
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Output
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06] align-top">
              <tr>
                <td className="px-3 py-2 font-mono text-[12.5px] text-ink">kerb_spend_b402</td>
                <td className="px-3 py-2 text-body">
                  url (http/https), purposeHash (bytes32), maxExpectedPrice (integer string)
                </td>
                <td className="px-3 py-2 text-body">
                  status SETTLED | APPROVAL_NEEDED | DEFERRED, txHash?, reqId?, resource? (≤ 8 KB, untrusted)
                </td>
              </tr>
              <tr>
                <td className="px-3 py-2 font-mono text-[12.5px] text-ink">kerb_status</td>
                <td className="px-3 py-2 text-body">compartmentId (bytes32)</td>
                <td className="px-3 py-2 text-body">active, cooldownSec, nextNonce</td>
              </tr>
            </tbody>
          </table>
        </div>
        <H>Guards before any payment</H>
        <UL>
          <li>
            URL guard: http/https only, no credentials, DNS-resolved private, loopback and link-local hosts refused,
            redirects refused.
          </li>
          <li>
            Price guard: price ≤ <C>maxExpectedPrice</C>, and when <C>KERB_MAX_PRICE_JUMP_BPS</C> is set, price ≤ last
            paid × (1 + bps / 10 000). Otherwise APPROVAL_NEEDED, no tx.
          </li>
          <li>Vendor book: the recipient and category must have a salt. Unknown vendor: APPROVAL_NEEDED, no tx.</li>
          <li>Chain id must match the invoice.</li>
        </UL>
        <H>Fail-closed behaviour</H>
        <UL>
          <li>One payment attempt per call. After a tx is sent the adapter never retries with a new h402.</li>
          <li>
            Any error before payment returns DEFERRED; a refusal or failure after payment returns APPROVAL_NEEDED with
            the txHash for the owner.
          </li>
          <li>
            Tool handlers catch everything and return a fixed safe value. Errors and reasons never reach the model.
          </li>
        </UL>
        <H>Zero secret leakage</H>
        <UL>
          <li>
            kerb-mcp reads only <C>AGENT_PRIVATE_KEY</C> and deletes owner, deployer and merchant keys and{' '}
            <C>OWNER_API_TOKEN</C> from its environment at startup.
          </li>
          <li>It builds no decryptor, and the agent address has no ACL on any policy ciphertext.</li>
          <li>Logs go to stderr and carry messages, never values. stdout carries MCP frames only.</li>
        </UL>
        <H>Client config</H>
        <CodeBlock title="claude_desktop_config.json / MCP client" code={mcpConfig} />
      </>
    ),
  },
  {
    id: 'contracts',
    title: 'Contracts & Passkey Auth',
    body: () => (
      <>
        <ul className="mb-6 space-y-2">
          {contracts.slice(0, 3).map((c) => (
            <li
              key={c.name}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border hairline bg-white/40 px-4 py-2.5"
            >
              <span className="font-medium text-ink">{c.name}</span>
              <AddrLink address={c.address} />
            </li>
          ))}
        </ul>
        <H>KerbVault</H>
        <UL>
          <li>
            Per compartment: <C>euint64</C> per-tx cap, daily budget and spent-in-window; <C>ebool</C> frozen and
            soft-paused latches. Daily window: <C>EPOCH_DURATION</C> = 1 day.
          </li>
          <li>
            <C>spend</C> checks, before any FHE work: emergency pause, session active, sender is the agent signer,
            deadline, nonce, cooldown, and that <C>keccak256(k, h402)</C> was not used.
          </li>
          <li>
            Under FHE: <C>withinTx</C> and <C>withinDay</C> decide <C>select(ok, amt, 0)</C>. Over the per-tx cap
            latches frozen; over the daily budget latches soft-paused. The outcome is never branched on in plaintext.
          </li>
          <li>
            Ciphertexts are readable only by the vault and the owner viewer (plus an optional auditor for settled
            amounts).
          </li>
        </UL>
        <H>SaltedVendorGate</H>
        <UL>
          <li>
            Commitment = <C>keccak256(abi.encode(k, recipient, catId, salt))</C>, stored per policy root. The vendor
            proof is exactly the 32-byte salt.
          </li>
          <li>
            Only the vault can set commitments, through a Passkey-signed <C>setVendorCommitments</C>. A failing gate
            latches the session frozen and moves nothing.
          </li>
        </UL>
        <H>RIP7212PasskeyVerifier and adminChallenge</H>
        <P>
          Every admin call (configure, vendor commitments, unfreeze, emergency pause, auditor, rotate Passkey) needs a
          WebAuthn assertion over:
        </P>
        <CodeBlock
          title="KerbVault.sol"
          code={`adminChallenge(selector, paramsHash) =
  keccak256(abi.encode(ADMIN_DOMAIN, block.chainid, address(this), selector, adminNonce, paramsHash))
// ADMIN_DOMAIN = keccak256("KERB_ADMIN_V1"); adminNonce increments on every success`}
        />
        <P>
          The verifier pins the rpId hash and the exact <C>"origin":"…"</C> field (<C>localhost</C>,{' '}
          <C>http://localhost:5173</C> for this deployment), requires user verification, and checks the P-256 signature
          through the RIP-7212 precompile at <C>0x100</C>. The chain 97 run used a software P-256 key that produces real
          WebAuthn assertions, not a hardware authenticator.
        </P>
      </>
    ),
  },
  {
    id: 'security',
    title: 'Security Model & Threat Boundaries',
    body: () => (
      <>
        <H>Trust boundaries</H>
        <UL>
          <li>
            The LLM is untrusted. It sees tool outputs only: a status, a tx hash and merchant data marked untrusted.
          </li>
          <li>
            The kerb-mcp process holds the agent key and vendor salts. Anyone with OS access to it can read them, so run
            it outside the agent's tool sandbox. The agent key holds gas only and cannot change policy.
          </li>
          <li>
            The owner watcher (packages/api) holds the owner-viewer key. It runs on the owner's machine, never in the
            agent process. Escalations need the owner token.
          </li>
          <li>Policy changes need the owner's Passkey, checked on chain.</li>
        </UL>
        <H>What an attacker gets</H>
        <UL>
          <li>Prompt injection: can ask for a payment; over the cap moves an encrypted 0 and freezes the session.</li>
          <li>
            Injected recipient: refused by the vendor book; a raw tx with a forged salt fails the gate and freezes the
            session.
          </li>
          <li>Replay: blocked by nonce, deadline, cooldown and the used-h402 map.</li>
          <li>
            Side channels: settled and blocked spends differ by about 0.17% gas. A failed vendor gate exits early and is
            visible by design.
          </li>
          <li>
            Bounded feedback: each call still reveals one status (paid or not). That is a few bits per call, not zero.
          </li>
        </UL>
        <H>Known limits</H>
        <P>See docs/AUDIT_SELF_REVIEW.md in the repo for open findings and the BscScan compiler warning review.</P>
      </>
    ),
  },
  {
    id: 'roadmap',
    title: 'Live vs. Roadmap',
    body: () => (
      <>
        <P>
          Live: the three contracts on chain {CHAIN_ID}, kerb-mcp with 2 tools, the adapter guards, the owner watcher
          and this read-only portal. Everything below has no code yet.
        </P>
        <ul className="space-y-2">
          {roadmap.map((r) => (
            <li key={r.item} className="rounded-xl border border-dashed border-black/20 bg-white/25 px-4 py-3">
              <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
                {r.item} <Badge tone="roadmap">Roadmap</Badge>
              </span>
              <span className="text-sm text-body">{r.note}</span>
            </li>
          ))}
        </ul>
      </>
    ),
  },
];

export default function Docs({ section }: { section?: string }) {
  const idx = Math.max(
    0,
    DOCS.findIndex((d) => d.id === section),
  );
  const doc = DOCS[idx]!;
  const prev = DOCS[idx - 1];
  const next = DOCS[idx + 1];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Docs" className="lg:sticky lg:top-24 lg:h-fit">
        <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-[0.14em] text-dim">Docs</p>
        <ul className="flex gap-1 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
          {DOCS.map((d) => (
            <li key={d.id} className="shrink-0">
              <a
                href={href('docs', d.id)}
                aria-current={d.id === doc.id ? 'page' : undefined}
                className={`block rounded-lg px-3 py-2 text-sm transition ${d.id === doc.id ? 'bg-white font-semibold text-ink shadow-sm' : 'text-body hover:bg-white/60 hover:text-ink'}`}
              >
                {d.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <article className="glass min-w-0 rounded-2xl p-6 sm:p-10">
        <h1 id={doc.id} className="mb-6 text-3xl font-semibold tracking-tight text-ink">
          {doc.title}
        </h1>
        <div className="text-[15.5px]">{doc.body()}</div>
        <div className="mt-10 grid gap-3 border-t hairline pt-6 sm:grid-cols-2">
          {prev ? (
            <a href={href('docs', prev.id)} className="btn-glass flex items-center gap-2 rounded-xl px-4 py-3 text-sm">
              <ArrowLeft size={16} aria-hidden />
              <span>
                <span className="block text-xs text-dim">Previous</span>
                <span className="font-medium text-ink">{prev.title}</span>
              </span>
            </a>
          ) : (
            <span />
          )}
          {next && (
            <a
              href={href('docs', next.id)}
              className="btn-glass flex items-center justify-end gap-2 rounded-xl px-4 py-3 text-right text-sm sm:col-start-2"
            >
              <span>
                <span className="block text-xs text-dim">Next</span>
                <span className="font-medium text-ink">{next.title}</span>
              </span>
              <ArrowRight size={16} aria-hidden />
            </a>
          )}
        </div>
      </article>
    </div>
  );
}
