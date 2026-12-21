## 2026-12-21 - lambforge-auth: sdk 0.1.8: lf.auth (AuthUsersApi, scope auth:users), lighter browser entries, McpConnectionsError unavailable + abort, helpers opt-in, init.json projectId fix, root subpath files

**Feature:** lambforge-auth · **Type:** feat

- `packages/sdk/src/auth-users.ts`: `lf.auth`, also exported from `@lambforge/sdk/auth`. It calls the people API of graphql-server with the project API key.
- `src/constants.ts`: `auth-web`, `auth-helpers` and `mcp-connections` no longer pull in jose or `@lambforge/agents`.
- `McpConnectionsApi`:
  - network, non-JSON and empty answers become `McpConnectionsError` with problem `unavailable`;
  - the error has a `code`;
  - unsubscribing aborts the fetch;
  - `idToken` may emit null when the person is signed out.
- Helpers: undefined webConfig values no longer erase init.json's projectId (Mathira's report). The bin is opt-in (`FIREBASE_AUTH_HELPER_PROJECT` or `--default-project`).
- Root files `auth.js`, `auth-web.js`, `auth-helpers.js` and `mcp-connections.js` for bundlers without `exports`.
- **Test:** `npm test -w packages/sdk` (test/auth-users.test.ts, test/auth.test.ts).
- **Debug:**
  - `lf.auth` errors carry the server codes `lambforge-auth-not-in-plan`, `lambforge-auth-off`, `auth-input`, `auth-user-exists`.
  - A key without `auth:users` gets "this key lacks the scope".
- **Verification:** 56 tests pass, build and lint clean.
