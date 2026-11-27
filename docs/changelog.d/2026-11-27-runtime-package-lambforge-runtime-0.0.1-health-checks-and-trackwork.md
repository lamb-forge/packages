## 2026-11-27 - runtime-package: @lambforge/runtime 0.0.1: health checks and trackWork

**Feature:** runtime-package · **Type:** feat

- New monorepo (npm workspaces + lerna fixed version 0.0.1, Publish workflow
  with `NPM_DEPLOY_TOKEN`, `lerna publish from-package`).
- `@lambforge/runtime`: `registerHealthCheck` / `unregisterHealthCheck` /
  `probe$` / `healthAnswer` (moved from the nodejs-graphql runtime's
  health.ts; checks may now also return an Observable), `trackWork`
  (Observable, Promise or by hand) on a process-wide `WorkCounter`,
  `waitForIdle$(busy, options)` for runtimes. Registries are shared through
  `Symbol.for('lambforge.health' | 'lambforge.work')`. Each change of a
  check is logged once (`[health] <name> failing: <error>` / `recovered`);
  a timeout reads `no answer within <n> ms`.
- **Test:** `npm test` - 10 node:test cases (registry, timeout, Observable
  checks, global sharing, liveness failAfter, trackWork x3, waitForIdle$ x2).
- **Debug:** `/__lambforge/ready` shows each check's error; see
  `docs/features/runtime-package.md` "How to debug".
- **Verification:** `npm run build`, `npm test` 10/10 pass, typecheck clean.
