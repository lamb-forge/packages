## 2026-12-22 - lambforge-auth: One account for Lambforge's own apps: root issuer, a token per app, QR sign-in

**Feature:** lambforge-auth · **Type:** feat

- Plan 92 step 1 of graphql-server, additive. `sign-in`: the issuer without `/p/<id>` with an app's name as
  `clientId`; `signIn({ choose, again })`; `signInWithDevice`. `auth`: `{ issuer, clientId }` checks `aud` of
  that app, `sessionId` in the identity.
- **Test:** `npm test` in `packages/sdk`.
- **Debug:** "issuer is missing or wrong" at the root = `clientId` is not an app's name.
- **Verification:** 82 tests, type check.
