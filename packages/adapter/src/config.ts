import { readFileSync } from 'node:fs';

import { fallback, http, type Address, type Transport } from 'viem';
import { z } from 'zod';

/**
 * Agent-side configuration: KERB_PROFILE (config/profiles/*.json) and RPC failover.
 * Errors name the rule that failed, never a value from the environment.
 */
export const Profile = z
  .object({
    name: z.enum(['retail', 'enterprise']),
    description: z.string(),
    allowPrivateHosts: z.boolean(),
    requireEscalation: z.boolean(),
    maxPriceJumpBps: z.number().int().min(0).max(100_000),
    maxPriceJumpBpsCeiling: z.number().int().min(0).max(100_000),
    minRpcUrls: z.number().int().min(1).max(10),
    requireWarmup: z.boolean(),
    sponsorOnly: z.boolean(),
    /** Every vendor book entry must list the origins it serves invoices from (VendorEntry.origins). */
    requireVendorOrigins: z.boolean(),
  })
  .strict();
export type Profile = z.infer<typeof Profile>;

export function loadProfile(name = 'retail'): Profile {
  if (!/^[a-z]+$/.test(name)) throw new Error('KERB_PROFILE must be retail or enterprise');
  let raw: string;
  try {
    raw = readFileSync(new URL(`../../../config/profiles/${name}.json`, import.meta.url), 'utf8');
  } catch {
    throw new Error('KERB_PROFILE must be retail or enterprise');
  }
  return Profile.parse(JSON.parse(raw));
}

/** Enforce the profile's vendor book rules. Throws naming the rule, never a vendor or salt. */
export function checkVendorBook(
  profile: Profile,
  book: { allHaveOrigins(excludeAddresses?: readonly Address[]): boolean },
  excludeAddresses?: readonly Address[],
): void {
  if (profile.requireVendorOrigins && !book.allHaveOrigins(excludeAddresses)) {
    throw new Error(`kerb config rejected: ${profile.name}: every KERB_VENDOR_BOOK entry needs "origins"`);
  }
}

/** BSC_TESTNET_RPC_URLS (comma separated, tried in order) wins over BSC_TESTNET_RPC_URL; else the given default. */
export function rpcUrls(env: NodeJS.ProcessEnv, fallbackUrl: string): string[] {
  const list = (env.BSC_TESTNET_RPC_URLS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const urls = list.length ? list : [env.BSC_TESTNET_RPC_URL || fallbackUrl];
  for (const u of urls) {
    const p = new URL(u).protocol;
    if (p !== 'https:' && p !== 'http:') throw new Error('RPC URLs must be http(s)');
  }
  return urls;
}

/**
 * For logs: replace every http(s) URL in a message with its origin (scheme, host, port). Path, query, fragment and
 * userinfo are dropped, because RPC and paymaster URLs often carry an API key there. Unparseable URLs become '[url]'.
 */
export function redactUrls(s: string): string {
  return s.replace(/https?:\/\/[^\s"'<>]+/g, (m) => {
    try {
      return new URL(m).origin;
    } catch {
      return '[url]';
    }
  });
}

/** One URL: plain http transport. Several: viem fallback, in the given order, moving on when one fails. */
export function rpcTransport(urls: string[]): Transport {
  if (urls.length === 1) return http(urls[0]);
  return fallback(
    urls.map((u) => http(u, { retryCount: 1, timeout: 15_000 })),
    { rank: false, retryCount: 1 },
  );
}

export interface AgentSettings {
  profile: Profile;
  rpcUrls: string[];
  allowPrivateHosts: boolean;
  maxPriceJumpBps: number;
  escalation: { apiUrl: string; token: string } | undefined;
  paymasterUrl: string | undefined;
  sponsorOnly: boolean;
  warmup: boolean;
}

/** Resolve and enforce kerb-mcp settings against the selected profile. Throws listing every violated rule. */
export function resolveAgentSettings(env: NodeJS.ProcessEnv, defaultRpc: string): AgentSettings {
  const profile = loadProfile(env.KERB_PROFILE || 'retail');
  const urls = rpcUrls(env, defaultRpc);
  const bad: string[] = [];

  const apiUrl = env.KERB_API_URL;
  const token = env.KERB_ADAPTER_API_TOKEN;
  if (Boolean(apiUrl) !== Boolean(token)) bad.push('set both KERB_API_URL and KERB_ADAPTER_API_TOKEN, or neither');
  if (profile.requireEscalation && !(apiUrl && token)) bad.push(`${profile.name}: KERB_API_URL and KERB_ADAPTER_API_TOKEN are required`);

  const allowPrivateHosts = env.KERB_ALLOW_PRIVATE_HOSTS === '1';
  if (allowPrivateHosts && !profile.allowPrivateHosts) bad.push(`${profile.name}: KERB_ALLOW_PRIVATE_HOSTS=1 is not allowed`);

  const jump = env.KERB_MAX_PRICE_JUMP_BPS ? Number(env.KERB_MAX_PRICE_JUMP_BPS) : profile.maxPriceJumpBps;
  if (!Number.isInteger(jump) || jump < 0) bad.push('KERB_MAX_PRICE_JUMP_BPS must be a non-negative integer');
  else if (jump > profile.maxPriceJumpBpsCeiling) bad.push(`${profile.name}: KERB_MAX_PRICE_JUMP_BPS above ${profile.maxPriceJumpBpsCeiling}`);

  if (urls.length < profile.minRpcUrls) bad.push(`${profile.name}: at least ${profile.minRpcUrls} RPC URLs in BSC_TESTNET_RPC_URLS`);

  const warmup = env.KERB_SKIP_WARMUP !== '1';
  if (!warmup && profile.requireWarmup) bad.push(`${profile.name}: KERB_SKIP_WARMUP=1 is not allowed`);

  const paymasterUrl = env.KERB_PAYMASTER_RPC_URL || undefined;
  const sponsorOnly = env.KERB_SPONSOR_ONLY === '1' || profile.sponsorOnly;
  if (sponsorOnly && !paymasterUrl) bad.push('KERB_SPONSOR_ONLY needs KERB_PAYMASTER_RPC_URL');

  if (bad.length) throw new Error(`kerb config rejected: ${bad.join('; ')}`);
  return {
    profile,
    rpcUrls: urls,
    allowPrivateHosts,
    maxPriceJumpBps: jump,
    escalation: apiUrl && token ? { apiUrl, token } : undefined,
    paymasterUrl,
    sponsorOnly,
    warmup,
  };
}
