import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { firstValueFrom } from 'rxjs';

import {
  authConfigFromEnv,
  createIdTokenVerifier,
  LAMBFORGE_ACCOUNTS_PROJECT,
  LambforgeAuthError,
  tenantAllowed,
  tenantOf,
} from '../src/auth';
import { applyTenant, lambforgeWebConfig, webAuthConfig } from '../src/auth-web';
import { absoluteScripts, AUTH_HELPER_FILES, AUTH_INIT_FILE, writeAuthHelpers$ } from '../src/auth-helpers';
import { connectionProblem, McpConnectionsApi, McpConnectionsError } from '../src/mcp-connections';

const PROJECT = 'demo-accounts';
let server: Server;
let jwksUrl = '';
let sign: (claims: Record<string, unknown>, sub?: string, project?: string) => Promise<string>;

before(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  server = createServer((_, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  jwksUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/jwks`;
  sign = (claims, sub = 'uid-1', project = PROJECT) => {
    const jwt = new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(`https://securetoken.google.com/${project}`)
      .setAudience(project)
      .setIssuedAt()
      .setExpirationTime('5m');
    return (sub ? jwt.setSubject(sub) : jwt).sign(privateKey);
  };
});
after(() => server.close());

describe('auth: tenantAllowed', () => {
  it('no tenant configured: only people without a tenant', () => {
    assert.equal(tenantAllowed({ sign_in_provider: 'google.com' }), true);
    assert.equal(tenantAllowed({ tenant: 'other-x1' }), false);
  });
  it('a tenant configured: only that tenant', () => {
    assert.equal(tenantAllowed({ tenant: 'mine-a1' }, 'mine-a1'), true);
    assert.equal(tenantAllowed({ tenant: 'other-x1' }, 'mine-a1'), false);
    assert.equal(tenantAllowed(undefined, 'mine-a1'), false);
    assert.equal(tenantOf({ tenant: '' }), null);
  });
});

describe('auth: authConfigFromEnv', () => {
  it('defaults to the Lambforge accounts project, no tenant', () => {
    assert.deepEqual(authConfigFromEnv({}), { projectId: LAMBFORGE_ACCOUNTS_PROJECT });
  });
  it('reads project, tenant and jwks', () => {
    assert.deepEqual(authConfigFromEnv({ FIREBASE_PROJECT_ID: 'p', FIREBASE_TENANT_ID: ' t-1 ', FIREBASE_JWKS_URL: 'http://k' }), {
      projectId: 'p',
      tenantId: 't-1',
      jwksUrl: 'http://k',
    });
  });
});

describe('auth: createIdTokenVerifier', () => {
  it('accepts a person of the configured tenant', async () => {
    const verify = createIdTokenVerifier({ projectId: PROJECT, tenantId: 'mine-a1', jwksUrl });
    const token = await sign({ email: 'a@b.c', email_verified: true, auth_time: 100, firebase: { tenant: 'mine-a1', sign_in_provider: 'google.com', sign_in_second_factor: 'totp' } });
    const person = await firstValueFrom(verify(token));
    assert.equal(person.uid, 'uid-1');
    assert.equal(person.tenantId, 'mine-a1');
    assert.equal(person.secondFactor, true);
    assert.equal(person.authTime, 100);
  });

  it('refuses another tenant, and a tenant token where none is configured', async () => {
    const other = await sign({ firebase: { tenant: 'other-x1' } });
    await assert.rejects(firstValueFrom(createIdTokenVerifier({ projectId: PROJECT, tenantId: 'mine-a1', jwksUrl })(other)), (e: LambforgeAuthError) => e.code === 'other-tenant');
    await assert.rejects(firstValueFrom(createIdTokenVerifier({ projectId: PROJECT, jwksUrl })(other)), (e: LambforgeAuthError) => e.code === 'other-tenant');
  });

  it('refuses a token of another project, without a subject, or garbage', async () => {
    const verify = createIdTokenVerifier({ projectId: PROJECT, jwksUrl });
    await assert.rejects(firstValueFrom(verify(await sign({}, 'u', 'someone-else'))), (e: LambforgeAuthError) => e.code === 'invalid-token');
    await assert.rejects(firstValueFrom(verify(await sign({}, ''))), (e: LambforgeAuthError) => e.code === 'no-subject');
    await assert.rejects(firstValueFrom(verify('not-a-token')), (e: LambforgeAuthError) => e.code === 'invalid-token' && !e.message.includes('not-a-token'));
  });
});

describe('auth-web', () => {
  it('builds the Firebase config + tenant, popup by default', () => {
    const c = webAuthConfig({ FIREBASE_API_KEY: 'k', FIREBASE_TENANT_ID: 'mine-a1' });
    assert.deepEqual(c.firebase, { apiKey: 'k', appId: '1:962894804196:web:ced2957e403596c1a728f1', authDomain: 'lambforge.com', projectId: LAMBFORGE_ACCOUNTS_PROJECT });
    assert.equal(c.tenantId, 'mine-a1');
    assert.equal(c.signIn, 'popup');
    assert.equal(webAuthConfig({ FIREBASE_API_KEY: 'k', FIREBASE_SIGN_IN: 'redirect' }).signIn, 'redirect');
    // another Firebase project has no defaults
    assert.throws(() => webAuthConfig({ FIREBASE_PROJECT_ID: 'other-app' }));
  });
  it('applyTenant sets the tenant on the auth', () => {
    const auth = { tenantId: null as string | null };
    assert.equal(applyTenant(auth, { tenantId: 'mine-a1' }).tenantId, 'mine-a1');
    assert.equal(applyTenant(auth, { tenantId: null }).tenantId, null);
  });
});

describe('auth-helpers', () => {
  it('makes the helper pages load their scripts absolutely', () => {
    assert.equal(absoluteScripts('<script src="handler.js"></script>'), '<script src="/__/auth/handler.js"></script>');
  });
  it('writes every helper + init.json, pages as directory index', async () => {
    const written: Record<string, string> = {};
    const fakeFetch = (async (url: string) => {
      if (url.endsWith('init.json')) return new Response('nope', { status: 404 });
      return new Response(url.endsWith('.js') ? 'js' : '<script src="handler.js"></script>');
    }) as typeof fetch;
    const r = await firstValueFrom(
      writeAuthHelpers$('dist', { project: 'demo', fetch: fakeFetch, webConfig: { apiKey: 'k', projectId: undefined, appId: '' }, write: (f, b) => (written[f] = typeof b === 'string' ? b : new TextDecoder().decode(b)) }),
    );
    assert.deepEqual(r.files, [...AUTH_HELPER_FILES.map(([, f]) => f), AUTH_INIT_FILE]);
    assert.equal(r.initFromHosting, false);
    assert.equal(written['__/auth/handler/index.html'], '<script src="/__/auth/handler.js"></script>');
    assert.deepEqual(JSON.parse(written[AUTH_INIT_FILE]), { projectId: 'demo', apiKey: 'k' });
  });
  it('McpConnectionsApi reads the answer before the request ends (no abort on completion)', async () => {
    const f = (async (_url: string, init: RequestInit) => {
      const signal = init.signal as AbortSignal;
      return {
        status: 200,
        text: () =>
          new Promise<string>((resolve, reject) =>
            setTimeout(() => (signal?.aborted ? reject(new Error('The user aborted a request.')) : resolve('{"data":{"myMcpConnections":[]}}')), 5),
          ),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    const api = new McpConnectionsApi({ projectId: 'p', lambda: 'mcp', idToken: () => 't', fetch: f });
    assert.deepEqual(await firstValueFrom(api.list()), []);
  });
  it('helpers: the app webConfig wins over Hosting init.json', async () => {
    const written: Record<string, string> = {};
    const fakeFetch = (async (url: string) =>
      url.endsWith('init.json')
        ? new Response(JSON.stringify({ projectId: 'demo', apiKey: 'k', authDomain: 'demo.firebaseapp.com' }))
        : new Response('js')) as typeof fetch;
    await firstValueFrom(
      writeAuthHelpers$('dist', { project: 'demo', fetch: fakeFetch, webConfig: { authDomain: 'app.example.com' }, write: (f, b) => (written[f] = String(b)) }),
    );
    assert.deepEqual(JSON.parse(written[AUTH_INIT_FILE]), { projectId: 'demo', apiKey: 'k', authDomain: 'app.example.com' });
  });
  it('McpConnectionsApi: network, non-JSON and empty answers are McpConnectionsError unavailable; signed out = invalid-token', async () => {
    const api = (f: typeof fetch, token: string | null = 't') =>
      new McpConnectionsApi({ projectId: 'p', lambda: 'mcp', idToken: () => token, fetch: f });
    const cases: Array<[typeof fetch, string | null, string]> = [
      [(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch, 't', 'unavailable'],
      [(async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch, 't', 'unavailable'],
      [(async () => new Response('{"data":null}')) as unknown as typeof fetch, 't', 'unavailable'],
      [(async () => new Response('{"errors":[{"message":"mcp-token-limit: 20"}]}')) as unknown as typeof fetch, 't', 'limit'],
      [(async () => new Response('{}')) as unknown as typeof fetch, null, 'invalid-token'],
    ];
    for (const [f, token, problem] of cases) {
      await assert.rejects(firstValueFrom(api(f, token).list()), (e: McpConnectionsError) => {
        assert.ok(e instanceof McpConnectionsError, `${problem}: ${e?.constructor?.name} ${(e as Error)?.message}`);
        assert.equal(e.problem, problem);
        return true;
      });
    }
  });

  it('fails on any HTTP error and on a bad project id', async () => {
    const failing = (async () => new Response('x', { status: 500 })) as unknown as typeof fetch;
    await assert.rejects(firstValueFrom(writeAuthHelpers$('dist', { project: 'demo', fetch: failing, write: () => undefined })), /HTTP 500/);
    await assert.rejects(firstValueFrom(writeAuthHelpers$('dist', { project: 'Bad Id', write: () => undefined })), /not a Firebase project id/);
  });
});

describe('mcp-connections', () => {
  it('maps platform codes to problems', () => {
    assert.equal(connectionProblem('mcp-wrong-account: x'), 'wrong-account');
    assert.equal(connectionProblem('mcp-two-step-required: enrol a second factor'), 'two-step');
    assert.equal(connectionProblem('something else'), null);
    assert.equal(new McpConnectionsError('mcp-fresh-sign-in-required').problem, 'fresh-sign-in');
  });
  it('sends the id token as an argument, never as a header', async () => {
    let sent: { headers: Record<string, string>; body: { variables: Record<string, unknown> } } | undefined;
    const fakeFetch = (async (_: string, init: RequestInit) => {
      sent = { headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ data: { myMcpConnections: [] } }));
    }) as typeof fetch;
    const api = new McpConnectionsApi({ projectId: 'p1', lambda: 'mcp', idToken: () => 'tok', fetch: fakeFetch });
    assert.deepEqual(await firstValueFrom(api.list()), []);
    assert.equal(sent?.body.variables.idToken, 'tok');
    assert.equal(sent?.body.variables.projectId, 'p1');
    assert.equal(Object.keys(sent?.headers ?? {}).some((h) => h.toLowerCase() === 'authorization'), false);
  });
  it('a refusal becomes McpConnectionsError with its problem', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ errors: [{ message: 'mcp-request-closed' }] }))) as unknown as typeof fetch;
    const api = new McpConnectionsApi({ projectId: 'p1', lambda: 'mcp', idToken: () => Promise.resolve('tok'), fetch: fakeFetch });
    await assert.rejects(firstValueFrom(api.deny('r1')), (e: McpConnectionsError) => e.problem === 'request-closed');
  });
});

describe('settings JSON (0.1.9)', () => {
  it('one JSON is all an app sets: browser config and server config', () => {
    const web = lambforgeWebConfig('{"tenantId":"myapp-x7k2q"}');
    assert.equal(web.tenantId, 'myapp-x7k2q');
    assert.equal(web.firebase.projectId, 'graphql-server-9e3db');
    assert.ok(web.firebase.apiKey.startsWith('AIza'));
    assert.equal(web.firebase.authDomain, 'lambforge.com');
    assert.equal(web.signIn, 'popup');
    assert.equal(lambforgeWebConfig({ tenantId: 't', authDomain: 'myapp.lambforge.app', signIn: 'redirect' }).firebase.authDomain, 'myapp.lambforge.app');
    assert.throws(() => lambforgeWebConfig('{}'), /tenantId is missing/);
    assert.deepEqual(authConfigFromEnv({ LAMBFORGE_AUTH: '{"tenantId":"myapp-x7k2q"}' }), {
      projectId: 'graphql-server-9e3db',
      tenantId: 'myapp-x7k2q',
    });
  });
});
