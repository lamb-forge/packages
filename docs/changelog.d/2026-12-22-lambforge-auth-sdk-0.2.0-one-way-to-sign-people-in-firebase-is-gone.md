## 2026-12-22 - lambforge-auth: sdk 0.2.0: one way to sign people in, Firebase is gone

**Feature:** lambforge-auth · **Type:** feat

- `/sign-in` (browser) and `/auth` (server) are the only way in. Removed: `/auth-firebase`, `/auth-web`,
  `/auth-helpers`, the command `lambforge-auth-helpers`, tenants, the `FIREBASE_*` settings and the `firebase` peer
  dependency (104 packages less in the lock file).
- Names say what they do: `createTokenVerifier` (was `createIdTokenVerifier`, though it takes the access token),
  `lf.auth.signInToken(uid)` -> the token (was `customToken` -> `{ token, tenantId }`), `McpConnectionsApi({ token })`.
- `LAMBFORGE_AUTH` holds `{ "issuer": "..." }`; without it `authConfigFromEnv()` says what is missing instead of
  accepting Lambforge's own accounts.
- README: one way, three steps, then the options; a table from 0.1 to 0.2.
- **Test:** `npm run build && npm test` in `packages/sdk`.
- **Debug:** "issuer is missing or wrong" = the old `{ "tenantId" }` JSON is still in the environment.
- **Verification:** 69 tests pass, tsc clean, the build has no `firebase` in it.
