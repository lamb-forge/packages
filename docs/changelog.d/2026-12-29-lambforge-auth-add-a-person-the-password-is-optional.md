## 2026-12-29 - lambforge-auth: Add a person: the password is optional

**Feature:** lambforge-auth · **Type:** feat

- An e-mail is enough to add a person (Project -> Auth, `createProjectAuthUser`, `lf.auth.createUser`): they sign in with Google, or choose a password with "Forgotten password?". Only a user name needs one: no letter and no provider reaches it. Found by the first install of an app from the marketplace.
- **Test:** `npm test` in `packages/sdk` (`test/auth-users.test.ts`)
- **Debug:** `auth-input: a user name needs a password` = the address is on the project's user-name domain. The person cannot sign in: their app offers no Google and the letter did not arrive (graphql-server `people/account.ts`).
- **Verification:** 77 tests pass, build clean.
