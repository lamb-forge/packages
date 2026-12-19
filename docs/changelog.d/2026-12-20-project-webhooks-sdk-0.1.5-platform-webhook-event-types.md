## 2026-12-20 - project-webhooks: sdk 0.1.5 - platform webhook event types

**Feature:** project-webhooks · **Type:** feat

- `packages/sdk/src/types.ts`: `PlatformWebhookEventType` (graphql-server
  plan 82: lambda build / deploy / rollback, restarts, log alerts, clusters,
  databases, domains, limits, spend limit, plan changed, promotion redeemed,
  security, critical advice) is part of `WebhookEventType`;
  `LambdaDeployEventData` (deployments) and `PlatformNoticeEventData` (the
  other platform notices: title, severity, resource, link, source - security
  without a description) type `WebhookEvent.data` through
  `AllWebhookEventData`. Exported from `@lambforge/sdk/webhooks` and
  `@lambforge/sdk/node`.
- `WebhookEventInfo.groupId` and the catalogue query asks for it (the
  group a plan opens, entitlement `webhookEventGroups`).
- **Test:** `npm test --workspace packages/sdk` - the catalogue query test
  expects `event group groupId description`.
- **Debug:** an event type the SDK does not list still arrives (`type` is
  the server's string); `verifyWebhook` is unchanged.
- **Verification:** sdk tests 36/36, `npm run build` clean.
