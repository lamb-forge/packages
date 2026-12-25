## 2026-12-25 - lambforge-auth: sdk: signIn confirm, Confirm it is you with the code alone

**Feature:** lambforge-auth · **Type:** feat

- `sign-in.ts`: `signIn({ confirm: true })` asks for two steps made now (`acr_values=mfa`, `max_age=0`)
  instead of the whole sign-in again (`again` = `prompt=login`). The page of Lambforge's own apps then asks
  who is signed in in this browser for the code alone.
- **Test:** `npm test` in `packages/sdk` (`test/sign-in.test.ts`).
- **Debug:** the page still asks for the password: the browser's sign-in on auth.lambforge.com is over or
  locked, or the person has no authenticator app at Lambforge (graphql-server `accounts-sign-in`).
- **Verification:** 73 tests pass, tsc clean.
