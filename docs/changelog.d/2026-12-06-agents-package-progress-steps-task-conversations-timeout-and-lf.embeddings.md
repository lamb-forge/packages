## 2026-12-06 - agents-package: Progress steps, task conversations, timeout and lf.embeddings.create (agents 0.0.8, agent-chat 0.0.9)

**Feature:** agents-package · **Type:** feat

- Asked by the Accountant (2026-12-06) and the owner:
  - `@lambforge/agents` 0.0.8: `step` events pass through like `delta`
    (`{ step, tool }`, tool null unless the agent shows tool details);
    `conversation({ kind: 'task' })` (kind sent with the first message only)
    and `conversations(kind)`; error codes `timeout`, `embeddings-off`,
    `embeddings-cap-reached`; embed settings `maxToolCalls`,
    `runTimeoutSeconds`; `lf.embeddings.create(texts, { kind, model,
    dimensions, instruction })` (secret key with `embeddings:create`).
  - `@lambforge/agent-chat` 0.0.9: "Thinking - Checking the data" or
    "Thinking - Looking at: List invoices" from the step events
    (`strings.checking`, `strings.lookingAt`, `toolLabel`), the `timeout`
    error text; the widget's history already gets chat conversations only
    (the API's default).
- **Test:** `npm test` in packages/agents (41: step passthrough, task kind,
  embeddings variables + `embeddings-off`) and packages/agent-chat (22:
  step notice reducer).
- **Debug:** no progress line = the agent's run sends no `step` events
  (graphql-server embed-run-budget / reply$) or the widget is < 0.0.9;
  `embeddings-off` = the project's plan (Admin -> Entitlements).
- **Verification:** agents 41/41, agent-chat 22/22, both typecheck and
  build clean (widget typechecked against the worktree SDK).
