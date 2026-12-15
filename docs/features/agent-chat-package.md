# agent-chat-package - `@lambforge/agent-chat`

`<lambforge-agent-chat>`: the visitor chat for embedded agents
(graphql-server plan 51, phase 3), on top of `@lambforge/agents`. README =
the user-facing docs.

## Shape

The gql-fission / legends stack (owner's choice 2026-12-03):

- **Style A component** (`@rhtml/component`, `src/element.ts`): `State` =
  the store's state, `Render` = `view(state)`; actions are `Reader`s over
  the rendered state (`send(text)([state])`, `stopAnswer()([state])`) that
  only dispatch. The JSDoc carries `@customElement lambforge-agent-chat`
  + `@attr/@prop/@fires/@slot/@csspart/@cssprop` (IDE autocompletion);
  `HTMLElementTagNameMap` types `createElement`.
- **Public types are hand-written** (`types/index.d.ts`, package `types`;
  no emitted declarations since 0.0.4): the element, `ChatStrings`,
  `stringsFor`, `LOCALES`, `turnstileToken`, `HOSTED_TURNSTILE_URL`, the
  `AgentChatEventMap` (typed `addEventListener('answer' | 'error' |
  'open-change')`) and `HTMLElementTagNameMap`. They import only
  `@lambforge/agents`. Emitted `.d.ts` files referenced the bundled
  `@rxdi/redux-store`, `ts-action` and `@rxdi/lit-html`, which consumers do
  not install - type errors without `skipLibCheck`. `npm run lint` compiles
  `test/public-types.check.ts`, which fails when the element and the
  public types drift apart (renamed / retyped member). Store internals and
  `renderMarkdown` are still in the JS, but not part of the typed API.
- **One `@rxdi/redux-store` store per element** (`src/store/`, like legends'
  AdminStore, but not a DI singleton - a page may hold several chats; no
  `@rxdi/core` in a script-tag bundle). `ts-action` creators, a pure
  `chatReducer`, effects in `ChatEffects`:
  - `connect$` - first time shown: `agents()` -> `agentsLoaded`
  - `select$` - agentsLoaded / pickAgent -> latest conversation ->
    `historyLoaded` (+ `resume` when it was answering)
  - `run$` - sendMessage / resume -> the run's events until done / error;
    `switchMap` (one run at a time), cancelled by stop / pick / new
  - `abort$` - stop -> `abortAgentRun`
  - `failures$` - `failed` -> the `error` DOM event
  `connect$` is registered LAST: an inline chat starts it during store
  construction and the others must already listen (a test covers it).
  `sendMessage` / `stop` carry agent + conversation in the payload (no
  reliance on whether effects see the state before or after the reducer).
- **Live answer:** `delta` events fill `state.live` (`{ runId, segment, text }`
  - the whole segment text, so the reducer replaces it; an older segment or
  a shorter text of the same segment is ignored, deltas outside a run too).
  The view shows it as an assistant bubble (`part="message assistant live"`,
  a caret, no blink under `prefers-reduced-motion`) instead of "thinking";
  the stored `message`, stop, error or the run's end clear it. The log is
  `aria-busy` while it grows (screen readers announce the final answer
  once). New messages always scroll down; live text follows only a reader
  who is at the bottom.
- The store is created in `State` (cold `defer`) and destroyed with
  <r-renderer>'s subscription (`finalize`).
- `markdown.ts`: answers as lit templates (text bindings only; links only
  http(s)/mailto). `strings.ts`: en + bg. `turnstile.ts`: own widget
  (`turnstile-sitekey`) or the hosted page in an iframe (token posted only
  to the embedding origin).

## Build

- `scripts/esbuild-common.mjs`: `lit-subpaths` (`@rxdi/lit-html` requires
  `lit-html/directive` without `.js`; lit's exports list only `.js`).
- npm entries (`dist/index.mjs|cjs`): the rhtml/lit/store stack bundled,
  `@lambforge/agents` + `rxjs` external.
- `dist/agent-chat.js`: the script-tag IIFE (`src/auto.ts` mounts from the
  script's `data-*`), the SDK from source. 122 KB / 39 KB gzip since
  `@rxdi/redux-store` 7.0.1 ships an ES build (`module` -> `dist/esm`): its
  CommonJS `require('rxjs')` used to pull in all of rxjs (0.0.2: 174 KB /
  53 KB). Left to gain (~4 KB gzip): `@rxdi/lit-html` is CommonJS and
  `export *`s lit's hydrate / polyfill support and every directive.
- Tests: `scripts/test.mjs` bundles `test/*.test.ts` the same way and runs
  `node --test` (happy-dom; `test/dom-setup.ts` must be imported first and
  forces happy-dom's Event classes over Node's).

## Hosted bot check

gql-fission `src/agent-turnstile.html` + `.js` (lambforge.com, own CSP with
`frame-ancestors https:`): renders Turnstile with Lambforge's site key and
posts `{ type: 'lambforge-turnstile', token }` to the `?origin=` it was
given only. graphql-server accepts tokens solved on lambforge.com for every
key (`AGENT_TURNSTILE_HOSTNAMES`) plus the key's own sites.

## Verification

`npm test` (reducer, markdown, element on a fake client: run, stop/abort,
errors in bg, picker + restored history, Escape, no session), and a
headless-Chromium smoke of `dist/agent-chat.js` (inline + script-tag drawer,
token-url failure).

## Files (0.0.7, feature chat-attachments)

- Store: `ChatState.files` holds the files picked for the next message, and
  `ChatMessage.attachments` the names sent with one. `addFiles` checks the
  agent's `allowAttachments` (`attachments-off` otherwise) and the API's
  limits (`attachmentsProblem` from `@lambforge/agents`). A refused pick
  keeps the files already chosen. `removeFile`. `sendMessage` carries the
  files and clears them; another agent or a new conversation drops them.
- Effects: `run$` sends `c.send(text, { attachments })`, so the SDK uploads
  each file and then sends the message. An upload failure ends the run with
  its error code.
- Element: the paperclip, a hidden file input (`accept` = the API's types
  plus .md/.csv/.yaml/.json/.txt) and pasted images appear only for an
  agent with `allowAttachments`. Chips with Remove go above the composer,
  and file names show on the visitor's bubble. Files without text send
  `strings.filesOnly`, because the API takes no empty message. Seven new
  error strings (en, bg). Public: `attach(files)`, `detach(index)`, and the
  parts `attach`, `files`, `file`.
- Tests: `reducer.test.ts` "files: ..." and `chat.test.ts` "files: ...".


## Ratings (0.0.8, plan 51 §15 #7)

- Store: `ChatMessage.feedback` (`up` / `down` / null, from the stored
  message's `feedback.rating`), `ChatState.commentFor` (the answer whose
  "what was wrong" box is open). `rate` sets the rating at once and opens
  the box on a fresh thumbs down; `rateFailed` puts the earlier rating back;
  `closeComment`. Effect `rate$` calls `conversation.rate(...)`.
- Element: two thumbs under every stored answer of a conversation (not on
  `local:` bubbles), hidden when the agent's `allowFeedback` is false; the
  same thumb again clears; `aria-pressed` on the chosen one and a short
  thanks. Strings `helpful`, `notHelpful`, `whatWentWrong`, `sendFeedback`,
  `skipFeedback`, `thanks` (en, bg); parts `rate`, `thumb-up`,
  `thumb-down`, `feedback-comment`.
- Tests: `chat.test.ts` "thumbs: ...".

## Usage element and cost per answer (0.0.11, plan 67)

- `<lambforge-agent-usage>` (`src/usage-element.ts`, styles `src/usage-styles.ts`): one source of
  `.report`, `.getReport({ days })` (value / Promise / Observable) or `usage-url` (GET with
  credentials, `?days=N` added unless present; 401/403 -> code `unauthorized`, else `network`).
  State is `reload$.pipe(switchMap(load))` with a `loading` state first; `OnUpdate` reloads when a
  source or `days` changed after the first load; `reload()` is public. Days are always filled
  (`fillUsageDays`); bars show cost, or tokens while every day cost 0.
- CDN: `dist/agent-usage.js` (element only; the SDK aliased to `../agents/src/usage.ts` because
  the operation documents are template literals esbuild never drops). `dist/agent-chat.js` is
  built from `auto.ts`, which imports `./element` only.
- `show-cost` on the chat: `done.data.cost` goes onto the answer of the same `runId` (else the last
  answer) - `ChatMessage.cost`; the line uses `formatMoney` / `formatNumber` (`src/format.ts`,
  Intl in the chat's locale).
- Tests: `test/usage.test.ts`, "show-cost" in `chat.test.ts` and `reducer.test.ts`.

