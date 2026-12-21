#!/usr/bin/env node
// lambforge-auth-helpers <dist>: Firebase's sign-in helper pages into <dist>/__/
// (see @lambforge/sdk/auth-helpers). Env: FIREBASE_AUTH_HELPER_PROJECT (default
// the Lambforge accounts project), FIREBASE_API_KEY / FIREBASE_AUTH_DOMAIN /
// FIREBASE_PROJECT_ID / FIREBASE_APP_ID for init.json when the project has none.
const { lastValueFrom } = require('rxjs');
const { writeAuthHelpers$ } = require('../dist/auth-helpers.js');

const dist = process.argv[2];
if (!dist) {
  console.error('usage: lambforge-auth-helpers <dist dir>');
  process.exit(1);
}
const env = process.env;
lastValueFrom(
  writeAuthHelpers$(dist, {
    project: env.FIREBASE_AUTH_HELPER_PROJECT || undefined,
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
