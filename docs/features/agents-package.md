# @lambforge/agents (embedded agents SDK)

Status: released 0.0.2 (npm) 2026-12-03. Lambforge plan 51 phase 2
(graphql-server `docs/plans/51-embeddable-agents.md` §9; the API it calls:
graphql-server `docs/features/embeddable-agents.md`).

## Pieces

| Piece | Where |
|---|---|
| `Lambforge` (server, secret `lfk_` key, refuses a browser): `agents.list/get/create/update/delete/embed`, `sessions.create` | `src/lambforge.ts` |
| `AgentClient` (browser or Node): one session source - `getToken`, `exchange` (identity provider) or `anonymous` (publishable key + Turnstile, device id in localStorage); renews 60 s before expiry and once on `session-expired` / `unauthorized` | `src/client.ts` |
| `AgentConversation`: `send(text, {credential})` = that run's events (from the visitor message, `seq - 1`, to its `done` / `error`), `events(afterSeq?)`, `history()`, `abort()` | `src/client.ts` |
| Event stream: ordered by `seq`, duplicates dropped, gaps filled with `agentConversationEvents(afterSeq)`; catch-up after every subscription start; reconnect with backoff (1 s .. 15 s, jitter); polling without a WebSocket; a read lost on the way (`network`, no status or a 5xx) is repeated 6 times over about 45 s, a refused one never | `AgentClient.events` |
| `delta` events (live answer text, `seq` 0, never stored): passed straight through, outside the `seq` ordering - no gap, no catch-up; WebSocket only (polling never sees them) | `AgentClient.events` `accept` |
| WebSocket: hand-written, both protocols. Offers `['graphql-ws', 'graphql-transport-ws']` - legacy FIRST: the current server (ws default handleProtocols + subscriptions-transport-ws) takes the first and closes 1002 on anything else (probed 2026-12-03). Follows the server's choice, so plan 53 (graphql-ws) needs no change here | `src/ws.ts` |
| HTTP: `POST <url>/graphql`, the token RAW in `authorization` (never `Bearer `) | `src/http.ts` |
| Operations in one place | `src/documents.ts` |
| `verifyAgentAssertion` (`@lambforge/agents/node`, node:crypto only): ES256 against `<url>/agents/jwks.json` (10 min cache, refetch on an unknown kid), `iss lambforge`, `typ agent-assertion`, `exp`/`nbf` with 30 s skew, `pid`, optional `aud` | `src/node.ts` |
| Errors: `LambforgeError.code` from the server's message prefixes | `src/errors.ts` |

## Sound (graphql-server feature audio-agents)

`ACCEPTED_SOUND_TYPES` + `ATTACHMENT_LIMITS.audioBytes`; kept out of
`ACCEPTED_ATTACHMENT_TYPES`, which is what the chat widget's file picker
offers. `bareType` drops the codec a recorder adds (`audio/webm;codecs=opus`):
the API and the signed URL know only `audio/webm`.

## Test

`npm test -w @lambforge/agents` (node:test via tsx): 22 tests - key and
browser refusal, raw key, session cache / renewal, exchange, anonymous,
both WebSocket protocols, gap filling, reconnect, polling, assertion
verification (good + 8 refusals).

## Debug

- `connection closed (1002)` on every connect = the client offered a
  protocol the server does not speak first (see the WebSocket row).
- `unauthorized` from `events` right after connect = the session was
  refused at `connection_init` (`connection_error session-expired`); the
  client renews once, then errors.

## Credentials for `forward` agents (0.0.3)

`credential` option: every `send` carries the visitor's own token. With
`exchange` it defaults to the `idToken` (fresh per message), so the chat
element works with `forward` agents unchanged; `false` turns it off, an
explicit `send(text, { credential })` wins.

## Files with a message (feature chat-attachments, 0.0.5)

- `src/attachments.ts`: `attachmentBytes` turns a Blob, Buffer, Uint8Array,
  ArrayBuffer or base64 string (a `data:` URL too) into bytes plus a size;
  `putAttachment$` PUTs them to the signed URL and fails with `network` on a
  non-2xx.
- `AgentClient.uploadAttachment(agent, file)` calls
  `createAgentAttachmentUpload` and then the PUT. `send(text, { attachments,
  attachmentIds })` uploads one file at a time (the order is kept) and then
  sends `sendAgentMessage(attachments)`; a failed upload stops the send
  before anything is stored.
- Types: `AttachmentInput`, `AttachmentUpload`, `MessageAttachment`,
  `EmbedAgent.allowAttachments`, `AgentEmbedSettings.allowAttachments` and
  `maxMessageLength`. Seven new error codes (`attachments-*`,
  `attachment-*`).
- Test: `test/attachments.test.ts` (6 tests, storage faked through the
  `fetch` option). Server side: graphql-server
  docs/features/chat-attachments.md.

## Ratings (0.0.7, plan 51 §15 #7)

- `AgentConversation.rate(messageId, rating, comment?)` ->
  `rateAgentMessage`; `rating` `'up'` / `'down'` / `null` (clear), the
  comment is sent only with `'down'`. Errors as usual (`bad-request` before
  a conversation exists).
- Types: `FeedbackRating`, `MessageFeedback`, `AgentMessage.feedback`,
  `EmbedAgent.allowFeedback`, `AgentEmbedSettings.allowFeedback`. The
  documents ask for these fields, so this version needs the API with
  ratings.
- Test: `test/agents.test.ts` "feedback ...".

## Plan 67: usage controls and the developer kit (0.0.12)

- Usage: `lf.usage.get({ tag, groupByTag, fillDays })`, `lf.usage.csv({ groupBy })`
  (`projectAgentUsageCsv`), `lf.usage.conversations()` (`projectAgentConversationUsage`, cursor
  pages). `fillUsageDays(report)` fills missing days client side.
- Budgets (`agentBudgets`, `setAgentBudget`, `deleteAgentBudget`, `agentBudgetStatus`) and webhooks
  (`agentWebhooks`, `createAgentWebhook`, ... `redeliverAgentWebhook`) on `Lambforge`; instruction
  versions and A/B experiments on `lf.agents`.
- Sessions: `tags` + `options` (`AgentSessionOptions`); `send(text, { output })` (JSON Schema) ->
  the answer's `message.data`; a preview's `done.data.cost` (`AnswerCost`).
- Errors: every `LambforgeError` has a `hint` (`ERROR_HINTS`); `agent-key:` refusals map by message
  pattern (`KEY_REFUSALS` in `src/errors.ts`) - keep them in step with graphql-server
  `core/permissions/agent-key.ts` wording.
- `@lambforge/agents/node`: `verifyWebhook` / `signWebhook` / `WEBHOOK_HEADERS`. The HMAC key is the
  whole secret string (`whsec_...`) as UTF-8.
- `@lambforge/agents/testing`: `createMockAgentClient` (a real AgentClient: `getToken` 'mock',
  `WebSocket: false`, polls every 10 ms, an in-memory fetch answering the visitor operations;
  `client.mock.sent / calls / conversations`) and `createMockLambforge` (usage / csv /
  conversations, budgets, webhooks, agents + versions + experiments, sessions; `answer` hook;
  `mockRefusal('code: message')`). Server-side only for the Lambforge mock (it refuses a browser
  like the real class).
- Test: `test/p67.test.ts`.

