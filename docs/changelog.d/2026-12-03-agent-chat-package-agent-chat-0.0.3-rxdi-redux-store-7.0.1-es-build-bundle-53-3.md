## 2026-12-03 - agent-chat-package: agent-chat 0.0.3 - @rxdi/redux-store 7.0.1 ES build, bundle 53 -> 39 KB gzip

**Feature:** agent-chat-package · **Type:** perf

- `@rxdi/redux-store` ^7.0.1 (its new ES module build, `module` ->
  `dist/esm`): the store's CommonJS `require('rxjs')` no longer pulls all
  of rxjs into `dist/agent-chat.js` - 174 KB / 53 KB gzip -> 122 KB /
  39 KB gzip. The `one-rxjs` esbuild plugin is gone (nothing CommonJS
  requires rxjs any more).
- Effects on the 7.x API (`src/store/chat-effects.ts`):
  `createEffect<ChatState, ChatAction>()`, typed `action$`, one
  `ofType(stop, pickAgent, newConversation)` for cancelling a run.
- **Test:** `npm test -w packages/agent-chat`.
- **Debug:** bundle grew again = something CommonJS requires rxjs (esbuild
  metafile: inputs under `rxjs/dist/cjs`).
- **Verification:** 15 tests, lint + build; headless-Chromium smoke of
  `dist/agent-chat.js` (run, tools line, failing token-url); sizes above.
