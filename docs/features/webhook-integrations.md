# Webhook integrations - SDK slice

Canonical: graphql-server `docs/features/webhook-integrations.md` (plan 83).

`@lambforge/agents` 0.0.13 / `@lambforge/sdk` 0.1.6:

- `AgentWebhookInput.kind?: WebhookKind` (`url` default | `slack` |
  `mattermost`) - set when creating, never changes; `options?:
  IntegrationOptions` (`style` compact | detailed, `mention` none | here |
  channel - on critical events only); `targetLambda`.
- `AgentWebhook.kind / options / targetLambda / breakerOpen`; for an
  integration `url` is only the masked address (the real one is a
  credential, never returned).
- The webhook documents select the new fields.

```ts
lf.webhooks.create({
  kind: 'slack',
  url: 'https://hooks.slack.com/services/T000/B000/XXXX',
  events: ['lambda.deploy.failed', 'lambda.deploy.rolledback'],
  options: { style: 'detailed', mention: 'here' },
});
```
