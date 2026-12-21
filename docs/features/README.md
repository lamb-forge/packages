# Features

Living docs, one per feature (what is true now). History:
`node scripts/changelog.mjs render --feature <slug>`.

## Features

- [runtime-package](runtime-package.md) - `@lambforge/runtime`: health checks + trackWork
- [agents-package](agents-package.md) - `@lambforge/agents`: embedded agents SDK (server keys/sessions, visitor chat, assertion check)
- [agent-chat-package](agent-chat-package.md) - `@lambforge/agent-chat`: `<lambforge-agent-chat>` web component + script-tag build
- [sdk-package](sdk-package.md) - `@lambforge/sdk`: server SDK with one API key (billing, AI usage/budgets, project webhooks, agent sessions/embeddings)
- [project-webhooks](project-webhooks.md) - slice: the SDK types of the project webhooks (graphql-server plan 82)
- [webhook-integrations](webhook-integrations.md) - slice: webhook kind (Slack, Mattermost) and integration options in the SDK types (graphql-server plan 83)
- [price-agreements](price-agreements.md) - slice: `@lambforge/sdk` bill returns the agreed discount (plan 81); canonical in graphql-server
- [net-guard-package](net-guard-package.md) - `@lambforge/net-guard`: SSRF / private-address guard shared by every Lambforge service (public, no dependencies)
| [lambforge-auth](lambforge-auth.md) | Lambforge Auth in the SDK (plan 88) |
