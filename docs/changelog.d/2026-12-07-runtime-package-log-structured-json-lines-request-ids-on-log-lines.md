## 2026-12-07 - runtime-package: log: structured JSON lines + request ids on log lines

**Feature:** runtime-package · **Type:** feat

- `log.debug/info/warn/error(message, fields)` + `log.child(fields)`: one JSON line each (`_msg`, `level`, fields; an Error field keeps name/message/stack; a circular field drops the fields, never the line). warn/error go to stderr.
- Request context on `globalThis[Symbol.for('lambforge.request')]` (AsyncLocalStorage), shared with the runtime image: `requestStorage`, `currentRequestId`, `runWithRequestId`, `requestIdFrom(header)` (sane caller id `[\w.:-]{1,128}` or a UUID).
- `patchConsole()` (the runtime calls it when LAMBFORGE_LOG_REQUEST_ID=true): console.* inside a request -> JSON with the requestId; outside unchanged; idempotent (marked on the console object, so several bundled copies patch once).
- **Test:** `npm test` (log.test.ts, 7).
- **Debug:** a line without requestId inside a request = the environment toggle is off or the image is older than the one with request ids.
- **Verification:** see the fission-node nodejs-graphql release.
