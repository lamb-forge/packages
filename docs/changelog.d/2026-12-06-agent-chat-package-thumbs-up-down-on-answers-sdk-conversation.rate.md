## 2026-12-06 - agent-chat-package: Thumbs up / down on answers; SDK conversation.rate

**Feature:** agent-chat-package · **Type:** feat

- @lambforge/agents: `AgentConversation.rate(messageId, 'up' | 'down' |
  null, comment?)` (`rateAgentMessage`; the comment only with a thumbs
  down); `AgentMessage.feedback`, `EmbedAgent.allowFeedback`,
  `AgentEmbedSettings.allowFeedback` (`src/client.ts`, `src/documents.ts`,
  `src/types.ts`). Needs the API with plan 51 ratings (the documents ask
  for the new fields).
- @lambforge/agent-chat: thumbs under every stored answer (hidden when the
  agent's `allowFeedback` is false), the same thumb again clears it, a
  thumbs down opens an optional "what was wrong" box; shown at once and put
  back if the server refuses (`rate` / `rateFailed` / `closeComment`
  actions, `rate$` effect). New strings (en, bg) and parts `rate`,
  `thumb-up`, `thumb-down`, `feedback-comment`; `types/index.d.ts` updated.
- **Test:** `npm test -w @lambforge/agents` (rate variables, no
  conversation yet) and `npm test -w @lambforge/agent-chat` (thumbs DOM
  test: rate up, down + comment, refused clear reverts; no thumbs when off).
- **Debug:** thumbs missing = the agent's `allowFeedback` is false, the
  answer is not stored yet (`local:` id) or there is no conversation; a
  rating that flips back = the server refused it (see the API's
  `agent-feedback:` errors).
- **Verification:** agents 37/37 tests, agent-chat 21/21, both tsc clean
  (agent-chat typechecked against the new SDK), both builds OK; the API side
  verified live on a local server.
