# @lambforge/agent-chat

A chat with your [Lambforge](https://lambforge.com) agent on any site: one
script tag, or the `<lambforge-agent-chat>` web component in any framework.

## One script tag (anonymous visitors)

Publish the agent in the dashboard, create a **publishable** agent key
(`lfp_...`, safe in HTML) for your site, then:

```html
<script
  src="https://cdn.jsdelivr.net/npm/@lambforge/agent-chat/dist/agent-chat.js"
  data-key="lfp_..."
  data-agent="Support"
></script>
```

A chat button appears in the corner. Visitors pass a Cloudflare Turnstile
bot check once per session (hosted by Lambforge, or your own widget with
`data-turnstile-sitekey` - its hostname must be one of the key's sites).

## Your signed-in users

Your server mints a session per user with `@lambforge/agents` (a secret
`lfk_` key) and answers `{ token, expiresAt }`:

```html
<script src="https://cdn.jsdelivr.net/npm/@lambforge/agent-chat/dist/agent-chat.js"></script>
<lambforge-agent-chat token-url="/agent-token" agent="Accountant"></lambforge-agent-chat>
```

## In an app (npm)

```sh
npm install @lambforge/agent-chat @lambforge/agents rxjs
```

```ts
import '@lambforge/agent-chat'; // registers <lambforge-agent-chat>
import { AgentClient } from '@lambforge/agents';

const chat = document.querySelector('lambforge-agent-chat')!;
chat.client = new AgentClient({ getToken: () => fetch('/agent-token').then((r) => r.json()) });
chat.addEventListener('answer', (e) => console.log(e.detail.text));
```

Server-side rendering (Next.js, Nuxt, Angular SSR): import it in the
browser only (`useEffect(() => { import('@lambforge/agent-chat') }, [])`) -
defining a custom element needs `window`.

## Options

| Attribute | |
|---|---|
| `publishable-key` / `token-url` | the session (or the `.client` / `.getToken` properties) |
| `agent` | the agent to start with (id or name) |
| `agents` | only these agents (comma list); a picker when more than one |
| `mode` | `drawer` (default), `inline`, `fullscreen` |
| `position` | `bottom-right` (default), `bottom-left` |
| `open` | the drawer starts open |
| `theme` | `light` (default), `dark` |
| `locale` | `en`, `bg` (default: the page's `lang`); `.strings` overrides any text |
| `title` | the header (default: the agent's name) |

With the script tag the same settings are `data-*` attributes
(`data-key`, `data-token-url`, `data-agent`, `data-mode`, ...).

Events: `open-change` `{ open }`, `answer` `{ text, agent, conversationId }`,
`error` `{ code }`.

Look: CSS variables `--lf-chat-accent`, `--lf-chat-bg`, `--lf-chat-fg`,
`--lf-chat-radius`, `--lf-chat-font`, `--lf-chat-width`, ... and
`::part(launcher | panel | header | messages | message | composer | send ...)`;
the `launcher` slot replaces the button's icon. Editors that read
`@customElement` JSDoc (web-component-analyzer, lit-plugin) autocomplete
all of them.

Progress: while the agent runs tools, "Thinking" gets a second part -
"Checking the data", or "Looking at: List invoices" when the owner turned
on **Embed -> Show visitors which tools the agent calls** (only the tool's
name, never what it sent or got). Texts: `.strings.checking`,
`.strings.lookingAt`. A run over the agent's time ends with the `timeout`
error text.

Ratings: every answer gets a thumbs up / down (the same thumb again takes
it back). A thumbs down opens a short optional "what was wrong" box. The
owner reads them in Conversations and Usage, and can switch them off in
**Embed -> Visitors may rate answers**. Parts: `rate`, `thumb-up`,
`thumb-down`, `feedback-comment`.

Files: when the agent's owner turns on **Embed -> Visitors may attach
files**, the chat shows a paperclip. Visitors pick images, PDFs or text
files (or paste a picture), see them under the input and can remove one
before sending. The files go straight to storage, then the message is sent.
Agents without the switch show no paperclip, and the server refuses their
files anyway. The limits are those of the API: images 5 MB, PDF 10 MB, text
1 MB, 5 files and 15 MB a message. `el.attach(files)` adds files from your
own code. Parts: `attach`, `files`, `file`.

Answers render a safe markdown subset (paragraphs, lists, code, bold,
italics, http(s) links); an answer can never inject HTML.

License: MIT
