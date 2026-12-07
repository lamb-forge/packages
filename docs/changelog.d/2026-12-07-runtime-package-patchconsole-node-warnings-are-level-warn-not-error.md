## 2026-12-07 - runtime-package: patchConsole: Node warnings are level warn, not error

**Feature:** runtime-package · **Type:** fix

- With request ids on, Node's own warnings (`(node:7) [DEP0005] DeprecationWarning: ...`, `(node:7) [MONGOOSE] Warning: ...`, printed through console.error) became `level: error` and inflated the Logs page error counts (seen on graphql-server-lambdas after the 0.0.104 rollout). `consoleLevel(level, text)` maps them to `warn`; any other console.error stays `error`.
- **Test:** `npm test` (consoleLevel).
- **Debug:** a warning still at error = a format the regex `\(node:\d+\) (\[[\w-]+\] )?\w*Warning:` does not match.
- **Verification:** images nodejs-graphql 0.0.105 + derived.
