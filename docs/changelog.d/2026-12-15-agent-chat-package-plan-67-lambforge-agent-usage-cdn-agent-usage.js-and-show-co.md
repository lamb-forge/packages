## 2026-12-15 - agent-chat-package: Plan 67: <lambforge-agent-usage> (CDN agent-usage.js) and show-cost under answers (agent-chat 0.0.11)

**Feature:** agent-chat-package · **Type:** feat

- Plan 67 section K:
  - NEW `<lambforge-agent-usage>` (`src/usage-element.ts`, Style A, State =
    a plain observable reloaded by OnUpdate when `report` / `getReport` /
    `usage-url` / `days` change): totals cards (Intl currency), a bar per
    day (missing days filled with `fillUsageDays`), models and agents
    tables; `theme`, `locale` (en/bg, `UsageStrings` in `src/strings.ts`),
    `days`; events `load` / `error`. CDN build `dist/agent-usage.js`
    (`scripts/build.mjs`, aliased to the SDK's `src/usage.ts` only) and the
    package export `./agent-usage.js`; public types + tag map.
  - `<lambforge-agent-chat show-cost>`: the `done` event's `cost` is kept on
    that run's answer (`ChatMessage.cost` / `runId`, reducer `withCost`)
    and shown as "€0.0042 · 1,234 tokens · model" (`src/format.ts`,
    `strings.tokens`, part `cost`).
  - Error strings (en, bg) for the 10 new SDK codes; `auto.ts` imports the
    element only, so `agent-chat.js` does not carry the usage element.
  - Depends on `@lambforge/agents` ^0.0.12.
- **Test:** `npm test -w @lambforge/agent-chat` - `test/usage.test.ts`
  (report, usage-url + error event, getReport Observable + reload, bg/dark
  + empty, formatMoney), `chat.test.ts` "show-cost", `reducer.test.ts`
  "show-cost"; `npm run lint` checks `types/index.d.ts` against the
  elements (`test/public-types.check.ts`).
- **Debug:** no cost line = the attribute is missing or the session is not
  a preview (only previews carry `done.cost`); an empty usage card set =
  the customer's endpoint returned something that is not the report (the
  element reads it as is, no envelope).
- **Verification:** lint clean, 29/29 tests, build clean; `agent-chat.js`
  156 KB (48.4 KB gzip), `agent-usage.js` 83 KB (26.9 KB gzip); both CDN
  files loaded in happy-dom and rendered.
