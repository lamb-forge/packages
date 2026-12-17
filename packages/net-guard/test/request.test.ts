import assert from 'node:assert/strict';
import type { LookupAddress } from 'node:dns';
import { createServer, get as httpGet, Server } from 'node:http';
import { get as httpsGet } from 'node:https';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';

import {
  AddressRefused,
  createGuardedFetch,
  guardedFetch,
  guardedRequest,
  publicOnlyAgents,
  publicOnlyAxios,
  redirectHop,
  RequestFailed,
  Resolver,
  safeError,
  UrlRefused,
} from '../src';

/* Tests run against a server on 127.0.0.1, so the guard is told to let
   exactly that address through; every refusal test leaves it out. */
const LOCAL = { allowPrivate: (ip: string) => ip === '127.0.0.1' };

const localDns = ((_h: string, _o: unknown, cb: (e: null, a: LookupAddress[]) => void) =>
  cb(null, [{ address: '127.0.0.1', family: 4 }])) as unknown as Resolver;

let server: Server;
let base = '';
let hits: string[] = [];

before(async () => {
  server = createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const path = (req.url ?? '').split('?')[0];
      switch (path) {
        case '/plain':
          res.setHeader('x-two', ['a', 'b']);
          res.end('hello');
          return;
        case '/big':
          res.end('a'.repeat(100_000));
          return;
        case '/gzip':
          res.setHeader('content-encoding', 'gzip');
          res.end(gzipSync('compressed hello'));
          return;
        case '/br':
          res.setHeader('content-encoding', 'br');
          res.end(brotliCompressSync('brotli hello'));
          return;
        case '/deflate':
          res.setHeader('content-encoding', 'deflate');
          res.end(deflateSync('deflate hello'));
          return;
        case '/bomb':
          res.setHeader('content-encoding', 'gzip');
          res.end(gzipSync(Buffer.alloc(20 * 1024 * 1024)));
          return;
        case '/not-gzip':
          res.setHeader('content-encoding', 'gzip');
          res.end('plain after all');
          return;
        case '/to-metadata':
          res.statusCode = 302;
          res.setHeader('location', 'http://169.254.169.254/latest/meta-data/');
          res.end();
          return;
        case '/to-mapped':
          res.statusCode = 307;
          res.setHeader('location', 'http://[::ffff:a9fe:a9fe]/');
          res.end();
          return;
        case '/to-plain':
          res.statusCode = 302;
          res.setHeader('location', '/plain');
          res.end();
          return;
        case '/see-other':
          res.statusCode = 303;
          res.setHeader('location', '/echo');
          res.end();
          return;
        case '/echo':
          res.setHeader('content-type', 'application/json');
          res.end(
            JSON.stringify({
              method: req.method,
              headers: req.headers,
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
          return;
        case '/slow':
          return; // never answers
        default:
          res.statusCode = 404;
          res.end('missing');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const fresh = () => (hits = []);

describe('guardedRequest: refusals never connect', () => {
  it('the metadata address', async () => {
    await assert.rejects(guardedRequest('http://169.254.169.254/latest/user-data'), AddressRefused);
  });

  it('loopback (the test server itself) without allowPrivate', async () => {
    fresh();
    await assert.rejects(guardedRequest(`${base}/plain`), { code: 'EPRIVATE' });
    assert.deepEqual(hits, []);
  });

  it('a name that resolves to loopback (nip.io style)', async () => {
    fresh();
    const port = (server.address() as AddressInfo).port;
    await assert.rejects(
      guardedRequest(`http://127.0.0.1.nip.io:${port}/plain`, { resolve: localDns }),
      { code: 'EPRIVATE' },
    );
    assert.deepEqual(hits, []);
  });

  it('userinfo, other schemes, internal names', async () => {
    await assert.rejects(guardedRequest('http://a@127.0.0.1/'), UrlRefused);
    await assert.rejects(guardedRequest('file:///etc/passwd'), UrlRefused);
    await assert.rejects(guardedRequest('http://localhost./'), AddressRefused);
    await assert.rejects(guardedRequest('not a url'), UrlRefused);
  });
});

describe('guardedRequest: answers', () => {
  it('reaches an allowed address; headers.get joins', async () => {
    const r = await guardedRequest(`${base}/plain`, LOCAL);
    assert.equal(r.status, 200);
    assert.equal(r.body, 'hello');
    assert.equal(r.cut, false);
    assert.equal(r.headers.get('X-Two'), 'a, b');
    assert.equal(r.headers.get('nope'), null);
    assert.equal(r.redirected, false);
  });

  it('a name resolving to an allowed address', async () => {
    const port = (server.address() as AddressInfo).port;
    const r = await guardedRequest(`http://app.example:${port}/plain`, { ...LOCAL, resolve: localDns });
    assert.equal(r.body, 'hello');
  });

  it('POST with a body: content-length computed, headers sent', async () => {
    const r = await guardedRequest(`${base}/echo`, {
      ...LOCAL,
      method: 'post',
      headers: { 'Content-Type': 'text/plain', 'content-length': '999', 'x-a': ['1', '2'] },
      body: 'héllo',
    });
    const echo = JSON.parse(r.body);
    assert.equal(echo.method, 'POST');
    assert.equal(echo.body, 'héllo');
    assert.equal(echo.headers['content-length'], String(Buffer.byteLength('héllo')));
    assert.equal(echo.headers['x-a'], '1, 2');
  });

  it('the body is cut at maxBytes', async () => {
    const r = await guardedRequest(`${base}/big`, { ...LOCAL, maxBytes: 1000 });
    assert.equal(r.cut, true);
    assert.equal(r.body.length, 1000);
  });

  it('gzip, br and deflate are decoded', async () => {
    assert.equal((await guardedRequest(`${base}/gzip`, LOCAL)).body, 'compressed hello');
    assert.equal((await guardedRequest(`${base}/br`, LOCAL)).body, 'brotli hello');
    assert.equal((await guardedRequest(`${base}/deflate`, LOCAL)).body, 'deflate hello');
    const raw = await guardedRequest(`${base}/gzip`, { ...LOCAL, decompress: false, responseType: 'buffer' });
    assert.ok(Buffer.isBuffer(raw.body));
    assert.equal(raw.body[0], 0x1f);
  });

  it('a decompression bomb is cut at maxBytes of decoded body', async () => {
    const r = await guardedRequest(`${base}/bomb`, { ...LOCAL, maxBytes: 64 * 1024 });
    assert.equal(r.cut, true);
    assert.equal(r.body.length, 64 * 1024);
  });

  it('a body that claims gzip but is not comes back as it is', async () => {
    assert.equal((await guardedRequest(`${base}/not-gzip`, LOCAL)).body, 'plain after all');
  });

  it('an HTTP error status is an answer', async () => {
    const r = await guardedRequest(`${base}/missing`, LOCAL);
    assert.equal(r.status, 404);
    assert.equal(r.body, 'missing');
  });
});

describe('guardedRequest: redirects', () => {
  it('are not followed by default: the 3xx comes back as it is', async () => {
    fresh();
    const r = await guardedRequest(`${base}/to-metadata`, LOCAL);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'http://169.254.169.254/latest/meta-data/');
    assert.deepEqual(hits, ['GET /to-metadata']);
  });

  it('when followed, every hop is checked again (IPv4 and mapped IPv6 metadata)', async () => {
    await assert.rejects(guardedRequest(`${base}/to-metadata`, { ...LOCAL, maxRedirects: 3 }), AddressRefused);
    await assert.rejects(guardedRequest(`${base}/to-mapped`, { ...LOCAL, maxRedirects: 3 }), AddressRefused);
  });

  it('a followed redirect to an allowed target', async () => {
    const r = await guardedRequest(`${base}/to-plain`, { ...LOCAL, maxRedirects: 1 });
    assert.equal(r.body, 'hello');
    assert.equal(r.redirected, true);
    assert.equal(r.url, `${base}/plain`);
  });

  it('303 after POST is a GET without the body', async () => {
    const r = await guardedRequest(`${base}/see-other`, { ...LOCAL, method: 'POST', body: 'x', maxRedirects: 1 });
    const echo = JSON.parse(r.body);
    assert.equal(echo.method, 'GET');
    assert.equal(echo.body, '');
  });

  it('redirectHop drops credentials across origins', () => {
    const hop = redirectHop(new URL('https://a.example/x'), 307, 'https://b.example/y', {
      method: 'POST',
      headers: { authorization: 'Bearer t', cookie: 'c', 'x-keep': '1' },
      body: 'b',
    });
    assert.deepEqual(hop.headers, { 'x-keep': '1' });
    assert.equal(hop.method, 'POST');
    assert.equal(hop.body, 'b');
    const same = redirectHop(new URL('https://a.example/x'), 302, '/z', {
      method: 'GET',
      headers: { authorization: 'Bearer t' },
    });
    assert.equal(same.headers.authorization, 'Bearer t');
    assert.equal(same.url.href, 'https://a.example/z');
  });
});

describe('guardedRequest: failures name no address', () => {
  it('timeout', async () => {
    await assert.rejects(guardedRequest(`${base}/slow`, { ...LOCAL, timeoutMs: 200 }), (e: RequestFailed) => {
      assert.ok(e instanceof RequestFailed);
      assert.equal(e.code, 'ETIMEDOUT');
      return true;
    });
  });

  it('abort signal', async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    await assert.rejects(guardedRequest(`${base}/slow`, { ...LOCAL, signal: ac.signal }), { code: 'ABORT_ERR' });
  });

  it('connection refused', async () => {
    const closed = createServer();
    await new Promise<void>((r) => closed.listen(0, '127.0.0.1', r));
    const port = (closed.address() as AddressInfo).port;
    await new Promise((r) => closed.close(r));
    await assert.rejects(guardedRequest(`http://127.0.0.1:${port}/`, LOCAL), (e: Error) => {
      assert.equal(e.message, 'connection refused');
      assert.doesNotMatch(e.message, /127\.0\.0\.1|\d{4,5}/);
      return true;
    });
  });

  it('safeError keeps refusals and hides the rest', () => {
    const raw = Object.assign(new Error('connect ECONNREFUSED 10.0.0.7:5432'), { code: 'ECONNREFUSED' });
    const e = safeError(raw);
    assert.equal(e.message, 'connection refused');
    assert.equal((e as RequestFailed).cause, raw);
    assert.equal(safeError(Object.assign(new Error('x 10.1.1.1'), { code: 'EPRIVATE' })).message, 'a private or internal address');
    assert.equal(safeError(new Error('boom at 10.0.0.1')).message, 'request failed');
    const refused = new AddressRefused();
    assert.equal(safeError(refused), refused);
  });
});

describe('publicOnlyAgents', () => {
  const getWith = (url: string, agent: unknown) =>
    new Promise<{ status?: number; err?: NodeJS.ErrnoException }>((resolve) => {
      const req = (url.startsWith('https') ? httpsGet : httpGet)(url, { agent: agent as never }, (res) => {
        res.resume();
        resolve({ status: res.statusCode });
      });
      req.on('error', (err) => resolve({ err }));
    });

  it('refuses a private IP literal before connecting (Node skips lookup for literals)', async () => {
    fresh();
    const { httpAgent } = publicOnlyAgents();
    const r = await getWith(`${base}/plain`, httpAgent);
    assert.equal(r.err?.code, 'EPRIVATE');
    assert.deepEqual(hits, []);
  });

  it('refuses https to the IPv6 loopback and the mapped metadata address', async () => {
    const { httpsAgent, httpAgent } = publicOnlyAgents();
    assert.equal((await getWith('https://[::1]:9/', httpsAgent)).err?.code, 'EPRIVATE');
    assert.equal((await getWith('http://[::ffff:a9fe:a9fe]/', httpAgent)).err?.code, 'EPRIVATE');
  });

  it('refuses a name that resolves private', async () => {
    fresh();
    const { httpAgent } = publicOnlyAgents({ resolve: localDns });
    const port = (server.address() as AddressInfo).port;
    assert.equal((await getWith(`http://rebind.example:${port}/plain`, httpAgent)).err?.code, 'EPRIVATE');
    assert.deepEqual(hits, []);
  });

  it('connects to an allowed address', async () => {
    const { httpAgent } = publicOnlyAgents(LOCAL);
    assert.equal((await getWith(`${base}/plain`, httpAgent)).status, 200);
    httpAgent.destroy();
  });

  it('publicOnlyAxios: agents, no redirects, capped, no proxy', () => {
    const o = publicOnlyAxios({ maxBytes: 1024 });
    assert.equal(o.maxRedirects, 0);
    assert.equal(o.maxContentLength, 1024);
    assert.equal(o.maxBodyLength, 1024);
    assert.equal(o.proxy, false);
    assert.ok(o.httpAgent && o.httpsAgent);
  });
});

describe('guardedFetch', () => {
  const localFetch = createGuardedFetch(LOCAL);

  it('refuses private targets', async () => {
    await assert.rejects(guardedFetch('http://169.254.169.254/'), { code: 'EPRIVATE' });
    await assert.rejects(guardedFetch(`${base}/plain`), { code: 'EPRIVATE' });
    await assert.rejects(guardedFetch(new URL('http://[::ffff:7f00:1]/')), { code: 'EPRIVATE' });
  });

  it('a standard Response with a streamed body', async () => {
    const r = await localFetch(`${base}/plain`);
    assert.ok(r instanceof Response);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'hello');
  });

  it('POST JSON through a Request', async () => {
    const r = await localFetch(
      new Request(`${base}/echo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}' }),
    );
    const echo = (await r.json()) as { method: string; body: string };
    assert.equal(echo.method, 'POST');
    assert.equal(echo.body, '{"a":1}');
  });

  it('gzip is decoded', async () => {
    assert.equal(await (await localFetch(`${base}/gzip`)).text(), 'compressed hello');
  });

  it('a body over maxBytes errors the stream', async () => {
    const small = createGuardedFetch({ ...LOCAL, maxBytes: 1000 });
    const r = await small(`${base}/big`);
    await assert.rejects(r.text());
  });

  it('redirects are not followed; redirect: error rejects', async () => {
    fresh();
    const r = await localFetch(`${base}/to-metadata`);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'http://169.254.169.254/latest/meta-data/');
    assert.deepEqual(hits, ['GET /to-metadata']);
    await assert.rejects(localFetch(`${base}/to-metadata`, { redirect: 'error' }), { code: 'EREDIRECT' });
  });
});
