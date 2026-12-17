import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * SSRF guard for agent-supplied URLs (the URL comes from an LLM that may be prompt-injected).
 * - http/https only, no credentials in URL
 * - host must not resolve to loopback, private, link-local, CGNAT, multicast, or unspecified ranges
 *   (all resolved addresses are checked), unless allowPrivateHosts is set (local demo only)
 * Redirects are refused by the caller (fetch redirect: 'manual').
 */
export class UrlRejected extends Error {
  readonly code = 'URL_REJECTED';
}

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number) as [number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function ipv6Private(ip: string): boolean {
  const s = ip.toLowerCase();
  if (s === '::' || s === '::1') return true;
  if (s.startsWith('::ffff:')) return ipv4Private(s.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s);
}

export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return ipv4Private(ip);
  if (v === 6) return ipv6Private(ip);
  return true;
}

export async function assertSafeUrl(raw: string, opts: { allowPrivateHosts?: boolean } = {}): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UrlRejected('bad url');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new UrlRejected('scheme');
  if (u.username || u.password) throw new UrlRejected('credentials in url');
  if (opts.allowPrivateHosts) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true }).catch(() => []);
  if (addrs.length === 0) throw new UrlRejected('unresolvable host');
  for (const a of addrs) if (isPrivateIp(a.address)) throw new UrlRejected('private address');
  return u;
}

/** Truncate to at most maxBytes of UTF-8 without splitting a code point. */
export function clipUtf8(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString('utf8');
}
