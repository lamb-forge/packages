## 2026-12-03 - agents-package: @lambforge/agents: server keys and sessions, visitor chat with ordered live events, assertion check

**Feature:** agents-package · **Type:** feat

- New package `packages/agents` (`@lambforge/agents`, plan 51 phase 2):
  `Lambforge` (secret key: agents CRUD + publish, `sessions.create`),
  `AgentClient` (getToken / exchange / anonymous sessions with renewal),
  `AgentConversation.send` -> the run's ordered events, `events`,
  `history`, `abort`; `@lambforge/agents/node` `verifyAgentAssertion`.
- Hand-written WebSocket client for both GraphQL-over-WS protocols,
  offering the legacy one first (the current server closes 1002
  otherwise); polling fallback.
- **Test:** `npm test -w @lambforge/agents` - 22 node:test cases.
- **Debug:** see docs/features/agents-package.md (1002 on connect, renew
  then `unauthorized`).
- **Verification:** 22/22, tsc clean, build OK. Against api.lambforge.com
  with no real credentials: HTTP with a bad session -> `unauthorized`;
  WebSocket handshake accepted on `graphql-ws`, `connection_error
  session-expired` -> `unauthorized`; a fake `lfk_` key -> `unauthorized`;
  an assertion with an unknown kid refused after fetching the real JWKS.
  Not yet run: a full chat against production (needs a key + a published
  agent - the accountant pilot, phase 6).
