## 2026-12-21 - lambforge-auth: SDK: @lambforge/sdk/auth, auth-web, auth-helpers, mcp-connections (Lambforge plan 88)

**Feature:** lambforge-auth · **Type:** feat

- New subpaths of `@lambforge/sdk`:
  - `/auth`: `createIdTokenVerifier`, `verifyIdToken`, `tenantAllowed`, `authConfigFromEnv`, `LambforgeAuthError` (codes `invalid-token`, `no-subject`, `other-tenant`). Uses jose 5 against Google's securetoken JWKS.
  - `/auth-web`: `webAuthConfig`, `applyTenant`. No Firebase import.
  - `/auth-helpers`: `writeAuthHelpers$` plus the `lambforge-auth-helpers` bin. Writes the Firebase helper pages as `<name>/index.html` with absolute script paths, plus `init.json`.
  - `/mcp-connections`: `McpConnectionsApi`; the ID token goes as an argument; `McpConnectionsError.problem`.
- First user: Mathira. Its hand port moves onto the SDK.
- **Test:** `npm test -w packages/sdk` (`test/auth.test.ts`: signs tokens with a local key and JWKS server).
- **Debug:**
  - `other-tenant`: FIREBASE_TENANT_ID differs from the token's tenant.
  - `invalid-token`: wrong FIREBASE_PROJECT_ID, an expired token, or keys that could not be fetched.
- **Verification:** sdk tests 51 passed, build and lint clean.
