## 2026-12-20 - webhook-integrations: SDK 0.1.6 / agents 0.0.13: webhook kind (slack, mattermost) and integration options

**Feature:** webhook-integrations · **Type:** feat

- `packages/agents/src/types.ts`: `WebhookKind`, `IntegrationOptions`;
  `AgentWebhookInput.kind / options / targetLambda`; `AgentWebhook.kind /
  options / targetLambda / breakerOpen`. Re-exported by `@lambforge/sdk`
  (`packages/sdk/src/types.ts`).
- The webhook selection (`documents.ts` in both packages) asks for `kind
  options targetLambda breakerOpen`.
- Versions: agents 0.0.13, sdk 0.1.6 (depends on agents ^0.0.13).
- **Test:** `npm run build && npm test` at the root (p67.test.ts checks the
  create query).
- **Debug:** "Cannot query field kind on AgentWebhook" = graphql-server older
  than plan 83 phase 1.
- **Verification:** build 5 projects OK, tests 5 projects OK.
