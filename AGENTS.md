# Lambforge packages - agent guide

npm monorepo of the `@lambforge/*` packages (npm workspaces + lerna in INDEPENDENT
mode: each package its own version - a fixed-mode bump once DOWNGRADED
sdk 0.1.6 -> 0.0.11, 2026-12-21). Node >= 20, TypeScript, RxJS.

- `packages/runtime` - `@lambforge/runtime`: health checks
  (`registerHealthCheck`, `probe$`) and `trackWork`, shared with the Lambforge
  runtime images through `globalThis[Symbol.for('lambforge.health')]` /
  `Symbol.for('lambforge.work')`. The runtime image
  (fission-node `nodejs-graphql`) depends on this package - change the
  contract (`HealthRegistryLike`, `WorkCounterLike`) only backwards
  compatibly: a lambda's copy may be older or newer than the runtime's.

- `packages/agents` - `@lambforge/agents`: embedded agents SDK (plan 51
  of graphql-server). Isomorphic main entry (no node: imports - it runs in
  browsers); Node-only code goes to `src/node.ts` (`@lambforge/agents/node`).
  Keep `src/documents.ts` in sync with graphql-server's agent-embed schema.

- `packages/agent-chat` - `@lambforge/agent-chat`: `<lambforge-agent-chat>`
  (plan 51 phase 3). gql-fission stack: `@rhtml/component` Style A over a
  per-element `@rxdi/redux-store` store (`src/store/`); every request is an
  effect, the view only dispatches. Build/tests go through esbuild
  (`scripts/esbuild-common.mjs`: lit subpaths + one rxjs) - plain
  `tsc`/`node` cannot load `@rxdi/lit-html`.

- `packages/sdk` - `@lambforge/sdk` (plan 68 of graphql-server): server
  SDK with one project API key (`lfk_`, `Authorization: Bearer`): `billing`,
  `ai`, `webhooks`, `agents` as subpaths. Its AI / webhook / agent documents
  are copies of `packages/agents/src/documents.ts` (a test fails on drift);
  `/node` and `/testing` reuse agents' code, never fork it. tsconfig uses
  `node16` resolution (agents' subpath exports).

- `packages/net-guard` - `@lambforge/net-guard`: the SSRF / private-address
  guard every Lambforge service uses for URLs somebody typed (public, MIT).
  NO dependencies (Node builtins only, no rxjs - callers wrap Promises with
  `defer`). Generic defences only: no Lambforge detection rules or
  thresholds. A weakening change is a security bug; new bypass spellings
  get a test first.

Rules:
- RxJS for async flows; Promises only at a boundary.
- Every change ships with a changelog fragment
  (`node scripts/changelog.mjs new <feature> "<summary>" --type feat`) and an
  up-to-date `docs/features/<feature>.md`; `node scripts/changelog.mjs check`.
- Tests: `npm test` (node:test via tsx). Build: `npm run build`.
- Release: `npm run release` then `git push --follow-tags`; CI publishes
  (secret `NPM_DEPLOY_TOKEN`). Never `npm publish` by hand.
- Commits: the owner's name, no AI attribution.
