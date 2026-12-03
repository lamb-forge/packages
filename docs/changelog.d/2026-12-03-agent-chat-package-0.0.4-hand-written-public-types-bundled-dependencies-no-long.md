## 2026-12-03 - agent-chat-package: 0.0.4 - hand-written public types; bundled dependencies no longer leak into consumers' type checks

**Feature:** agent-chat-package · **Type:** feat

- `@lambforge/agent-chat` 0.0.4: the package's types are
  `types/index.d.ts`, written by hand and importing only
  `@lambforge/agents`. 0.0.3's emitted declarations imported the bundled
  dev dependencies (`@rxdi/redux-store`, `ts-action`, `@rxdi/lit-html`),
  so an app without `skipLibCheck` (gql-fission) got TS2307 errors. New:
  `AgentChatEventMap` - `addEventListener('answer', e => e.detail.text)`
  is typed (`error` is our CustomEvent, not the DOM ErrorEvent; DOM events
  keep their own types). `tsconfig.build.json` removed (build = esbuild
  only); lerna 0.0.4.
- **Test:** `npm run lint` (includes `test/public-types.check.ts`, the
  drift check) and `npm test` in packages/agent-chat; a consumer check:
  `npm pack`, install the tarball in an empty project with
  `@lambforge/agents`, `tsc --strict --skipLibCheck false`.
- **Debug:** a member added to the element but not to `types/` is simply
  untyped for users - add it there; a member renamed or retyped fails
  lint in `public-types.check.ts`.
- **Verification:** lint OK (a bogus public member made it fail, as
  intended); 15/15 tests; packed tarball type-checked as a consumer
  (createElement, client, typed `answer` / `error` / `click` listeners).
