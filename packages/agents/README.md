# @lambforge/agents

Put your [Lambforge](https://lambforge.com) agents on your own site or API.
Your server mints a short-lived session for each of your users; the browser
(or any Node process) chats with the agent and gets the answer as live
events. Every method returns an RxJS `Observable`.

```sh
npm install @lambforge/agents rxjs
```

## On your server: sessions (and agents)

Create a **secret** agent key (`lfk_...`) in the dashboard with the scopes you
need (`agents:session` to mint sessions, `agents:manage` to manage agents).
It never leaves your server.

```ts
import { Lambforge } from '@lambforge/agents';

const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_KEY, projectId: '...' });

// e.g. GET /agent-token for a signed-in user
lf.sessions
  .create({ subject: user.id, claims: { companyId: user.companyId } })
  .subscribe(({ token, expiresAt }) => res.json({ token, expiresAt }));

lf.agents.list();              // create / get / update / delete / embed (publish)
```

## In the browser: chat

```ts
import { AgentClient } from '@lambforge/agents';

const client = new AgentClient({
  getToken: () => fetch('/agent-token').then((r) => r.json()),
});

const chat = client.agent('Support').conversation();   // a new conversation
chat.send('Which invoices are overdue?').subscribe((event) => {
  if (event.type === 'message' && event.data.role === 'assistant') show(event.data.text);
  if (event.type === 'error') showError(event.data.code); // limit-reached, cap-reached, ...
});
```

`send` emits that run's events (your message, `run-started`, the answer,
then `done` or `error`) and completes. Events arrive in order without
duplicates; a dropped connection reconnects and catches up. Without a
WebSocket (`WebSocket: false`, or Node < 22 without the `ws` package) the
client polls.

While the model writes, the WebSocket also delivers `delta` events:
`data.text` is the **whole** text written so far (replace, don't append),
`data.segment` grows when tools ran in between (start over). Deltas are live
only - not stored, not in catch-up or polling, `seq` 0 - and the `message`
event that follows is the answer:

```ts
conversation.send('How many open tasks do I have?').subscribe((e) => {
  if (e.type === 'delta') render(e.data.text); // as it is written
  if (e.type === 'message' && e.data.role === 'assistant') render(e.data.text); // final
});
```

Other ways to get a session:

```ts
// the visitor's own sign-in token (an identity provider of your project)
new AgentClient({ exchange: { projectId, idToken: () => auth.currentUser.getIdToken() } });

// (each message then carries a fresh idToken as the credential, so agents whose
// MCP server receives `forward` get the user's own token; `credential: false` = never)

// anonymous visitors: a publishable key (lfp_...) + a Cloudflare Turnstile token
new AgentClient({ anonymous: { publishableKey: 'lfp_...', turnstileToken: () => turnstile.getResponse() } });
```

More: `client.agents()`, `client.conversations()`,
`client.agent(name).conversation(id).history() / .events() / .abort()`,
`send(text, { credential })` for `forward` agents (your user's own token
goes to your MCP server only, never stored).

## On your MCP server: who is asking (`signed` agents)

```ts
import { verifyAgentAssertion } from '@lambforge/agents/node';

verifyAgentAssertion(req.headers.authorization, {
  projectId: '...',
  audience: 'https://your-mcp-url',   // optional
}).subscribe(({ subject, claims, agent }) => ...);
```

Checks the ES256 signature against
`https://api.lambforge.com/agents/jwks.json` (cached, refetched for a new
key), the issuer, the expiry, your project and the audience.

## Errors

Failures are `LambforgeError` with a `code`: `limit-reached`,
`cap-reached`, `agent-unavailable`, `session-expired`,
`credential-expired`, `aborted`, `internal`, `unauthorized`,
`bad-request`, `network`. A refused session is renewed once
automatically; a message is never resent.
