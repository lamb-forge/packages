# Lambforge packages

The `@lambforge/*` npm packages. One version for every package (lerna
fixed mode), like `@rxdi/*` and `@gapi/*`.

| Package | What |
|---|---|
| [`@lambforge/runtime`](packages/runtime) | health checks and `trackWork` for any JavaScript lambda |

## Work on it

```sh
npm install
npm run build
npm test
```

## Release

```sh
npm run release        # lerna version patch: every package, one commit + tag
git push --follow-tags  # CI (Publish) publishes every version not yet on npm
```

The Publish workflow runs on every push to `main` and only publishes a
version that npm does not have yet, so a normal commit publishes nothing.
It needs the repository secret `NPM_DEPLOY_TOKEN`.
