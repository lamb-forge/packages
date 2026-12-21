## 2026-12-21 - lambforge-auth: sdk 0.1.9: one settings JSON - lambforgeAuth() in @lambforge/sdk/auth-firebase, LAMBFORGE_AUTH env on the server, public values built in

**Feature:** lambforge-auth · **Type:** feat

- `src/constants.ts`:
  - the accounts project's public web values (api key, app id), the `lambforge.com` default authDomain;
  - `LambforgeAuthSettings` (`{ tenantId, authDomain?, signIn? }`) and `authSettingsOf`.
- `auth-web`:
  - `lambforgeWebConfig(settings)`;
  - `webAuthConfig` defaults api key, app id and authDomain for the Lambforge accounts project. Another project still needs its own.
- New `@lambforge/sdk/auth-firebase` (firebase as an optional peer, >=10 <14):
  - `lambforgeAuth(settings)` (its own named Firebase app, tenant set);
  - `signInWithGoogle`, `signInWithPassword`, `signInWithToken`, `signOut`, `person`, `idToken` (Observables).
- `auth`:
  - `authConfigFromEnv` reads `LAMBFORGE_AUTH` (the JSON);
  - `createIdTokenVerifier` defaults projectId.
- **Test:** `npm test -w packages/sdk`.
- **Debug:** "tenantId is missing" = the JSON from Project -> Auth was not passed.
- **Verification:** 57 tests, build, lint.
