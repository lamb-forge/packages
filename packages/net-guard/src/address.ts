import { isIP } from 'node:net';

/**
 * Is an IP address the public internet? Every spelling of one address gets
 * the same answer: IPv6 is parsed into its eight groups first, so
 * `::ffff:169.254.169.254`, `::ffff:a9fe:a9fe` (how the URL parser writes
 * it) and `0:0:0:0:0:ffff:a9fe:a9fe` are one address, and IPv6 forms that
 * carry an IPv4 address (mapped, compatible, NAT64, 6to4) are judged by
 * that IPv4 address.
 */

/** IPv4 ranges that are not the public internet (RFC 6890 special-purpose
    registry, multicast and the reserved 240/4). [base, prefix length]. */
export const PRIVATE_IPV4_RANGES: ReadonlyArray<readonly [string, number]> = [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private (RFC 1918)
  ['100.64.0.0', 10], // shared address space (CGNAT)
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, cloud metadata (169.254.169.254)
  ['172.16.0.0', 12], // private (RFC 1918)
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.88.99.0', 24], // 6to4 relay anycast
  ['192.168.0.0', 16], // private (RFC 1918)
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + limited broadcast
];

const v4ToInt = (ip: string): number =>
  ip
    .split('.')
    .map(Number)
    .reduce((acc, octet) => ((acc << 8) | octet) >>> 0, 0);

const V4_NETS = PRIVATE_IPV4_RANGES.map(([base, bits]) => {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return { net: (v4ToInt(base) & mask) >>> 0, mask };
});

/** A dotted-quad IPv4 address in a private / reserved range. Expects a
    valid address (`net.isIPv4`); use `isPrivateAddress` for any input. */
export function isPrivateIPv4(ip: string): boolean {
  const n = v4ToInt(ip);
  return V4_NETS.some(({ net, mask }) => (n & mask) >>> 0 === net);
}

/**
 * The eight 16-bit groups of an IPv6 address: zone id (`%eth0`) and
 * brackets removed, an embedded dotted IPv4 tail folded into the last two
 * groups, `::` expanded. Returns `null` when the text is not a valid IPv6
 * address.
 */
export function ipv6Groups(address: string): number[] | null {
  let text = String(address ?? '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0]
    .toLowerCase();
  if (isIP(text) !== 6) return null;
  const dotted = text.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const n = v4ToInt(dotted[1]);
    text =
      text.slice(0, -dotted[1].length) +
      `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const part = (s?: string) =>
    s ? s.split(':').map((g) => parseInt(g, 16)) : [];
  const left = part(head);
  const right = part(tail);
  const zeros =
    tail === undefined ? [] : Array(8 - left.length - right.length).fill(0);
  const groups = [...left, ...zeros, ...right];
  if (
    groups.length !== 8 ||
    groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)
  ) {
    return null;
  }
  return groups;
}

const v4FromGroups = (hi: number, lo: number): string =>
  `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

/**
 * The IPv4 address an IPv6 address carries, when it is one of the forms
 * that reach an IPv4 host: IPv4-mapped `::ffff:a.b.c.d`, IPv4-compatible
 * `::a.b.c.d`, NAT64 `64:ff9b::a.b.c.d` and 6to4 `2002:aabb:ccdd::`.
 */
export function embeddedIPv4(address: string): string | null {
  const g = ipv6Groups(address);
  if (!g) return null;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    if (g5 === 0xffff || (g5 === 0 && (g6 !== 0 || g7 > 1))) {
      return v4FromGroups(g6, g7);
    }
    return null;
  }
  if (g0 === 0x64 && g1 === 0xff9b && !g2 && !g3 && !g4 && !g5) {
    return v4FromGroups(g6, g7);
  }
  if (g0 === 0x2002) return v4FromGroups(g1, g2);
  return null;
}

/** An IPv6 address that is not plainly the public internet. Invalid text
    counts as private (fail closed). */
export function isPrivateIPv6(address: string): boolean {
  const g = ipv6Groups(address);
  if (!g) return true;
  const [g0, g1, g2, g3, g4] = g;
  const carried = embeddedIPv4(address);
  /* ::/80 - unspecified, loopback, IPv4-compatible and IPv4-mapped: the
     embedded IPv4 address decides; :: and ::1 are private. */
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    return carried ? isPrivateIPv4(carried) : true;
  }
  /* 64:ff9b::/96 well-known NAT64 - the embedded IPv4 address decides. */
  if (g0 === 0x64 && g1 === 0xff9b && carried) {
    return isPrivateIPv4(carried);
  }
  /* Only global unicast 2000::/3 is public: ULA fc00::/7, link-local
     fe80::/10, site-local fec0::/10, multicast ff00::/8, discard 100::/64,
     local-use NAT64 64:ff9b:1::/48 ... are refused. */
  if ((g0 & 0xe000) !== 0x2000) return true;
  /* Inside 2000::/3: IETF protocol assignments 2001::/23 (Teredo,
     benchmarking, ORCHID), documentation 2001:db8::/32 and 3fff::/20. */
  if (g0 === 0x2001 && (g1 < 0x200 || g1 === 0xdb8)) return true;
  if ((g0 & 0xfff0) === 0x3ff0) return true;
  /* 6to4 2002::/16 - the embedded IPv4 address decides. */
  if (g0 === 0x2002 && carried) return isPrivateIPv4(carried);
  return false;
}

/**
 * True for every address that is not plainly the public internet:
 * loopback, private, link-local (cloud metadata 169.254.169.254), CGNAT,
 * reserved, documentation, benchmarking, multicast, IPv6 ULA / link-local /
 * site-local, and IPv6 forms that embed one of those IPv4 addresses.
 *
 * Takes an IP address as text (brackets and an IPv6 zone id are allowed).
 * Anything that is not a valid IP address - a host name, `2130706433`,
 * `0177.0.0.1`, an empty string - is `true` (fail closed): resolve names
 * first (`publicOnlyLookup`) or parse URLs with `new URL()`, which writes
 * every IPv4 spelling as a dotted quad.
 */
export function isPrivateAddress(address: string): boolean {
  const ip = String(address ?? '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  const family = isIP(ip.split('%')[0]);
  if (family === 4) return isPrivateIPv4(ip);
  if (family === 6) return isPrivateIPv6(ip);
  return true;
}

/** `!isPrivateAddress(address)` - a valid IP address on the public internet. */
export const isPublicAddress = (address: string): boolean =>
  !isPrivateAddress(address);

/** True when the text is an IP address literal (brackets / zone allowed). */
export function isIpLiteral(host: string): boolean {
  const ip = String(host ?? '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];
  return isIP(ip) !== 0;
}

/**
 * Reads the legacy IPv4 spellings `inet_aton` (and so `getaddrinfo`,
 * `ping`, `curl`) accepts: 1 to 4 parts, each decimal, octal (`0177`) or
 * hex (`0x7f`) - `2130706433`, `0x7f.1`, `127.1`, `0177.0.0.1` are all
 * 127.0.0.1. Returns the dotted quad, or `null` when the text is not such
 * a spelling. Useful for host names that never went through `new URL()`
 * (a database host, an SMTP host typed into a form).
 */
export function parseLegacyIPv4(text: string): string | null {
  const host = String(text ?? '').trim().replace(/\.$/, '');
  if (!host) return null;
  const parts = host.split('.');
  if (parts.length > 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    let n: number;
    if (/^0x[0-9a-f]*$/i.test(p)) n = p.length === 2 ? 0 : parseInt(p, 16);
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
    else if (/^(0|[1-9]\d*)$/.test(p)) n = Number(p);
    else return null;
    if (!Number.isFinite(n)) return null;
    nums.push(n);
  }
  const last = nums.pop() as number;
  if (nums.some((n) => n > 255)) return null;
  const lastMax = 2 ** (8 * (4 - nums.length)) - 1;
  if (last > lastMax) return null;
  let value = 0;
  nums.forEach((n, i) => (value += n * 2 ** (8 * (3 - i))));
  value += last;
  return [24, 16, 8, 0].map((s) => Math.floor(value / 2 ** s) % 256).join('.');
}
