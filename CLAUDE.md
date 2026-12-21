# Lambforge packages - agent guide

npm monorepo of the `@lambforge/*` packages (npm workspaces + lerna in INDEPENDENT
mode: each package its own version). Node >= 20, TypeScript, RxJS.

- `packages/runtime` - `@lambforge/runtime`: health checks
  (`registerHealthCheck`, `probe$`) and `trackWork`, shared with the Lambforge
  runtime images through `globalThis[Symbol.for('lambforge.health')]` /
  `Symbol.for('lambforge.work')`. The runtime image
  (fission-node `nodejs-graphql`) depends on this package - change the
  contract (`HealthRegistryLike`, `WorkCounterLike`) only backwards
  compatibly: a lambda's copy may be older or newer than the runtime's.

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
