import { isIpLiteral, isPrivateAddress, parseLegacyIPv4 } from './address';
import { AddressRefused, UrlRefused } from './errors';

/** Lets chosen private addresses through: `true` = every private address
    and internal name (local development, tests, a deployment that really
    wants in-cluster reach), a function = only the addresses it returns
    true for (host-name rules still apply). Default: nothing private. */
export type AllowPrivate = boolean | ((address: string) => boolean);

export interface PublicUrlOptions {
  /** Plain `http:` allowed besides `https:`. Default true. */
  allowHttp?: boolean;
  /** Allowed ports (the effective port: 80 / 443 when the URL has none).
      Default: any port. */
  ports?: number[];
  /** A public IP literal (`https://1.1.1.1/`) allowed. Default true; false
      asks for a host name (webhooks, identity providers). */
  allowIpLiterals?: boolean;
  /** Only these hosts: exact names or `*.example.com` (which also matches
      `example.com`). Empty / unset = any public host. */
  allowedHosts?: string[];
  /** More internal name suffixes to refuse, besides the built-in ones. */
  internalSuffixes?: string[];
  /** Longest URL accepted. Default 8192. */
  maxLength?: number;
  /** See `AllowPrivate`. */
  allowPrivate?: AllowPrivate;
}

/** Name suffixes that never mean a public internet host. */
export const INTERNAL_HOST_SUFFIXES: readonly string[] = [
  'localhost',
  'local',
  'localdomain',
  'internal',
  'intranet',
  'svc',
  'cluster.local',
  'lan',
  'home',
  'home.arpa',
  'corp',
  'private',
];

/** Lower-case host without brackets and trailing dots. */
export const normalizeHost = (host: string): string =>
  String(host ?? '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
    .toLowerCase();

/** `host` matches an allow-list entry: exact, or `*.suffix` (subdomains
    and the bare suffix). */
export function hostMatches(host: string, pattern: string): boolean {
  const h = normalizeHost(host);
  const p = String(pattern ?? '').trim().toLowerCase().replace(/\.+$/, '');
  if (!p || !h) return false;
  if (p.startsWith('*.')) {
    const bare = p.slice(2);
    return h === bare || h.endsWith(`.${bare}`);
  }
  return h === p;
}

const privateAllowed = (allow: AllowPrivate | undefined, ip: string) =>
  allow === true || (typeof allow === 'function' && !!allow(ip));

/**
 * Why `host` (a bare host name or IP, no scheme or port) may not be
 * contacted, as an error, or null. Covers IP literals (also the legacy
 * spellings `2130706433`, `0x7f.1`, `0177.0.0.1`) and internal names;
 * a public-looking name can still resolve to a private address - connect
 * through `publicOnlyLookup` / `publicOnlyAgents` for that.
 */
export function hostRefusal(
  rawHost: string,
  options: Pick<
    PublicUrlOptions,
    'allowIpLiterals' | 'internalSuffixes' | 'allowPrivate'
  > = {},
): AddressRefused | UrlRefused | null {
  const host = normalizeHost(rawHost);
  if (!host) return new UrlRefused('no host');
  const legacy = isIpLiteral(host) ? null : parseLegacyIPv4(host);
  const ip = isIpLiteral(host) ? host : legacy;
  if (ip) {
    const isPrivate =
      isPrivateAddress(ip) && !privateAllowed(options.allowPrivate, ip);
    if (options.allowIpLiterals === false) {
      const message = 'use a host name, not an IP address';
      return isPrivate ? new AddressRefused(message) : new UrlRefused(message);
    }
    return isPrivate ? new AddressRefused('a private or internal address') : null;
  }
  if (options.allowPrivate === true) return null;
  const suffixes = [
    ...INTERNAL_HOST_SUFFIXES,
    ...(options.internalSuffixes ?? []),
  ].map((s) => s.toLowerCase().replace(/^\.+|\.+$/g, ''));
  if (
    !host.includes('.') ||
    suffixes.some((s) => host === s || host.endsWith(`.${s}`))
  ) {
    return new AddressRefused('not a public host');
  }
  return null;
}

/**
 * Why `raw` may not be requested, as an error (`UrlRefused` for the URL's
 * shape, `AddressRefused` - code `EPRIVATE` - for a private / internal
 * target), or null. No DNS here: host names are checked on every
 * connection by `publicOnlyLookup`.
 */
export function urlRefusal(
  raw: string | URL,
  options: PublicUrlOptions = {},
): AddressRefused | UrlRefused | null {
  const text = raw instanceof URL ? raw.href : String(raw ?? '');
  if (text.length > (options.maxLength ?? 8192)) {
    return new UrlRefused('URL too long');
  }
  let url: URL;
  try {
    url = raw instanceof URL ? raw : new URL(text);
  } catch {
    return new UrlRefused('not a URL');
  }
  const allowHttp = options.allowHttp !== false;
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    return new UrlRefused(allowHttp ? 'only http(s) URLs' : 'only https');
  }
  if (url.username || url.password) {
    return new UrlRefused('no credentials in the URL');
  }
  const host = normalizeHost(url.hostname);
  if (!host) return new UrlRefused('no host');
  if (options.ports?.length) {
    const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
    if (!options.ports.includes(port)) {
      return new UrlRefused(
        options.ports.length === 1
          ? `only port ${options.ports[0]}`
          : `only ports ${options.ports.join(', ')}`,
      );
    }
  }
  if (
    options.allowedHosts?.length &&
    !options.allowedHosts.some((p) => hostMatches(host, p))
  ) {
    return new UrlRefused('host is not in the allowed list');
  }
  return hostRefusal(host, options);
}

/** `urlRefusal(raw, options)?.message ?? null` - the reason text, or null
    when the URL may be requested. */
export const publicUrlProblem = (
  raw: string | URL,
  options?: PublicUrlOptions,
): string | null => urlRefusal(raw, options)?.message ?? null;
