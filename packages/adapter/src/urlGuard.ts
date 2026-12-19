import { lookup as lookupCb, type LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';

import { Agent } from 'undici';

/**
 * SSRF guard for agent-supplied URLs (the URL comes from an LLM that may be prompt-injected).
 * - http/https only, no credentials in URL
 * - host must not resolve to loopback, private, link-local, CGNAT, multicast, or unspecified ranges
 *   (all resolved addresses are checked), unless allowPrivateHosts is set (local demo only)
 * - the same check runs again at connect time (safeDispatcher), so a DNS answer that changes between the
 *   check and the request (DNS rebinding) cannot reach a private address
 * Redirects are refused by the caller (fetch redirect: 'manual').
 */
export class UrlRejected extends Error {
  readonly code = 'URL_REJECTED';
}

function ipv4Private(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  // anything that is not four decimal octets is treated as private (fail closed)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b, c] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/** Expand an IPv6 literal to 8 hextets (zone id stripped, trailing dotted IPv4 folded in). null if malformed. */
function expandIpv6(ip: string): number[] | null {
  let s = ip.toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  const dotted = s.match(/^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (dotted) {
    const o = dotted.slice(2, 6).map(Number) as [number, number, number, number];
    if (o.some((n) => n > 255)) return null;
    s = `${dotted[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const split = (p: string) => (p === '' ? [] : p.split(':'));
  const head = split(halves[0]!);
  const tail = halves.length === 2 ? split(halves[1]!) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const out: number[] = [];
  for (const p of [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]) {
    if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
    out.push(parseInt(p, 16));
  }
  return out;
}

function ipv6Private(ip: string): boolean {
  const h = expandIpv6(ip);
  if (!h) return true;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h as [number, number, number, number, number, number, number, number];
  const v4 = (hi: number, lo: number) => `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
  const first4Zero = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0;
  if (first4Zero && h4 === 0 && h5 === 0) return true; // ::, ::1 and the deprecated IPv4-compatible ::/96
  if (first4Zero && h4 === 0 && h5 === 0xffff) return ipv4Private(v4(h6, h7)); // ::ffff:0:0/96 IPv4-mapped
  if (first4Zero && h4 === 0xffff && h5 === 0) return true; // ::ffff:0:0:0/96 (SIIT)
  if (h0 === 0x64 && h1 === 0xff9b) {
    if (h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) return ipv4Private(v4(h6, h7)); // 64:ff9b::/96 NAT64
    return true; // 64:ff9b:1::/48 local-use NAT64
  }
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true; // 100::/64 discard
  if (h0 === 0x2002) return ipv4Private(v4(h1, h2)); // 2002::/16 6to4
  if (h0 === 0x2001 && h1 < 0x0200) return true; // 2001::/23 IETF special (incl. Teredo 2001::/32)
  if (h0 === 0x2001 && h1 === 0x0db8) return true; // 2001:db8::/32 documentation
  if ((h0 & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((h0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((h0 & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((h0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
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

/** Resolves a hostname to every address (all: true). Injectable so tests can simulate a rebinding answer. */
export type HostResolver = (
  hostname: string,
  cb: (err: NodeJS.ErrnoException | null, addrs: LookupAddress[]) => void,
) => void;

const systemResolver: HostResolver = (hostname, cb) => lookupCb(hostname, { all: true, verbatim: true }, cb);

/**
 * `lookup` hook for the socket connect: resolves the host itself and fails if ANY resolved address is private.
 * The connection then goes to an address that passed the check, never to a second, unchecked DNS answer.
 */
export function guardedLookup(resolve: HostResolver = systemResolver): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, (err, addrs) => {
      if (err) return callback(err, '', 0);
      if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) {
        return callback(
          Object.assign(new UrlRejected('private address at connect'), { errno: 0, syscall: 'lookup' }) as never,
          '',
          0,
        );
      }
      const family = options.family === 4 || options.family === 6 ? options.family : 0;
      const usable = family ? addrs.filter((a) => a.family === family) : addrs;
      if (usable.length === 0)
        return callback(Object.assign(new UrlRejected('no address for family'), { syscall: 'lookup' }) as never, '', 0);
      if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, usable);
      callback(null, usable[0]!.address, usable[0]!.family);
    });
  };
}

/** undici dispatcher for merchant fetches: every new connection re-checks its resolved address (see guardedLookup). */
export function safeDispatcher(opts: { allowPrivateHosts?: boolean; resolve?: HostResolver } = {}): Agent {
  return new Agent(opts.allowPrivateHosts ? {} : { connect: { lookup: guardedLookup(opts.resolve) } });
}

/** Truncate to at most maxBytes of UTF-8 without splitting a code point. */
export function clipUtf8(text: string, maxBytes: number): string {
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) return text;
  let end = maxBytes;
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end--;
  return buf.subarray(0, end).toString('utf8');
}
