# @lambforge/runtime

Tell [Lambforge](https://lambforge.com) how your lambda is doing. Works in any
JavaScript lambda: a plain function, Express, Hono, `@gapi/core`...

```sh
npm install @lambforge/runtime
```

## Health checks

```ts
import { registerHealthCheck } from '@lambforge/runtime';

// readiness: while it fails, the pod gets no new requests
registerHealthCheck({ name: 'redis', check: () => redis.ping() });

// liveness: failing for 60 s restarts the container - use it only when a
// restart is the fix (a client stuck disconnected), never for a dependency
// that is simply down
registerHealthCheck({
  name: 'nats',
  liveness: true,
  check: () => nats.flush(),
  timeout: 2000, // ms, the default
});
```

A check fails when it throws, rejects, errors (an Observable) or takes longer
than `timeout`. Check with a real round trip (`ping`, `flush`), not with a
"connected" flag: clients often keep that flag true while they reconnect.

The runtime answers Kubernetes from these checks:

| Address (port 8888) | Asked | 503 means |
|---|---|---|
| `/__lambforge/ready` | every 10 s | take the pod out of rotation |
| `/__lambforge/live` | every 15 s | restart the container (a `liveness` check failing for `LAMBFORGE_HEALTH_FAIL_AFTER_MS`, default 60 s) |

Both answer 200 when nothing is registered. Every change of a check is
logged once (`[health] redis failing: <error>`, `[health] redis recovered`),
so the lambda's logs say which check failed and why.

## Work that must finish (`trackWork`)

When a pod is removed (a deploy, a scale-down, an idle pod, a machine being
drained) Lambforge keeps it until no request is running. Work outside a
request is invisible to it unless you wrap it:

```ts
import { trackWork } from '@lambforge/runtime';

trackWork(job$).subscribe();        // an Observable: counted while subscribed
await trackWork(sendEmails());      // a Promise: counted until it settles
const done = trackWork(); /* ... */ done();   // by hand
```

The pod is still stopped at its grace period (the function timeout + 10 s):
raise the function timeout for long jobs.

## Logs (`log`)

Every line a lambda prints shows on the project's Logs page. A line that is
one JSON object is split into fields: `_msg` is the text, `level` the level,
every other key a field you can filter on.

```ts
import { log } from '@lambforge/runtime';

log.info('order paid', { orderId, amount });
log.error('payment failed', { orderId, err }); // an Error keeps message + stack
const orders = log.child({ module: 'orders' }); // adds module to every line
```

**Request ids.** Turn on "Request id on log lines" on the environment (or
`logRequestId: true` in lambforge.yaml). The runtime then gives every request
an id (the caller's `x-request-id` header when it is sane, else a new UUID,
sent back as `x-request-id`), and every line printed while that request is
handled carries it - `log` lines AND plain `console.log` lines, which become
JSON `{ "_msg", "level", "requestId" }`. Click the `requestId` of a line on
the Logs page to see that one request from start to end. Lines outside a
request (start-up, timers, queue consumers) stay plain; wrap such work in
`runWithRequestId(id, fn)` to follow it too. `currentRequestId()` gives the
id (to pass it on to another service).

It is off by default: on a lambda that prints a lot, the extra JSON costs a
little CPU on every line.

**A line for every request.** Turn on "Line for every request" on the
environment (or `logRequests: true` in lambforge.yaml). The runtime then
prints one line per handled request -
`POST /graphql GetTasks 200 84 ms` (JSON with `kind: "request"`, method,
path, status, ms, the GraphQL `operation`, `requestId`): error for 5xx, warn
for 4xx. Health and lifecycle calls print nothing. With request ids on too,
click that line's `requestId` to see everything the request printed. Your
own server can print the same line with `writeRequestLine({ method, path,
status, ms })`.

## How it fits together

The platform only asks three addresses on the runtime port: `/__lambforge/ready`,
`/__lambforge/live` and `/__drain`. Lambforge's runtime images answer them from
what this package registered (the registry and the work counter live on
`globalThis[Symbol.for('lambforge.health' | 'lambforge.work')]`, so the runtime
and every copy of this package in a bundle share them). A container in another
language can answer the same addresses itself.

Needs the runtime image `rxdi/fission-nodejs-graphql` 0.0.99 or newer for
`trackWork` (0.0.98 for health checks). Elsewhere (local dev, tests,
older runtimes) everything works and is simply never asked.
