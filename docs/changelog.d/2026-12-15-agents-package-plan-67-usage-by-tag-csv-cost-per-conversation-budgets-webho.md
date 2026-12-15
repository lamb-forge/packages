## 2026-12-15 - agents-package: Plan 67: usage by tag, CSV, cost per conversation, budgets, webhooks + verifyWebhook, instruction versions, session tags/options, structured output, error hints, @lambforge/agents/testing (agents 0.0.12)

**Feature:** agents-package · **Type:** feat

- Plan 67 section K (graphql-server `docs/plans/67-agent-usage-controls-and-developer-kit.md`);
  the GraphQL documents follow sections A-H exactly (`src/documents.ts`).
  - `lf.usage.get` takes `tag` ("key=value"), `groupByTag` (report `tags`)
    and `fillDays`; agent rows carry `name` + `modelName`, feedbackByAgent
    rows `name`. `lf.usage.csv({ groupBy })` -> string;
    `lf.usage.conversations(opts)` -> `{ items, nextCursor }`.
  - `lf.budgets.list/set/delete/status`, `lf.webhooks.list/create/update/
    delete/rotate/test/deliveries/redeliver`, `lf.agents.versions/restore/
    experiment/setExperiment` (`src/lambforge.ts`).
  - `lf.sessions.create` sends `tags` (JSON) and `options`
    (`AgentSessionOptionsInput`); `conversation.send(text, { output })`
    sends `output: JSON`; types: `AgentMessage.data`, `done.data.cost`
    (`AnswerCost`), `error.data.hint`, agent fields `fallbackModelName`,
    `instructionVersion`, `experiment`, embed `liveAnswer`,
    `sessionModels`, `variables` (also asked for in the AGENT document).
  - `LambforgeError.hint` (4th constructor argument, default
    `ERROR_HINTS[code]`, a server `extensions.hint` wins); new codes
    `budget-reached`, `output-invalid`, `session-option-refused`,
    `webhook-invalid` and the `agent-key:` refusals `scope-missing`,
    `wrong-key-kind`, `wrong-project`, `unknown-agent`,
    `origin-not-allowed`, `pass-agent-id` (`src/errors.ts`; other
    `agent-key:` messages stay `bad-request`).
  - `@lambforge/agents/node`: `verifyWebhook({ body, headers, secret,
    toleranceSeconds = 300 })` (HMAC-SHA256 hex over `<ts>.<body>`,
    `timingSafeEqual`, several `v1=` accepted, Node / fetch headers) and
    `signWebhook` for tests.
  - NEW `@lambforge/agents/testing` (`src/testing.ts`):
    `createMockAgentClient` (a real AgentClient, polled, in-memory fetch)
    and `createMockLambforge`; `fillUsageDays` / `zeroTotals` in the main
    entry (`src/usage.ts`).
- **Test:** `npm test -w @lambforge/agents` - `test/p67.test.ts`
  (documents + variables of every new call, error codes and hints,
  verifyWebhook good + 5 refusals, both mocks) and the updated
  agent-key assertion in `test/agents.test.ts`.
- **Debug:** a new call answering "Cannot query field" = graphql-server
  without plan 67 (release order: server before packages); `bad-request`
  for an `agent-key:` refusal = a new server wording that no
  `KEY_REFUSALS` pattern matches; `webhook-invalid` on every request = the
  body was parsed before verifying (use the raw body) or the wrong secret.
- **Verification:** lint clean, 62/62 tests, build clean (dist has
  `testing.js` / `node.js`).
