import assert from 'node:assert/strict';
import type { LookupAddress } from 'node:dns';
import { describe, it } from 'node:test';

import {
  AddressRefused,
  createPublicOnlyLookup,
  pinnedLookup,
  publicOnlyLookup,
  resolvePublic,
  Resolver,
} from '../src';

/** A fake dns.lookup that answers `answer` for every name. */
const fakeDns = (answer: LookupAddress[] | Error): Resolver =>
  ((_host: string, _opts: unknown, cb: (...a: unknown[]) => void) =>
    answer instanceof Error ? cb(answer, []) : cb(null, answer)) as unknown as Resolver;

/** A fake dns.lookup with a table of names. */
const dnsTable = (table: Record<string, LookupAddress[]>): Resolver =>
  ((host: string, _opts: unknown, cb: (...a: unknown[]) => void) =>
    table[host]
      ? cb(null, table[host])
      : cb(Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' }), [])) as unknown as Resolver;

type Answer = { err: NodeJS.ErrnoException | null; address: unknown; family?: number };
const ask = (lookup: ReturnType<typeof createPublicOnlyLookup>, host: string, all = false) =>
  new Promise<Answer>((resolve) =>
    lookup(host, all ? { all: true } : {}, (err, address, family) => resolve({ err, address, family })),
  );

describe('publicOnlyLookup', () => {
  it('refuses a name that now answers a private address (rebinding, mapped spelling)', async () => {
    const r = await new Promise<Answer>((resolve) =>
      publicOnlyLookup('rebind.example', {}, (err, address) => resolve({ err, address }),
        fakeDns([{ address: '::ffff:a9fe:a9fe', family: 6 }])),
    );
    assert.equal(r.err?.code, 'EPRIVATE');
    assert.ok(r.err instanceof AddressRefused);
    assert.doesNotMatch(r.err.message, /a9fe|169\.254/, 'never echoes the internal address');
  });

  it('passes a public answer through (single form)', async () => {
    const r = await new Promise<Answer>((resolve) =>
      publicOnlyLookup('example.com', {}, (err, address, family) => resolve({ err, address, family }),
        fakeDns([{ address: '93.184.215.14', family: 4 }])),
    );
    assert.equal(r.err, null);
    assert.equal(r.address, '93.184.215.14');
    assert.equal(r.family, 4);
  });

  it('refuses the host when ONE answer among public ones is private', async () => {
    const lookup = createPublicOnlyLookup({
      resolve: fakeDns([
        { address: '93.184.215.14', family: 4 },
        { address: '2606:4700:4700::1111', family: 6 },
        { address: '169.254.169.254', family: 4 },
      ]),
    });
    assert.equal((await ask(lookup, 'rr.example')).err?.code, 'EPRIVATE');
  });

  it('*.nip.io style names that resolve private are refused', async () => {
    const lookup = createPublicOnlyLookup({
      resolve: dnsTable({
        '169.254.169.254.nip.io': [{ address: '169.254.169.254', family: 4 }],
        '10.0.0.1.nip.io': [{ address: '10.0.0.1', family: 4 }],
        'app.127.0.0.1.sslip.io': [{ address: '127.0.0.1', family: 4 }],
        '1.1.1.1.nip.io': [{ address: '1.1.1.1', family: 4 }],
      }),
    });
    for (const host of ['169.254.169.254.nip.io', '10.0.0.1.nip.io', 'app.127.0.0.1.sslip.io']) {
      assert.equal((await ask(lookup, host)).err?.code, 'EPRIVATE', host);
    }
    assert.equal((await ask(lookup, '1.1.1.1.nip.io')).address, '1.1.1.1');
  });

  it('all: true gets every answer', async () => {
    const list = [
      { address: '93.184.215.14', family: 4 },
      { address: '2606:2800:220:1::1', family: 6 },
    ];
    const r = await ask(createPublicOnlyLookup({ resolve: fakeDns(list) }), 'x.example', true);
    assert.deepEqual(r.address, list);
  });

  it('no answer is refused; DNS errors are passed on', async () => {
    assert.equal((await ask(createPublicOnlyLookup({ resolve: fakeDns([]) }), 'x.example')).err?.code, 'EPRIVATE');
    const notFound = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    assert.equal((await ask(createPublicOnlyLookup({ resolve: fakeDns(notFound) }), 'x.example')).err?.code, 'ENOTFOUND');
  });

  it('allowPrivate function lets only the named address through', async () => {
    const lookup = createPublicOnlyLookup({
      allowPrivate: (ip) => ip === '10.0.0.5',
      resolve: dnsTable({
        'ok.example': [{ address: '10.0.0.5', family: 4 }],
        'no.example': [{ address: '10.0.0.6', family: 4 }],
      }),
    });
    assert.equal((await ask(lookup, 'ok.example')).address, '10.0.0.5');
    assert.equal((await ask(lookup, 'no.example')).err?.code, 'EPRIVATE');
  });
});

describe('resolvePublic + pinnedLookup', () => {
  it('pins the first address when every answer is public', async () => {
    const a = await resolvePublic('hooks.example.com', {
      resolve: fakeDns([
        { address: '93.184.216.34', family: 4 },
        { address: '2606:2800:220:1::1', family: 6 },
      ]),
    });
    assert.deepEqual(a, { address: '93.184.216.34', family: 4 });
  });

  it('refuses the host when ANY answer is private', async () => {
    await assert.rejects(
      resolvePublic('rebind.example.com', {
        resolve: fakeDns([
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.5', family: 4 },
        ]),
      }),
      { code: 'EPRIVATE' },
    );
  });

  it('refuses no answer and passes DNS errors on', async () => {
    await assert.rejects(resolvePublic('x.example.com', { resolve: fakeDns([]) }), { code: 'EPRIVATE' });
    const notFound = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    await assert.rejects(resolvePublic('x.example.com', { resolve: fakeDns(notFound) }), { code: 'ENOTFOUND' });
  });

  it('pinnedLookup always answers the pinned address, in both callback shapes', () => {
    const lookup = pinnedLookup({ address: '93.184.216.34', family: 4 });
    const calls: unknown[][] = [];
    lookup('evil.example.com', {}, (...a) => calls.push(a));
    lookup('evil.example.com', { all: true }, (...a) => calls.push(a));
    assert.deepEqual(calls[0], [null, '93.184.216.34', 4]);
    assert.deepEqual(calls[1], [null, [{ address: '93.184.216.34', family: 4 }]]);
  });
});
