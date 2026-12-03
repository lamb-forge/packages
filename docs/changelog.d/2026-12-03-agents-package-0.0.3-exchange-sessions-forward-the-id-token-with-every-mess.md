## 2026-12-03 - agents-package: 0.0.3: exchange sessions forward the id token with every message; agent-chat 0.0.5

**Feature:** agents-package · **Type:** feat

- `AgentClientOptions.credential` (`Lazy<string | null | undefined> | false`):
  sent as `credential` with every `send` (fetched fresh per message).
  Default with `exchange`: its `idToken`, so a `forward` (or `auto`) agent's
  MCP server gets the user's own token without app code - before, the chat
  component never sent one and a `forward` agent answered every message
  with `credential-expired`. `send(text, { credential })` still wins;
  `credential: false` turns it off. `AgentClient.credential$()` public.
- `@lambforge/agent-chat` 0.0.5: depends on ^0.0.3 so the script-tag
  bundle carries it (no element change - it uses `client.send`).
- **Test:** `npm test -w @lambforge/agents` (2 new cases: exchange
  forwards a fresh id token; `false` / explicit credential).
- **Debug:** a `forward` agent answering `credential-expired` = no
  credential (an old client) or one that does not verify against the
  session's provider / names another subject.
- **Verification:** agents lint + 24/24 tests green.
