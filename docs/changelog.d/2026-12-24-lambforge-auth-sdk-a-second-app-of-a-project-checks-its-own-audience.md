## 2026-12-24 - lambforge-auth: SDK: a second app of a project checks its own audience

**Feature:** lambforge-auth · **Type:** feat

- `LAMBFORGE_AUTH` and `createTokenVerifier` take an optional `audience` (`<issuer>/apps/<client id>`), which the second and every further app of a project has in its settings (graphql-server plan 97). Only an app of the same issuer is taken (`audienceIn` in `src/constants.ts`). The first app has none and works as before; an older SDK refuses the tokens of a further app, it never mixes them up.
- **Test:** `npx tsx --test test/*.test.ts` in `packages/sdk` ("a second app of a project").
- **Debug:** `invalid-token` for everybody of one app = `audience` is missing in its `LAMBFORGE_AUTH`, or belongs to another app.
- **Verification:** 70 tests pass, 3 skipped (need live access); typecheck clean. Not published.
