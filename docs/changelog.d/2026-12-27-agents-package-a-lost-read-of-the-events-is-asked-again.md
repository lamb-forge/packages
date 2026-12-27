## 2026-12-27 - agents-package: a lost read of the events is asked again

**Feature:** agents-package · **Type:** fix

- `AgentClient.events` repeats `agentConversationEvents` when the request was
  lost on the way (no answer or a 5xx): 6 times, 1 s .. 15 s apart. Before, one
  such answer ended `send(...)` with an error while the run went on and its
  answer was never read. A refusal of the server still ends it at once; sending
  a message is never repeated.
- Found in Meet: the summary of a call was given up at one `500` of the router
  (a reused connection the gateway had just closed), 49 s before it was ready.
- **Test:** `npm test` in `packages/agents` ("a lost read is asked again").
- **Debug:** `Lambforge answered 5xx without agentConversationEvents` = all the
  tries were used up; look at the router's "pooled connection failed".
- **Verification:** all tests of the package, typecheck, build.
