## 2026-12-22 - lambforge-auth: person() says when the account was made

**Feature:** lambforge-auth · **Type:** feat

- `sign-in`: `SignedInPerson.createdAt` (ms), from the page's `account_created_at`; only Lambforge's own accounts
  have it. Accountant shows where an account came from.
- **Test:** `npm test` in `packages/sdk`.
- **Debug:** missing = a project's page, or a browser session from before 2026-12-22.
- **Verification:** 82 tests, type check.
