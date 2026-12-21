## 2026-12-21 - lambforge-auth: sdk 0.1.12: sign people in on the project's page, without Firebase

**Feature:** lambforge-auth · **Type:** feat

- New `@lambforge/sdk/sign-in` (`lambforgeSignIn`): `signIn`, `start`, `person`, `token`, `signOut` with the page on auth.lambforge.com - OpenID Connect with PKCE, rxjs only, one renewal at a time across tabs.
- `@lambforge/sdk/auth` accepts the page's access tokens: `issuer` in the config or in `LAMBFORGE_AUTH`. `issuer` alone accepts no Firebase token; with `tenantId` both kinds work.
- **Test:** `npm test` in packages/sdk (`test/sign-in.test.ts`).
- **Debug:** `SignInError.problem`; the page's `/p/<project id>/token` answers in the browser's network tab.
- **Verification:** 74 tests, build; test app `auth-test` against production.
