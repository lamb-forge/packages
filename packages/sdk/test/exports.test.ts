import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const root = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const built = existsSync(join(root, 'dist', 'index.js'));

const EXPECTED: Record<string, string[]> = {
  '.': ['Lambforge', 'LambforgeClient', 'BillingApi', 'AiApi', 'WebhooksApi', 'AgentsApi', 'LambforgeError', 'SDK_ERROR_HINTS', 'hintFor', 'errorFromGraphQL', 'DEFAULT_URL'],
  './billing': ['BillingApi', 'LambforgeClient'],
  './ai': ['AiApi', 'LambforgeClient'],
  './webhooks': ['WebhooksApi', 'LambforgeClient'],
  './agents': ['AgentsApi', 'LambforgeClient'],
  './node': ['verifyWebhook', 'signWebhook', 'WEBHOOK_HEADERS'],
  './testing': ['createMockLambforge', 'mockRefusal', 'MOCK_WEBHOOK_EVENTS', 'emptyBill'],
  './auth': ['createIdTokenVerifier', 'verifyIdToken', 'tenantAllowed', 'tenantOf', 'authConfigFromEnv', 'identityOf', 'LambforgeAuthError', 'LAMBFORGE_ACCOUNTS_PROJECT', 'FIREBASE_JWKS_URL'],
  './sign-in': ['lambforgeSignIn', 'LambforgeSignIn', 'SignInError'],
  './auth-web': ['webAuthConfig', 'lambforgeWebConfig', 'applyTenant', 'authSettingsOf', 'LAMBFORGE_ACCOUNTS_PROJECT'],
  './auth-firebase': ['lambforgeAuth', 'signInWithGoogle', 'signInWithPassword', 'signInWithToken', 'signOut', 'person', 'idToken'],
  './auth-helpers': ['writeAuthHelpers$', 'absoluteScripts', 'AUTH_HELPER_FILES', 'AUTH_INIT_FILE'],
  './mcp-connections': ['McpConnectionsApi', 'McpConnectionsError', 'connectionProblem', 'MCP_CONNECTION_DOCS', 'CONNECTION_DAYS', 'CONNECTION_NAME_MAX'],
};

describe('package exports', () => {
  it('every subpath is in exports and typesVersions, with its files', () => {
    assert.deepEqual(Object.keys(pkg.exports), Object.keys(EXPECTED));
    for (const [sub, target] of Object.entries(pkg.exports as Record<string, { types: string; default: string }>)) {
      const name = sub === '.' ? 'index' : sub.slice(2);
      assert.equal(target.default, `./dist/${name}.js`);
      assert.equal(target.types, `./dist/${name}.d.ts`);
      if (sub !== '.') assert.deepEqual(pkg.typesVersions['*'][name], [`dist/${name}.d.ts`]);
      assert.ok(existsSync(join(root, 'src', `${name}.ts`)), name);
    }
  });

  it('@lambforge/sdk/billing re-exports every billing type', () => {
    const types = readFileSync(join(root, 'src', 'types.ts'), 'utf8');
    const billing = readFileSync(join(root, 'src', 'billing.ts'), 'utf8');
    const list = billing.slice(billing.indexOf('export type {'));
    const exported = new Set(list.slice(0, list.indexOf('}')).match(/\w+/g));
    const billingTypes = [...types.matchAll(/^export (?:interface|type) ((?:Bill|Cost|Invoice|Project(?:Bill|Invoice)|DailyCost|MonthlyCost)\w*)/gm)].map((m) => m[1]).filter((n) => !/Webhook|Event/.test(n)); // webhook types: ./webhooks
    assert.ok(billingTypes.includes('BillDiscount'));
    assert.deepEqual(billingTypes.filter((n) => !exported.has(n)), []);
  });

  it('the built subpaths load by package name and export what they promise', { skip: !built && 'run npm run build first' }, () => {
    for (const [sub, names] of Object.entries(EXPECTED)) {
      const id = sub === '.' ? '@lambforge/sdk' : `@lambforge/sdk/${sub.slice(2)}`;
      const resolved = require.resolve(id);
      assert.ok(resolved.includes(`${join('sdk', 'dist')}`), `${id} -> ${resolved}`);
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require(id);
      for (const n of names) assert.ok(n in mod, `${id} exports ${n}`);
      assert.ok(existsSync(resolved.replace(/\.js$/, '.d.ts')), `${id} has types`);
    }
  });

  it('the build makes the root files and the command that package.json names', { skip: !built && 'run npm run build first' }, () => {
    const roots = (pkg.files as string[]).filter((f) => /\.(js|d\.ts)$/.test(f));
    assert.ok(roots.includes('auth.js') && roots.includes('sign-in.d.ts'));
    for (const f of roots) assert.ok(existsSync(join(root, f)), f);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    assert.equal(require(join(root, 'auth.js')), require('@lambforge/sdk/auth'));
    const cli = readFileSync(join(root, pkg.bin['lambforge-auth-helpers']), 'utf8');
    assert.ok(cli.startsWith('#!/usr/bin/env node\n'));
  });

  it('a module subpath does not load the other modules', { skip: !built && 'run npm run build first' }, () => {
    const before = new Set(Object.keys(require.cache));
    require(join(root, 'dist', 'billing.js'));
    const loaded = Object.keys(require.cache).filter((k) => !before.has(k) && k.includes(join('sdk', 'dist')));
    for (const other of ['ai.js', 'webhooks.js', 'agents.js', 'lambforge.js', 'testing.js']) {
      assert.ok(!loaded.some((k) => k.endsWith(join('dist', other))), `billing loads ${other}`);
    }
  });
});
