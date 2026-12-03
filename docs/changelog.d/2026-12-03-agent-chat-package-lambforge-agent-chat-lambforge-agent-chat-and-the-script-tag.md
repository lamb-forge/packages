## 2026-12-03 - agent-chat-package: @lambforge/agent-chat - <lambforge-agent-chat> and the script-tag build

**Feature:** agent-chat-package · **Type:** feat

- New package `packages/agent-chat` (`@lambforge/agent-chat`):
  `<lambforge-agent-chat>` for embedded agents (graphql-server plan 51
  phase 3) - drawer / inline / fullscreen, agent picker, the latest
  conversation restored (a running answer resumed), safe markdown answers,
  Stop, en + bg strings, CSS variables + parts, `open-change` / `answer` /
  `error` events, sessions by publishable key (Turnstile), `token-url`,
  `.getToken` or `.client`.
- Built on the gql-fission / legends stack: `@rhtml/component` Style A
  (`src/element.ts`, `@customElement` JSDoc for IDE autocompletion) over a
  per-element `@rxdi/redux-store` store (`src/store/`: ts-action actions,
  `chatReducer`, `ChatEffects`).
- `dist/agent-chat.js`: the one-script-tag build (`data-*` settings,
  `src/auto.ts`); npm ESM + CJS entries with `@lambforge/agents` + rxjs as
  dependencies.
- **Test:** `npm test -w packages/agent-chat` (reducer, markdown, the
  element on a fake client).
- **Debug:** the store's actions are named `[chat] ...`; a chat stuck on
  "Connecting" = the session source never answered (token-url, Turnstile);
  a missing effect = not listed in `ChatStore`'s `createEpicRegistry`.
- **Verification:** 15 tests pass, lint (tsc) + build of all 3 packages;
  headless-Chromium smoke of `dist/agent-chat.js` (inline run with a fake
  client, script-tag drawer in dark theme, a failing token-url shows the
  error); bundle 174 KB / 53 KB gzip.
