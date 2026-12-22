## 2026-12-22 - lambforge-auth: sdk: signInWithToken, slot, refresh, signIn email

**Feature:** lambforge-auth · **Type:** feat

- `sign-in.ts`: `signInWithToken(token)` signs in with what `lf.auth.customToken(uid)` gave the app's
  server (once, 5 minutes, never two steps); `slot` keeps several people in one browser; `refresh()`
  asks for new tokens now; `signIn({ email })` fills the e-mail in.
- `auth-users.ts`: what `customToken` gives for people kept at Lambforge and at Firebase.
- **Test:** `npm test` in `packages/sdk` (`test/sign-in.test.ts`).
- **Debug:** `SignInError.problem` = `expired`: the token was used, is older than 5 minutes, or the
  project's people are still at Firebase.
- **Verification:** 79 tests pass, tsc clean.
