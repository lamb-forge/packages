# @lambforge/sdk (server SDK, one API key)

Status: built 0.1.0 2026-12-16, not released. Lambforge plan 68 V6
(graphql-server `docs/plans/68-platform-api-keys-sdk-and-billing.md`; the
API: graphql-server billing / agent-api-keys features). Customers: Mathira
(admin "Platform costs"), Accountant (sessions, embeddings, platform-admin
notices).

## Pieces

| Piece | Where |
|---|---|
| `Lambforge` - composes the modules, `key()`, `projectId()`; `sessions` / `embeddings` alias `agents.*` (`@lambforge/agents` spelling) | `src/lambforge.ts` |
| `LambforgeClient` - key checks (`lfk_` only, no browser), `#apiKey`, endpoint, `currentKey` once (`shareReplay`, refCount false, errors not cached), `projectId` option check, `call$` / `project$` | `src/client.ts` |
| HTTP: `POST <url>/graphql`, `Authorization: Bearer <key>`, RxJS (`defer` + `from(fetch)`, abort in `finalize`) | `src/http.ts` |
| `BillingApi` (`billing:read`): `current`, `daily`, `monthly`, `invoices`, `csv`; argument checks before sending. Amounts arrive as exact cents that add up (server-side, 2026-12-16) - consumers never round or re-sum; the bill carries `subtotal`, `total`, `estimate` since 0.1.2 | `src/billing.ts` |
| `AiApi`: `usage`, `conversations`, `csv`, `budgets.*` = agents' `lf.usage` / `lf.budgets` | `src/ai.ts` |
| `WebhooksApi`: agents' webhook operations + `events()` (`webhookEventCatalogue`) | `src/webhooks.ts` |
| `AgentsApi`: `list`, `sessions.create` (no project lookup), `embeddings.create` | `src/agents.ts` |
| Documents: AI / webhook / agent ones are copies of agents' `DOCS` (test guards drift) | `src/documents.ts` |
| Errors: agents' `LambforgeError`; mapper for `key:` and `agent-key:` refusals; `SDK_ERROR_HINTS` (API-key wording) | `src/errors.ts` |
| Types: billing, `KeyInfo`, webhook events incl. billing; agent / AI types re-exported from agents | `src/types.ts` |
| `/node`: agents' `verifyWebhook` (typed with billing events), `signWebhook`, `WEBHOOK_HEADERS` | `src/node.ts` |
| `/testing`: `createMockLambforge` (billing / key / catalogue here, the rest via agents' mock public API), `mockRefusal`, `MOCK_WEBHOOK_EVENTS`, `emptyBill` | `src/testing.ts` |

## Wire contract

| Method | Operation | Variables |
|---|---|---|
| `key()` | `currentKey` | - |
| `billing.current` | `projectBill` | `projectId: String!, month: String` |
| `billing.daily` | `projectCostDaily` | `projectId: String!, from: String, to: String, fillDays: Boolean` |
| `billing.monthly` | `projectCostMonthly` | `projectId: String!, months: Int!` (default 12) |
| `billing.invoices` | `projectInvoices` | `projectId: String!, limit: Int, after: String` |
| `billing.csv` | `projectBillCsv` | `projectId: String!, from: String, to: String, groupBy: String!` |
| `webhooks.events` | `webhookEventCatalogue` | - |
| ai / webhooks / agents | agents' operations, unchanged | as in `@lambforge/agents` |

Optional arguments are sent only when given. `groupBy` must be a `String`
on the server (not a GraphQL enum), like plan 67's `projectAgentUsageCsv`.

## Build notes

- tsconfig `module` / `moduleResolution` `node16`: agents' `/node` and
  `/testing` resolve only through `exports`. Output stays CommonJS.
- `typesVersions` maps the subpaths for consumers on
  `moduleResolution: node`.
- Version: 0.1.0 (plan 68). `lerna.json` says fixed 0.0.10 but the packages
  already carry their own versions (runtime 0.0.12, agents 0.0.12,
  agent-chat 0.0.11); CI publishes `from-package`, so a version bump in
  `package.json` is the release.

## Test

`npm run build && npm test -w @lambforge/sdk` (node:test via tsx): 35 tests
in `test/sdk.test.ts`, `documents.test.ts`, `node.test.ts`,
`testing.test.ts`, `exports.test.ts` (the built-subpath checks skip without
`dist`).

## Debug

- `unauthorized` on every call locally: graphql-server-federated must strip
  `Bearer ` (prod `gateway-federation` `tokenOf` does).
- `Cannot query field "currentKey"` / `"projectBill"`: graphql-server
  without plan 68 V1 / V4 - release order gateway, server, then the sdk.
- `wrong-project` with no request: the `projectId` option differs from the
  key's project.
- `bad-request` for a key refusal: a server wording the `KEY_REFUSALS`
  patterns miss (`src/errors.ts`).
- A customer's own fake platform must answer `currentKey` once the sdk is
  used for anything but `sessions.create`.

## Integrations (0.1.6, graphql-server plan 83)

`WebhookKind` (`url` | `slack` | `mattermost`) and `IntegrationOptions` on
`AgentWebhookInput` / `AgentWebhook` (re-exported from `@lambforge/agents`
0.0.13): a webhook can post Slack / Mattermost messages instead of the signed
envelope. Details: [webhook-integrations](webhook-integrations.md).

## Webhook event types (0.1.5, graphql-server plan 82)

`WebhookEventType` = agent + billing + `PlatformWebhookEventType` (the
whole platform's events: deployments, runtime, clusters, databases,
domains, limits, security, advice). `WebhookEvent.data` is typed per
event: `LambdaDeployEventData` for `lambda.build.*` / `lambda.deploy.*`,
`PlatformNoticeEventData` for the other platform notices.

## Storage (0.5.0, graphql-server plan 100)

`lf.storage` (`src/storage-api.ts`): buckets, upload, list, link(s), read (or only
the start of a file), delete
with the scopes `storage:*`. The subpath `./storage` is only the browser half
(`src/storage.ts`: `sendFile`, `readLink`), free of the client and the key; the
Lambforge site uploads with it too. `sendFile` uses XMLHttpRequest where there
is one (progress), else fetch. The size and the type are signed in the links:
send exactly what was asked for. A part's link is signed without a type, so
none is sent with it.

## Files made by the build

No built `.js` or `.d.ts` is committed. `npm run build` makes `dist/` and then
`scripts/root-entries.ts` writes the one-line files next to `package.json`
(`auth.js`, `sign-in.js`, ...) for bundlers that ignore `exports`; which ones is
the `files` list of `package.json`.
