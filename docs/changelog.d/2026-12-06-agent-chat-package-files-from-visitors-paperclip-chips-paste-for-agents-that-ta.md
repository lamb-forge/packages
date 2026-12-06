## 2026-12-06 - agent-chat-package: Files from visitors: paperclip, chips, paste, for agents that take files

**Feature:** agent-chat-package · **Type:** feat

- 0.0.7: an agent with `allowAttachments` (Embed -> Visitors may attach
  files) shows a paperclip. Visitors pick or paste images, PDFs and text
  files, which show as chips with Remove above the composer; sending
  uploads them through `@lambforge/agents` 0.0.5 and then sends the
  message. Agents without the switch show no paperclip, and `attach()` /
  pasting are refused with `attachments-off` (the server refuses as well).
  Files the API would refuse are refused before upload (type, size, count).
  Files without text send `strings.filesOnly`. Seven new error strings
  (en, bg).
- **Test:** run `npm test -w @lambforge/agent-chat`. `reducer.test.ts` "files:
  ..." covers the gate on the agent's switch, the pre-checks, removal,
  clearing on send and on another agent. `chat.test.ts` "files: ..." covers
  the paperclip only with the switch, the chips, Remove, and the default
  text with the attachments passed to `send`.
- **Debug:** no paperclip means the agent's `allowAttachments` is false in
  `sessionAgents` (needs graphql-server with chat-attachments). An upload
  CORS error in the browser means the bucket's CORS must allow PUT from the
  site's origin.
- **Verification:** 19/19 tests, `npm run lint` (public types check) OK,
  build OK: agent-chat.js 42 KB gzip.
