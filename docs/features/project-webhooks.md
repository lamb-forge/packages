# Project webhooks (slice: @lambforge/sdk)

Canonical doc: graphql-server `docs/features/project-webhooks.md` (plan 82).

This repo owns the SDK's types for the webhooks:
- `WebhookEventType` = agent + billing + `PlatformWebhookEventType`.
- `WebhookEvent.data` per type through `AllWebhookEventData`:
  `LambdaDeployEventData` (`lambda.build.*`, `lambda.deploy.*`),
  `PlatformNoticeEventData` (every other platform event; security events
  without a description).
- `WebhookEventInfo.groupId` - the group a plan opens (entitlement
  `webhookEventGroups`).
- `verifyWebhook` (`@lambforge/sdk/node`) checks the signature of every
  event the same way.
