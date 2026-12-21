## 2026-12-21 - lambforge-auth: sdk 0.1.10: MCP connections read the answer before ending the request, lf.auth updateUser / setPassword / getUserByEmail, error.problem, /auth without the client, helpers keep the app authDomain

**Feature:** lambforge-auth · **Type:** fix

- `McpConnectionsApi`: the body is read inside the request observable. Before, completing aborted the fetch, so browsers said "The user aborted a request.".
- `lf.auth`:
  - `updateUser`, `setPassword` (ends other sessions), `getUserByEmail` (null = nobody);
  - a refusal carries `error.problem` (user-exists, user-not-found, invalid-input, auth-off, not-in-plan); `authProblemOf(error)`.
- BREAKING (pre-1.0): `AuthUsersApi` is no longer exported from `@lambforge/sdk/auth`, so that subpath no longer pulls the client and `@lambforge/agents`. Use `lf.auth` from the main entry.
- `lambforge-auth-helpers`: the app's webConfig (e.g. FIREBASE_AUTH_DOMAIN) wins over Hosting's init.json.
- **Test:** `npm test -w packages/sdk` (61).
- **Debug:** an aborted MCP request = a teardown before the answer was read.
- **Verification:** 61 tests, build, lint.
