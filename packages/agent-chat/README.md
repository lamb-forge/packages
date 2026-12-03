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

Answers render a safe markdown subset (paragraphs, lists, code, bold,
italics, http(s) links); an answer can never inject HTML.

License: MIT
