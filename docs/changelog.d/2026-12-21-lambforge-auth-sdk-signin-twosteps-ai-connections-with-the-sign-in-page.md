## 2026-12-21 - lambforge-auth: sdk: signIn twoSteps, AI connections with the sign-in page

**Feature:** lambforge-auth · **Type:** feat

- `@lambforge/sdk/sign-in`: `signIn({ twoSteps: true })` asks the page for a second step
  (`acr_values=mfa`); the page adds one for who has none. `mcp-connections` docs: give it
  `auth.token()`.
- **Test:** `npm test` in `packages/sdk`.
- **Debug:** `two-step` / `fresh-sign-in` from `McpConnectionsApi` = send the person through
  `signIn({ twoSteps: true, returnTo })`.
- **Verification:** 75/75, lint clean.
