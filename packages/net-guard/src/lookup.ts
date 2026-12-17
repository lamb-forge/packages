import { lookup as dnsLookup, LookupAddress, LookupOptions } from 'node:dns';

import { isPrivateAddress } from './address';
import { AddressRefused } from './errors';
import type { AllowPrivate } from './url';

/** `dns.lookup` - or a fake with the same callback shape in tests. */
export type Resolver = typeof dnsLookup;

/** The callback a `lookup` option of http / https / net / tls gets. */
export type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** A `dns.lookup`-compatible function for `http.Agent`, `https.request`,
    `net.connect`, `tls.connect`, axios agents... */
export type LookupFunction = (
  hostname: string,
  options: LookupOptions,
  callback: LookupCallback,
) => void;

export interface PublicLookupOptions {
  /** See `AllowPrivate`. */
  allowPrivate?: AllowPrivate;
  /** The resolver to ask. Default `dns.lookup`. */
  resolve?: Resolver;
}

const refused = (address: string, allow: AllowPrivate | undefined) =>
  isPrivateAddress(address) &&
  !(allow === true || (typeof allow === 'function' && !!allow(address)));

/**
 * A lookup that resolves the name ONCE per connection, with every record
 * (`all: true`), and refuses the host with `AddressRefused` (code
 * `EPRIVATE`) when ANY answer is private - a round-robin could otherwise
 * hand out the private one on the next connection. The socket connects to
 * exactly the addresses checked here, so a name that answers public to a
 * pre-check and private to the connection (DNS rebinding) cannot get in:
 * the check and the connection are the same lookup.
 *
 * Node does not call `lookup` for IP literals: check the URL first
 * (`urlRefusal`) or use `publicOnlyAgents`, which also refuses private IP
 * literals.
 */
export function createPublicOnlyLookup(
  options: PublicLookupOptions = {},
): LookupFunction {
  const resolve = options.resolve ?? dnsLookup;
  return (hostname, lookupOptions, callback) => {
    resolve(
      hostname,
      { ...(lookupOptions ?? {}), all: true },
      (err: NodeJS.ErrnoException | null, addresses: unknown) => {
        if (err) {
          callback(err, []);
          return;
        }
        const list = (Array.isArray(addresses) ? addresses : []) as LookupAddress[];
        if (!list.length) {
          callback(new AddressRefused('the host has no address'), []);
          return;
        }
        if (list.some((a) => refused(a.address, options.allowPrivate))) {
          callback(
            new AddressRefused('the host resolves to a private or internal address'),
            [],
          );
          return;
        }
        if (lookupOptions?.all) {
          callback(null, list);
          return;
        }
        callback(null, list[0].address, list[0].family);
      },
    );
  };
}

const defaultLookup = createPublicOnlyLookup();

/**
 * `createPublicOnlyLookup()` with `dns.lookup`; the optional 4th argument
 * is the resolver (tests hand in a fake), as in the first copies.
 */
export function publicOnlyLookup(
  hostname: string,
  options: LookupOptions,
  callback: LookupCallback,
  resolve?: Resolver,
): void {
  const lookup = resolve ? createPublicOnlyLookup({ resolve }) : defaultLookup;
  lookup(hostname, options, callback);
}

/**
 * Resolve a host and return its first address - only when EVERY answer is
 * public. Pair it with `pinnedLookup` to connect to exactly that address.
 */
export function resolvePublic(
  hostname: string,
  options: PublicLookupOptions = {},
): Promise<LookupAddress> {
  const lookup = createPublicOnlyLookup(options);
  return new Promise<LookupAddress>((resolve, reject) =>
    lookup(hostname, { all: true, verbatim: true } as LookupOptions, (err, list) =>
      err ? reject(err) : resolve((list as LookupAddress[])[0]),
    ),
  );
}

/** A lookup that always answers the address that was checked - a second
    DNS answer cannot rebind the connection. TLS still verifies the
    certificate against the URL's host name. */
export function pinnedLookup(pinned: LookupAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if (options?.all) {
      callback(null, [pinned]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };
}
