## 2026-12-16 - sdk-package: NEW @lambforge/sdk 0.1.0 (plan 68 V6): one API key for billing, AI usage and budgets, project webhooks, agent sessions and embeddings; @lambforge/agents README points server users to it

**Feature:** sdk-package · **Type:** feat

- Plan 68 workstream 3 (graphql-server
  `docs/plans/68-platform-api-keys-sdk-and-billing.md`, contract v1 V1 /
  V4 / V5 / V6). New workspace package `packages/sdk`, server side only.
  - `new Lambforge({ apiKey, url?, fetch?, projectId? })`
    (`src/lambforge.ts`): `lfk_` keys only (`lfp_` -> `wrong-key-kind`,
    browser refused). The key's project comes from ONE `currentKey` query
    (`src/client.ts`, `shareReplay({ bufferSize: 1, refCount: false })` -
    the request completes, so nothing stays subscribed; an error is not
    cached). A given `projectId` is checked against it (`wrong-project`
    before any project call). `lf.key()` / `lf.projectId()`.
  - Key hygiene: `#apiKey` private field, `toJSON` / `util.inspect` show
    only the url; header `Authorization: Bearer <key>` (plan 68 A).
  - Modules (each a subpath with its class + `LambforgeClient` + types):
    `billing` (`projectBill`, `projectCostDaily`, `projectCostMonthly`,
    `projectInvoices`, `projectBillCsv`), `ai` (agents' usage / budgets
    operations), `webhooks` (agents' webhook operations +
    `webhookEventCatalogue`), `agents` (`listProjectAgents`,
    `createAgentSession`, `createEmbeddings`); `lf.sessions` /
    `lf.embeddings` alias `lf.agents.*` (the `@lambforge/agents` spelling,
    so Accountant switches by the import). Optional billing arguments
    (`month`, `from`, `to`, `limit`, `after`) are nullable variables sent
    only when given; `projectId: String!`, `groupBy: String!`,
    `months: Int!` (default 12, always sent).
  - `src/documents.ts`: the AI / webhook / agent documents are copies of
    agents' `DOCS` (test fails on drift); billing / key / catalogue from
    the contract.
  - Errors (`src/errors.ts`): agents' `LambforgeError` class (one
    `instanceof`), own mapper for the API-key refusals `key: ...` (and
    `agent-key: ...`), `SDK_ERROR_HINTS` pointing at Project -> API keys.
  - `/node`: agents' `verifyWebhook` / `signWebhook` / `WEBHOOK_HEADERS`
    (not forked), typed with the billing events (`billing.threshold`,
    `plan.limit.near`, `billing.invoice.issued/paid`).
  - `/testing`: `createMockLambforge` - billing, key and catalogue from
    memory; AI / webhooks / agents / sessions delegated to
    `@lambforge/agents/testing` through its public API.
  - tsconfig `module/moduleResolution: node16` (agents' subpaths need
    `exports`); `typesVersions` for consumers on `moduleResolution: node`.
  - `@lambforge/agents`: README note only ("server-side platform calls:
    @lambforge/sdk"), no code change. Root README + AGENTS.md list the
    package; package-lock has the workspace.
- **Test:** `npm run build && npm test -w @lambforge/sdk` - 35 tests:
  key refusals, key never printed, Bearer header, currentKey once across
  parallel modules, projectId check, lookup retry, abort on unsubscribe,
  every billing / ai / webhooks / agents method (documents + variables),
  same wire request as agents for sessions and embeddings, error codes and
  hints, verifyWebhook with a billing event, the mock, built subpaths load
  by package name and `/billing` loads no other module.
- **Debug:** every call `unauthorized` against the LOCAL gateway
  (graphql-server-federated) = it does not strip `Bearer ` yet (the prod
  gateway-federation `tokenOf` does); "Cannot query field currentKey /
  projectBill" = graphql-server without plan 68 V1 / V4 (release order:
  gateway, server, then this package); `bad-request` for a `key:` refusal
  = a server wording no `KEY_REFUSALS` pattern matches; `wrong-project`
  before any request = the `projectId` option is not the key's project.
- **Verification:** repo build + lint clean (4 packages); tests runtime
  25/25, agents 62/62, agent-chat 29/29, sdk 35/35;
  `node scripts/changelog.mjs check` clean. Bundle (esbuild, node,
  minified): main 216 KB (50 KB gzip) of which sdk 19 KB, agents 37 KB,
  rxjs CJS 160 KB; `/billing` 211 KB (own code 13.7 KB with rxjs + agents
  external).
