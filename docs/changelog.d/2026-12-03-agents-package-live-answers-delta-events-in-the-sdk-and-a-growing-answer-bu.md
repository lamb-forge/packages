## 2026-12-03 - agents-package: Live answers: delta events in the SDK and a growing answer bubble in <lambforge-agent-chat>

**Feature:** agents-package · **Type:** feat

- `@lambforge/agents`: `AgentEvent` has `delta` (`{ segment, text }` - the
  whole text of the segment so far; live only, `seq` 0). `AgentClient.events`
  passes deltas straight through outside the `seq` ordering (no gap, no
  catch-up), so `send()` streams them between `run-started` and the answer.
  Server side: graphql-server `agent-embed/live-answer.ts`.
- `@lambforge/agent-chat`: `state.live` from deltas, shown as a growing
  assistant bubble instead of "thinking" (caret, reduced-motion aware,
  `aria-busy` log), replaced by the stored answer; stop / error / run end
  clear it; live text scrolls only a reader who is at the bottom.
- **Test:** `npm test` in packages/agents ("delta events pass straight
  through") and packages/agent-chat (reducer: "deltas show the answer...",
  "no live text outside a run...").
- **Debug:** no live text = no `delta` on the socket (server/adapter) or
  polling mode (`WebSocket: false` never gets deltas). Text jumping back =
  out-of-order deltas of one segment; the reducer keeps the longer text.
- **Verification:** agents 25/25, agent-chat 17/17, `tsc --noEmit` clean
  for both, `npm run build` ok.
