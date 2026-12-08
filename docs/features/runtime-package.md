# runtime-package

**Status:** 0.0.1, 2026-11-27 · **Feature:** `runtime-package`

`@lambforge/runtime` lets any JavaScript lambda tell Lambforge how it is
doing: health checks (readiness / liveness) and work that must finish
before its pod stops (`trackWork`).

## How it works

The platform asks three addresses on the runtime port 8888:
`/__lambforge/ready`, `/__lambforge/live` (Kubernetes probes, set on
environments whose image supports them) and `/__drain` (the pod's preStop
hook, Environment annotation `lambforge.io/drain-path`). The runtime image
answers them from two process-wide objects this package owns:

- the health registry on `globalThis[Symbol.for('lambforge.health')]`
  (`HealthRegistry`: `register`, `unregister`, `run$`);
- the work counter on `globalThis[Symbol.for('lambforge.work')]`
  (`WorkCounter`: `hold()` -> release, `value`).

Whoever loads first creates them (normally the runtime, before user code);
every copy of the package uses the existing one. A lambda's copy may be
another version than the runtime's, so only `HealthRegistryLike` /
`WorkCounterLike` may be relied on across copies, and `probe$` duck-types.

## Files

- `packages/runtime/src/health.ts` - registry, `healthAnswer`, `probe$`, `failAfterMs`
- `packages/runtime/src/work.ts` - `WorkCounter`, `trackWork`
- `packages/runtime/src/drain.ts` - `waitForIdle$` for runtimes
- `packages/runtime/test/runtime.test.ts`

## Config

- `LAMBFORGE_HEALTH_FAIL_AFTER_MS` (60 s): how long a liveness check fails before `/live` is 503.
- `LAMBFORGE_DRAIN_MIN_MS` (5 s) / `LAMBFORGE_DRAIN_MAX_MS` (1 h): drain bounds (the pod's grace period, function timeout + 10 s, is the real cap).

## How to test

`npm test` - registry, timeouts, global sharing, trackWork (Observable,
Promise, by hand), waitForIdle$.

## How to debug

- The lambda's logs: `[health] <name> failing: <error>` / `[health] <name> recovered`, one line per change (a Kubernetes probe event carries only the HTTP status).
- `/__lambforge/ready` lists every check and its last error.
- A check registered but never shown: the lambda's bundle created its own
  registry before the runtime did - the runtime image is older than 0.0.98.
- A pod stopped during background work: the work was not wrapped in
  `trackWork`, or ran longer than the grace period.

## Next steps

See the owner's ideas list in the platform memory: secrets/config readers,
typed env, logger, local dev server, `onDrain` hooks, metrics.

Request lines (0.0.11, environment "Line for every request" ->
LAMBFORGE_LOG_REQUESTS=true): a runtime calls `writeRequestLine({ method,
path, status, ms, operation, requestId })` once a response is finished.
`requestLine` gives one JSON line - `_msg` "POST /graphql GetTasks 200 84 ms",
`kind: "request"`, method, path, status, ms, operation, requestId - level
error for 5xx, warn for 4xx, else info. Health and lifecycle paths
(`QUIET_PATHS`) print nothing; `operationNameOf(body)` reads a GraphQL
operationName. With "Request id on log lines" also on, the request line and
every line the request printed share one requestId.
