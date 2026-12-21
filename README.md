# Lambforge packages

The `@lambforge/*` npm packages. One version for every package (lerna
fixed mode), like `@rxdi/*` and `@gapi/*`.

| Package | What |
|---|---|
| [`@lambforge/runtime`](packages/runtime) | health checks and `trackWork` for any JavaScript lambda |
| [`@lambforge/agents`](packages/agents) | embedded agents: visitor chat (browser and Node) |
| [`@lambforge/agent-chat`](packages/agent-chat) | `<lambforge-agent-chat>` web component |
| [`@lambforge/sdk`](packages/sdk) | your server with one API key: billing, AI usage and budgets, webhooks, agent sessions |
| [`@lambforge/net-guard`](packages/net-guard) | SSRF guard: only public addresses for URLs a user typed (no dependencies) |

## Work on it

```sh
npm install
npm run build
npm test
```

## Release

```sh
npm run release        # lerna version patch (independent): each changed package +1 patch, one commit + a tag per package
git push --follow-tags  # CI (Publish) publishes every version not yet on npm
```

The Publish workflow runs on every push to `main` and only publishes a
version that npm does not have yet, so a normal commit publishes nothing.
It needs the repository secret `NPM_DEPLOY_TOKEN`.
