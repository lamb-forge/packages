#!/usr/bin/env node
// lambforge-auth-helpers <dist> [--default-project]: Firebase's sign-in helper
// pages into <dist>/__/ (see @lambforge/sdk/auth-helpers), so the app's own
// host can be its authDomain.
// Opt-in: does nothing unless FIREBASE_AUTH_HELPER_PROJECT is set, or
// --default-project is given (= the Lambforge accounts project).
// FIREBASE_API_KEY / FIREBASE_AUTH_DOMAIN / FIREBASE_PROJECT_ID /
// FIREBASE_APP_ID fill init.json when the project serves none.
const { lastValueFrom } = require('rxjs');
const { writeAuthHelpers$ } = require('../dist/auth-helpers.js');

const args = process.argv.slice(2);
const dist = args.find((a) => !a.startsWith('--'));
if (!dist) {
  console.error('usage: lambforge-auth-helpers <dist dir> [--default-project]');
  process.exit(1);
}
const env = process.env;
const project = env.FIREBASE_AUTH_HELPER_PROJECT || undefined;
if (!project && !args.includes('--default-project')) {
  console.log('[auth-helpers] skipped: FIREBASE_AUTH_HELPER_PROJECT is not set');
  process.exit(0);
}
lastValueFrom(
  writeAuthHelpers$(dist, {
    project,
    webConfig: {
      apiKey: env.FIREBASE_API_KEY,
      authDomain: env.FIREBASE_AUTH_DOMAIN,
      projectId: env.FIREBASE_PROJECT_ID,
      appId: env.FIREBASE_APP_ID,
    },
  }),
).then(
  (r) => console.log(`[auth-helpers] ${r.files.length} files from ${r.project} (init.json from ${r.initFromHosting ? 'Hosting' : 'the build config'}) -> ${dist}/__`),
  (e) => {
    console.error(`[auth-helpers] ${e.message}`);
    process.exit(1);
  },
);
