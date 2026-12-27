import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { firstValueFrom, lastValueFrom } from 'rxjs';

import { authConfigFromEnv, createTokenVerifier, LambforgeAuthError } from '../src/auth';
import { lambforgeSignIn, SignInError } from '../src/sign-in';

const PID = 'a'.repeat(24);
const OTHER = 'b'.repeat(24);
const CLIENT = 'lfacl_1';
const SITE = 'https://app.example.com';
const ISSUER = `https://auth.lambforge.com/p/${PID}`;

type Claims = Record<string, unknown>;
let server: Server;
let jwksUrl = '';
let sign: (claims: Claims, o: { iss?: string; aud: string; typ?: string; exp?: string }) => Promise<string>;

before(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  server = createServer((_, res) => res.end(JSON.stringify({ keys: [jwk] })));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  jwksUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/jwks`;
  sign = (claims, { iss = ISSUER, aud, typ, exp = '15m' }) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1', ...(typ ? { typ } : {}) })
      .setIssuer(iss)
      .setAudience(aud)
      .setSubject('u1')
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey);
});
after(() => server.close());

const refusedAs = (code: string) => (e: LambforgeAuthError) => e.code === code;

describe('auth: the sign-in page of a project', () => {
  const who = { email: 'a@b.c', email_verified: true, amr: ['mfa', 'otp'], idp: 'google.com', auth_time: 100 };

  it('accepts its access token and says who it is', async () => {
    const verify = createTokenVerifier({ issuer: ISSUER, jwksUrl });
    const p = await firstValueFrom(verify(await sign(who, { aud: ISSUER, typ: 'at+jwt' })));
    assert.deepEqual(
      [p.uid, p.email, p.emailVerified, p.secondFactor, p.signInProvider, p.authTime],
      ['u1', 'a@b.c', true, true, 'google.com', 100],
    );
  });

  it('says until when somebody may administer', async () => {
    const verify = createTokenVerifier({ issuer: ISSUER, jwksUrl });
    const of = async (over: object) => {
      const p = await firstValueFrom(verify(await sign({ ...who, ...over }, { aud: ISSUER, typ: 'at+jwt' })));
      return [p.confirmSeconds, p.confirmedUntil];
    };
    assert.deepEqual(await of({}), [43200, 100 + 43200]);
    assert.deepEqual(await of({ confirm_max_age: 3600 }), [3600, 3700]);
    // one step, no time of the sign-in, an AI connection: never
    assert.deepEqual(await of({ amr: ['user'] }), [43200, undefined]);
    assert.deepEqual(await of({ auth_time: undefined }), [43200, undefined]);
    const lf_mcp = { cid: 'c', pid: PID, lambda: 'mcp', scope: 'READ' };
    assert.deepEqual(await of({ lf_mcp }), [43200, undefined]);
  });

  it("refuses the ID token, another project's token (same key) and an old one", async () => {
    const verify = createTokenVerifier({ issuer: ISSUER, jwksUrl });
    const other = ISSUER.replace(PID, OTHER);
    for (const token of [
      await sign(who, { aud: CLIENT }),
      await sign(who, { aud: ISSUER }),
      await sign(who, { iss: other, aud: other, typ: 'at+jwt' }),
      await sign(who, { iss: other, aud: ISSUER, typ: 'at+jwt' }),
      await sign(who, { aud: ISSUER, typ: 'at+jwt', exp: '-1m' }),
      'garbage',
    ]) {
      await assert.rejects(firstValueFrom(verify(token)), refusedAs('invalid-token'));
    }
  });

  it('keys that can not be read are not a bad token', async () => {
    const good = await sign(who, { aud: ISSUER, typ: 'at+jwt' });
    const broken = createServer((_, res) => res.writeHead(502).end('no'));
    await new Promise<void>((r) => broken.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(broken.address() as AddressInfo).port}/jwks`;
    const read = () => firstValueFrom(createTokenVerifier({ issuer: ISSUER, jwksUrl: url })(good));
    await assert.rejects(read(), refusedAs('keys-unavailable'));
    await new Promise((r) => broken.close(r));
    await assert.rejects(read(), refusedAs('keys-unavailable'));
  });

  it('a token signed by somebody else for our accounts opens nothing', async () => {
    const other = await sign(who, { iss: 'https://securetoken.google.com/graphql-server-9e3db', aud: 'graphql-server-9e3db', typ: 'at+jwt' });
    await assert.rejects(firstValueFrom(createTokenVerifier({ issuer: ISSUER, jwksUrl })(other)), refusedAs('invalid-token'));
  });

  it('the server settings: one JSON with the issuer; missing or wrong = says so', () => {
    assert.deepEqual(authConfigFromEnv({ LAMBFORGE_AUTH: JSON.stringify({ issuer: ISSUER, clientId: CLIENT }) }), { issuer: ISSUER });
    assert.throws(() => authConfigFromEnv({}), /LAMBFORGE_AUTH is missing/);
    assert.throws(() => authConfigFromEnv({ LAMBFORGE_AUTH: '{"tenantId":"old"}' }), /issuer is missing or wrong/);
  });

  it('says when an AI connection or staff is behind the person', async () => {
    const verify = createTokenVerifier({ issuer: ISSUER, jwksUrl });
    const read = async (more: Claims) =>
      firstValueFrom(verify(await sign({ ...who, ...more }, { aud: ISSUER, typ: 'at+jwt' })));
    const plain = await read({});
    assert.ok(!('connection' in plain) && !('actor' in plain));
    const lf_mcp = { cid: 'c1', pid: PID, lambda: 'mcp', scope: 'WRITE' };
    assert.deepEqual((await read({ lf_mcp })).connection, { id: 'c1', projectId: PID, lambda: 'mcp', scope: 'WRITE' });
    // anything unknown may only read
    assert.equal((await read({ lf_mcp: { ...lf_mcp, scope: 'write' } })).connection?.scope, 'READ');
    assert.equal((await read({ act: { sub: 'admin1' } })).actor, 'admin1');
  });

  it("Lambforge's own apps: one issuer, a token of one opens no other", async () => {
    const root = 'https://auth.lambforge.com';
    const config = authConfigFromEnv({ LAMBFORGE_AUTH: JSON.stringify({ issuer: root, clientId: 'legends' }) });
    const verify = createTokenVerifier({ ...config, jwksUrl });
    const token = (app: string) => sign({ ...who, sid: 's1' }, { iss: root, aud: `${root}/apps/${app}`, typ: 'at+jwt' });
    const p = await firstValueFrom(verify(await token('legends')));
    assert.deepEqual([p.uid, p.sessionId], ['u1', 's1']);
    for (const bad of [
      await token('accountant'),
      await sign(who, { iss: root, aud: root, typ: 'at+jwt' }),
      await sign(who, { iss: root, aud: 'legends' }),
      await sign(who, { aud: ISSUER, typ: 'at+jwt' }),
    ]) {
      await assert.rejects(firstValueFrom(verify(bad)), refusedAs('invalid-token'));
    }
    // the root without an app's name says nothing about whose tokens
    for (const clientId of [undefined, '', CLIENT]) {
      assert.throws(() => createTokenVerifier({ issuer: root, clientId, jwksUrl }), /issuer is missing or wrong/);
      assert.throws(() => lambforgeSignIn({ issuer: root, clientId: String(clientId ?? '') }), /issuer is missing or wrong/);
    }
  });

  it('a second app of a project: its own audience, and no token of the first', async () => {
    const audience = `${ISSUER}/apps/lfacl_0123456789abcdef01234567`;
    const config = authConfigFromEnv({ LAMBFORGE_AUTH: JSON.stringify({ issuer: ISSUER, clientId: CLIENT, audience }) });
    assert.deepEqual(config, { issuer: ISSUER, audience });
    const second = createTokenVerifier({ ...config, jwksUrl });
    const first = createTokenVerifier({ issuer: ISSUER, jwksUrl });
    const ofFirst = await sign(who, { aud: ISSUER, typ: 'at+jwt' });
    const ofSecond = await sign(who, { aud: audience, typ: 'at+jwt' });
    assert.ok((await firstValueFrom(second(ofSecond))).uid);
    await assert.rejects(firstValueFrom(second(ofFirst)), refusedAs('invalid-token'));
    await assert.rejects(firstValueFrom(first(ofSecond)), refusedAs('invalid-token'));
    for (const wrong of [`https://auth.lambforge.com/p/${'c'.repeat(24)}/apps/lfacl_1`, `${ISSUER}/apps/`, `${ISSUER}/apps/a/b`]) {
      assert.throws(() => createTokenVerifier({ issuer: ISSUER, audience: wrong, jwksUrl }), /audience is not an app/);
    }
  });

  it('LAMBFORGE_AUTH takes the same JSON as the browser', () => {
    assert.deepEqual(authConfigFromEnv({ LAMBFORGE_AUTH: JSON.stringify({ issuer: ISSUER, clientId: CLIENT }) }), { issuer: ISSUER });
    assert.throws(() => authConfigFromEnv({ LAMBFORGE_AUTH: '{"issuer":"https://evil.example/x"}' }), /issuer is missing or wrong/);
    assert.throws(() => authConfigFromEnv({ LAMBFORGE_AUTH: '{"issuer":""}' }));
  });
});

/* ------------------------------------------------------------- browser */

class Store {
  data = new Map<string, string>();
  getItem = (k: string) => this.data.get(k) ?? null;
  setItem = (k: string, v: string) => void this.data.set(k, v);
  removeItem = (k: string) => void this.data.delete(k);
}

const g = globalThis as unknown as Record<string, unknown>;
let url: URL;
let left: string[];
let calls: Array<{ op: string; body: URLSearchParams }>;
let answer: (op: string, body: URLSearchParams) => Promise<Response> | Response;
let win: EventTarget;

const open = (href: string) => {
  url = new URL(href);
};

beforeEach(() => {
  left = [];
  calls = [];
  open(`${SITE}/shop?x=1`);
  win = new EventTarget();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  g.window = win;
  g.localStorage = new Store();
  g.sessionStorage = new Store();
  g.location = {
    get href() { return url.href; },
    get origin() { return url.origin; },
    assign: (to: string) => left.push(to),
    replace: (to: string) => left.push(to),
  };
  g.history = { replaceState: (_: unknown, __: string, to: string) => open(new URL(to, url).href) };
  g.fetch = async (to: string, init: { body: string }) => {
    const op = to.slice(ISSUER.length + 1);
    const body = new URLSearchParams(init.body);
    calls.push({ op, body });
    return answer(op, body);
  };
});
after(() => ['window', 'localStorage', 'sessionStorage', 'location', 'history'].forEach((k) => delete g[k]));

const make = () => lambforgeSignIn({ issuer: ISSUER, clientId: CLIENT });

const tokens = async (n: number, nonce?: string, seconds = 900, claims: Claims = {}) =>
  new Response(
    JSON.stringify({
      access_token: `at-${n}`,
      refresh_token: `rt-${n}`,
      expires_in: seconds,
      id_token: await sign({ email: 'мая@b.c', name: 'Мая', account_created_at: 1700000000, ...(nonce ? { nonce } : {}), ...claims }, { aud: CLIENT }),
    }),
  );

/** the whole way: button -> page -> back in the app */
const signedIn = async (seconds = 900) => {
  await lastValueFrom(make().signIn(), { defaultValue: null });
  const q = new URL(left.pop() as string).searchParams;
  answer = () => tokens(1, q.get('nonce') as string, seconds);
  open(`${SITE}/callback?code=c1&state=${q.get('state')}&iss=${encodeURIComponent(ISSUER)}`);
  const auth = make();
  const person = await firstValueFrom(auth.start());
  return { auth, person, q };
};

describe('sign-in: browser', () => {
  it('opens the page with PKCE, and finishes when it returns', async () => {
    const { auth, person, q } = await signedIn();
    assert.equal(q.get('redirect_uri'), `${SITE}/callback`);
    assert.equal(q.get('code_challenge_method'), 'S256');
    assert.equal(q.get('acr_values'), null);
    const verifier = calls[0].body.get('code_verifier') as string;
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), q.get('code_challenge'));
    assert.equal(person?.name, 'Мая');
    assert.ok(!url.href.includes('code='), 'the code left the address');
    assert.deepEqual(left, [`${SITE}/shop?x=1`]); // back where the person was
    assert.equal(await firstValueFrom(auth.token()), 'at-1');
    assert.equal(calls.length, 1);
  });

  it('asks the page for two steps when the app needs them', async () => {
    await lastValueFrom(make().signIn({ twoSteps: true }), { defaultValue: null });
    assert.equal(new URL(left.pop() as string).searchParams.get('acr_values'), 'mfa');
  });

  it('refuses an answer nobody here asked for, without a request', async () => {
    open(`${SITE}/callback?code=stolen&state=x&iss=${encodeURIComponent(ISSUER)}`);
    const auth = make();
    await assert.rejects(firstValueFrom(auth.start()), (e: SignInError) => e.problem === 'not-this-sign-in');
    assert.equal(await firstValueFrom(auth.person()), null);
    assert.equal(calls.length, 0);
  });

  it('says why it did not work also after person() was asked first', async () => {
    open(`${SITE}/callback?code=stolen&state=x&iss=${encodeURIComponent(ISSUER)}`);
    const auth = make();
    assert.equal(await firstValueFrom(auth.person()), null);
    await assert.rejects(firstValueFrom(auth.start()), (e: SignInError) => e.problem === 'not-this-sign-in');
  });

  it('refuses the answer of another issuer, and a token with another nonce', async () => {
    await lastValueFrom(make().signIn(), { defaultValue: null });
    const state = new URL(left.pop() as string).searchParams.get('state');
    open(`${SITE}/callback?code=c&state=${state}&iss=https://evil.example`);
    await assert.rejects(firstValueFrom(make().start()), (e: SignInError) => e.problem === 'not-this-sign-in');
    await lastValueFrom(make().signIn(), { defaultValue: null });
    const again = new URL(left.pop() as string).searchParams.get('state');
    answer = () => tokens(1, 'other');
    open(`${SITE}/callback?code=c&state=${again}&iss=${encodeURIComponent(ISSUER)}`);
    await assert.rejects(firstValueFrom(make().start()), (e: SignInError) => e.problem === 'not-this-sign-in');
    assert.equal(await firstValueFrom(make().token()), null);
  });

  it('returnTo never leads to another site', async () => {
    await lastValueFrom(make().signIn({ returnTo: 'https://evil.example/x' }), { defaultValue: null });
    const kept = JSON.parse([...(g.localStorage as Store).data.values()][0]);
    assert.equal(kept[0].returnTo, SITE);
  });

  it('is finished by the window of the installed app, once', async () => {
    await lastValueFrom(make().signIn(), { defaultValue: null });
    const q = new URL(left.pop() as string).searchParams;
    const back = `${SITE}/callback?code=c1&state=${q.get('state')}&iss=${encodeURIComponent(ISSUER)}`;
    answer = () => tokens(1, q.get('nonce') as string);
    g.sessionStorage = new Store(); // another window
    open(back);
    assert.equal((await firstValueFrom(make().start()))?.uid, 'u1');
    assert.deepEqual(left, [`${SITE}/shop?x=1`]);
    assert.equal((g.localStorage as Store).getItem(`lambforge-sign-in:${CLIENT}:started`), null);
    open(back);
    await assert.rejects(firstValueFrom(make().start()), (e: SignInError) => e.problem === 'not-this-sign-in');
    assert.equal(calls.length, 1);
  });

  it('two tabs signing in at once both finish; one left for an hour does not', async (t) => {
    const began: URLSearchParams[] = [];
    for (let i = 0; i < 3; i++) {
      await lastValueFrom(make().signIn(), { defaultValue: null });
      began.push(new URL(left.pop() as string).searchParams);
    }
    const finish = (q: URLSearchParams) => {
      answer = () => tokens(1, q.get('nonce') as string);
      open(`${SITE}/callback?code=c&state=${q.get('state')}&iss=${encodeURIComponent(ISSUER)}`);
      return firstValueFrom(make().start());
    };
    assert.equal((await finish(began[1]))?.uid, 'u1');
    assert.equal((await finish(began[0]))?.uid, 'u1');
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60 * 60_000 });
    await assert.rejects(finish(began[2]), (e: SignInError) => e.problem === 'not-this-sign-in');
  });

  it('renews an old token; a page reload keeps the person', async () => {
    await signedIn(30); // under a minute left
    open(`${SITE}/shop`);
    answer = () => tokens(2);
    const auth = make();
    assert.equal((await firstValueFrom(auth.person()))?.uid, 'u1');
    assert.equal((await firstValueFrom(auth.person()))?.createdAt, 1700000000000);
    assert.equal(await firstValueFrom(auth.token()), 'at-2');
    assert.equal(calls.at(-1)?.body.get('refresh_token'), 'rt-1');
    assert.equal(await firstValueFrom(make().token()), 'at-2');
    assert.equal(calls.length, 2);
  });

  it('two requests at once renew once', async () => {
    const { auth } = await signedIn(30);
    let queue: Promise<unknown> = Promise.resolve();
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { locks: { request: (_: string, fn: () => Promise<unknown>) => (queue = queue.then(fn)) } },
    });
    answer = () => tokens(2);
    const got = await Promise.all([firstValueFrom(auth.token()), firstValueFrom(auth.token())]);
    assert.deepEqual(got, ['at-2', 'at-2']);
    assert.equal(calls.filter((c) => c.body.get('grant_type') === 'refresh_token').length, 1);
  });

  it('a person turned off is signed out; no connection keeps them in', async () => {
    const { auth } = await signedIn(30);
    answer = () => { throw new TypeError('offline'); };
    await assert.rejects(firstValueFrom(auth.token()), (e: SignInError) => e.problem === 'unavailable');
    answer = () => new Response('{"error":"slow_down"}', { status: 429 });
    await assert.rejects(firstValueFrom(auth.token()), (e: SignInError) => e.problem === 'unavailable');
    assert.equal((await firstValueFrom(auth.person()))?.uid, 'u1');
    answer = () => new Response('{"error":"invalid_grant"}', { status: 400 });
    assert.equal(await firstValueFrom(auth.token()), null);
    assert.equal(await firstValueFrom(auth.person()), null);
  });

  it('sign-out ends it here, at Lambforge and in the other tabs', async () => {
    const { auth } = await signedIn();
    const seen: Array<string | null> = [];
    const sub = make().person().subscribe((p) => seen.push(p?.uid ?? null));
    answer = () => { throw new TypeError('offline'); };
    await firstValueFrom(auth.signOut());
    assert.deepEqual([calls.at(-1)?.op, calls.at(-1)?.body.get('token')], ['revoke', 'rt-1']);
    win.dispatchEvent(Object.assign(new Event('storage'), { key: `lambforge-sign-in:${CLIENT}` }));
    sub.unsubscribe();
    assert.deepEqual(seen, ['u1', null]);
    assert.equal(await firstValueFrom(auth.token()), null);
  });

  it('on a server nobody is signed in, and nothing breaks', async () => {
    delete g.window;
    assert.equal(await firstValueFrom(make().start()), null);
  });
});

describe('sign-in given by the server of the app, and slots', () => {
  it('signs in with the ticket in a body, and never opens the page', async () => {
    answer = () => tokens(1);
    const auth = make();
    const person = await firstValueFrom(auth.signInWithToken('lfat_x'));
    assert.equal(person.uid, 'u1');
    assert.equal(calls[0].op, 'token');
    assert.equal(calls[0].body.get('ticket'), 'lfat_x');
    assert.match(String(calls[0].body.get('grant_type')), /ticket$/);
    assert.deepEqual(left, []);
    assert.equal((await firstValueFrom(auth.person()))?.uid, 'u1');
  });

  it('a used ticket signs nobody in and nobody out', async () => {
    answer = () => tokens(1);
    const auth = make();
    await firstValueFrom(auth.signInWithToken('lfat_x'));
    answer = () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    await assert.rejects(firstValueFrom(auth.signInWithToken('lfat_x')), (e: SignInError) => e.problem === 'expired');
    assert.equal((await firstValueFrom(auth.person()))?.uid, 'u1');
  });

  it('two slots are two people; signing one out leaves the other', async () => {
    answer = () => tokens(1);
    const first = make();
    const second = lambforgeSignIn({ issuer: ISSUER, clientId: CLIENT, slot: 'two' });
    await firstValueFrom(first.signInWithToken('a'));
    assert.equal(await firstValueFrom(second.person()), null);
    await firstValueFrom(second.signInWithToken('b'));
    await lastValueFrom(first.signOut());
    assert.equal(await firstValueFrom(first.token()), null);
    assert.ok(await firstValueFrom(second.token()));
  });

  it('refresh asks again at once', async () => {
    answer = () => tokens(1);
    const auth = make();
    await firstValueFrom(auth.signInWithToken('a'));
    answer = () => tokens(2, undefined, 900, { email_verified: true });
    assert.equal((await firstValueFrom(auth.refresh()))?.emailVerified, true);
    assert.equal(calls.at(-1)?.body.get('grant_type'), 'refresh_token');
  });

  it("asks for the account or the password again, and finishes a QR sign-in", async () => {
    const app = lambforgeSignIn({ issuer: 'https://auth.lambforge.com', clientId: 'legends' });
    await lastValueFrom(app.signIn({ choose: true }), { defaultValue: null });
    await lastValueFrom(app.signIn({ again: true, twoSteps: true }), { defaultValue: null });
    const asked = left.map((l) => new URL(l));
    assert.equal(asked[0].origin + asked[0].pathname, 'https://auth.lambforge.com/authorize');
    assert.deepEqual(asked.map((u) => u.searchParams.get('prompt')), ['select_account', 'login']);
    // confirm it is you: how fresh and how strong, not "the password again"
    await lastValueFrom(app.signIn({ confirm: true }), { defaultValue: null });
    const confirm = new URL(left.pop() as string).searchParams;
    assert.deepEqual(
      ['max_age', 'acr_values', 'prompt'].map((k) => confirm.get(k)),
      ['0', 'mfa', null],
    );
    let sent: URLSearchParams | undefined;
    g.fetch = async (_: string, init: { body: string }) => {
      sent = new URLSearchParams(init.body);
      return new Response('{"error":"invalid_grant"}', { status: 400 });
    };
    await assert.rejects(firstValueFrom(app.signInWithDevice({ requestId: 'r', secret: 's' })));
    assert.deepEqual([sent?.get('ticket'), sent?.get('client_id')], ['lfqr_r.s', 'legends']);
  });
});
