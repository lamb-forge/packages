import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AddressRefused,
  hostMatches,
  hostRefusal,
  PrivateTargetRefused,
  publicUrlProblem,
  urlRefusal,
  UrlRefused,
} from '../src';

const WEBHOOK = { allowHttp: false, ports: [443], allowIpLiterals: false };
const SCRAPER = { ports: [80, 443], maxLength: 2048 };

describe('urlRefusal: private and internal targets (EPRIVATE)', () => {
  /* metadata, cluster and loopback targets in every spelling */
  const urls = [
    'http://169.254.169.254/latest/meta-data/',
    'http://169.254.169.254/latest/user-data',
    'http://[::ffff:169.254.169.254]/x',
    'http://[::ffff:a9fe:a9fe]/x',
    'http://[0:0:0:0:0:ffff:a9fe:a9fe]/x',
    'http://[::a9fe:a9fe]/x',
    'http://[64:ff9b::a9fe:a9fe]/x',
    'http://[64:ff9b::169.254.169.254]/x',
    'http://[2002:a9fe:a9fe::]/x',
    'http://[2002:a9fe:a9fe::1]/x',
    'http://[::ffff:7f00:1]/x',
    'http://[::ffff:a00:1]/x',
    'http://[::1]/x',
    'http://[::]/x',
    'http://[fe80::1]/x',
    'http://[fd00::]/x',
    'http://[fd00::1]/x',
    'http://2852039166/x',
    'http://2130706433/x',
    'http://0177.0.0.1/x',
    'http://0x7f.1/x',
    'http://0xa9.0xfe.0xa9.0xfe/x',
    'http://0251.0376.0251.0376/x',
    'http://127.1/x',
    'http://127.0.0.1./x',
    'http://%31%32%37.0.0.1/x',
    'http://0/x',
    'http://0.0.0.0/x',
    'http://10.96.0.1/x',
    'http://127.0.0.1/x',
    'http://router-internal.fission.svc.cluster.local:8889/x',
    'http://router-internal.fission.svc.cluster.local:8889/fission-function/x/y/graphql',
    'http://kubernetes.default.svc/x',
    'http://metadata.internal/x',
    'http://metadata.google.internal/x',
    'http://metadata.google.internal./x',
    'http://localhost:9000/graphql',
    'http://localhost./x',
    'http://LOCALHOST/x',
    'http://Metadata.Google.Internal/x',
    'http://printer.local/x',
    'http://nas.lan/x',
    'http://mongo/x',
  ];
  for (const url of urls) {
    it(`refuses ${url}`, () => {
      const e = urlRefusal(url);
      assert.ok(e instanceof AddressRefused, `${url}: ${e?.message}`);
      assert.equal(e.code, 'EPRIVATE');
      assert.ok(e instanceof PrivateTargetRefused);
    });
  }

  it('an IPv6 zone id in a URL is not even a URL', () =>
    assert.ok(urlRefusal('http://[fe80::1%25eth0]/') instanceof UrlRefused));
});

describe('urlRefusal: the URL itself (EURL)', () => {
  const cases: Array<[string, string]> = [
    ['file:///etc/passwd', 'only http(s) URLs'],
    ['gopher://example.com/', 'only http(s) URLs'],
    ['ftp://example.com/', 'only http(s) URLs'],
    ['https://user:pw@example.com/graphql', 'no credentials in the URL'],
    ['http://a@127.0.0.1/', 'no credentials in the URL'],
    ['http://a@example.com/', 'no credentials in the URL'],
    ['nope', 'not a URL'],
  ];
  for (const [url, problem] of cases) {
    it(`refuses ${url}: ${problem}`, () => {
      const e = urlRefusal(url);
      assert.ok(e instanceof UrlRefused);
      assert.equal(e.code, 'EURL');
      assert.equal(e.message, problem);
      assert.equal(publicUrlProblem(url), problem);
    });
  }

  it('length cap', () =>
    assert.equal(publicUrlProblem(`https://a.example/${'x'.repeat(3000)}`, SCRAPER), 'URL too long'));
});

describe('urlRefusal: public URLs pass', () => {
  for (const url of [
    'https://api.example.com/graphql',
    'http://countries.trevorblades.com/',
    'https://1.1.1.1/graphql',
    'https://[2606:4700:4700::1111]/',
    'https://EXAMPLE.com./x',
    'https://hooks.example.com:8443/x',
  ]) {
    it(`allows ${url}`, () => assert.equal(publicUrlProblem(url), null));
  }
});

describe('options', () => {
  /* webhook / identity-provider profile: https, named host, port 443 */
  it('webhook rules: accepts a public https URL', () => {
    assert.equal(publicUrlProblem('https://hooks.example.com/in?t=1', WEBHOOK), null);
    assert.equal(publicUrlProblem('https://hooks.example.com:443/x', WEBHOOK), null);
    assert.equal(publicUrlProblem('https://securetoken.google.com/x', WEBHOOK), null);
  });
  const webhook: Array<[string, string]> = [
    ['nope', 'not a URL'],
    ['http://hooks.example.com/', 'only https'],
    ['http://a.example', 'only https'],
    ['https://u:p@hooks.example.com/', 'no credentials in the URL'],
    ['https://hooks.example.com:8443/', 'only port 443'],
    ['https://a.example:8443/', 'only port 443'],
    ['https://10.0.0.1/', 'use a host name, not an IP address'],
    ['https://10.0.0.1/jwks', 'use a host name, not an IP address'],
    ['https://[::1]/', 'use a host name, not an IP address'],
    ['https://1.1.1.1/', 'use a host name, not an IP address'],
    ['https://localhost/', 'not a public host'],
    ['https://svc.internal/', 'not a public host'],
    ['https://printer.local/', 'not a public host'],
    ['https://mongo/jwks', 'not a public host'],
    ['https://x.svc.cluster.local/', 'not a public host'],
  ];
  for (const [url, problem] of webhook) {
    it(`webhook rules refuse ${url}: ${problem}`, () =>
      assert.equal(publicUrlProblem(url, WEBHOOK), problem));
  }

  it('an IP literal refused for being a literal keeps EPRIVATE when it is private', () => {
    assert.equal(urlRefusal('https://10.0.0.1/', WEBHOOK)?.code, 'EPRIVATE');
    assert.equal(urlRefusal('https://1.1.1.1/', WEBHOOK)?.code, 'EURL');
  });

  it('scraper ports 80 / 443', () => {
    assert.equal(publicUrlProblem('http://example.com:80/', SCRAPER), null);
    assert.equal(publicUrlProblem('https://example.com/', SCRAPER), null);
    assert.equal(publicUrlProblem('http://example.com:8080/', SCRAPER), 'only ports 80, 443');
  });

  it('allowedHosts: exact and *.suffix (bare suffix too)', () => {
    const o = { allowedHosts: ['api.example.com', '*.trusted.dev'] };
    assert.equal(publicUrlProblem('https://api.example.com/', o), null);
    assert.equal(publicUrlProblem('https://a.b.trusted.dev/', o), null);
    assert.equal(publicUrlProblem('https://trusted.dev/', o), null);
    assert.equal(publicUrlProblem('https://eviltrusted.dev/', o), 'host is not in the allowed list');
    assert.equal(publicUrlProblem('https://other.example.com/', o), 'host is not in the allowed list');
    // an allowed name is still not allowed to be private
    assert.equal(
      urlRefusal('http://10.0.0.1/', { allowedHosts: ['10.0.0.1'] })?.code,
      'EPRIVATE',
    );
    assert.equal(hostMatches('API.example.com.', 'api.example.com'), true);
  });

  it('internalSuffixes adds names', () =>
    assert.equal(publicUrlProblem('https://db.acme-corp.net/', { internalSuffixes: ['acme-corp.net'] }), 'not a public host'));

  it('allowPrivate: true lets private targets through (dev / tests)', () => {
    assert.equal(publicUrlProblem('http://127.0.0.1:8080/', { allowPrivate: true }), null);
    assert.equal(publicUrlProblem('http://mongo.svc.cluster.local/', { allowPrivate: true }), null);
    assert.equal(publicUrlProblem('file:///etc/passwd', { allowPrivate: true }), 'only http(s) URLs');
  });

  it('allowPrivate: a function lets only the addresses it names through', () => {
    const o = { allowPrivate: (ip: string) => ip === '10.0.0.5' };
    assert.equal(publicUrlProblem('http://10.0.0.5/', o), null);
    assert.equal(publicUrlProblem('http://10.0.0.6/', o), 'a private or internal address');
    assert.equal(publicUrlProblem('http://localhost/', o), 'not a public host');
  });
});

describe('hostRefusal (a bare host, never through new URL())', () => {
  for (const host of ['2130706433', '0177.0.0.1', '0x7f.1', '127.1', 'localhost.', '[::1]', 'fe80::1%eth0', 'redis', 'db.internal']) {
    it(`refuses ${host}`, () => assert.equal(hostRefusal(host)?.code, 'EPRIVATE'));
  }
  it('allows a public name and address', () => {
    assert.equal(hostRefusal('db.example.com'), null);
    assert.equal(hostRefusal('8.8.8.8'), null);
    assert.equal(hostRefusal('134744072'), null); // 8.8.8.8
  });
});
