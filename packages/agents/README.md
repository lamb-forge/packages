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

While the agent runs tools, `step` events (also live only, `seq` 0) say it
is working: `data.step` counts the tool calls, `data.tool` is the tool's
name only when the owner turned on **Embed -> Show visitors which tools the
agent calls**, else `null` - show a generic "checking..." then. One answer
has a budget the owner sets in Embed: `maxToolCalls` (default 12) and
`runTimeoutSeconds` (default 120). Past the calls, or late in the time, the
agent answers with what it has; at the end the run fails with `timeout`.

```ts
conversation.send('What do I owe this quarter?').subscribe((e) => {
  if (e.type === 'step') showProgress(e.data.tool ?? 'Checking the data');
});
```

**Work your page starts (not the visitor's chat).** A conversation your own
code runs - "read this uploaded document", "summarise this invoice" - is a
`task`: the chat widget never resumes it and `conversations()` leaves it
out unless you ask for `'task'` or `'all'`.

```ts
const task = client.agent('Accountant').conversation({ kind: 'task' });
task.send('Read the invoice', { attachments: [file] }).subscribe(...);
client.agent('Accountant').conversations('task'); // only these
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

## Ratings

```ts
const c = client.agent('Support').conversation(conversationId);
c.rate(answerId, 'up').subscribe();
c.rate(answerId, 'down', 'The total was wrong').subscribe(); // comment: thumbs down only
c.rate(answerId, null).subscribe(); // take it back
```

`answerId` is the `id` of an assistant `message` event (or of a message in
`history()`, which also carries `feedback`). An agent with
`allowFeedback: false` refuses ratings.

## Files with a message

When the agent's owner turns on **Embed -> Visitors may attach files**, a
message can carry images, PDFs and text files - a receipt to read, an
invoice to check:

```ts
// browser: a File / Blob; Node: a Buffer, Uint8Array, ArrayBuffer or base64
chat
  .send('Read this receipt', {
    attachments: [{ name: 'receipt.jpg', mimeType: 'image/jpeg', data: file }],
  })
  .subscribe(handle);
```

Each file goes straight to storage through a short-lived signed URL, then
the message is sent with them (`createAgentAttachmentUpload`, a `PUT`,
`sendAgentMessage(attachments)`). Upload ahead of time with
`client.uploadAttachment(agent, file)` and send `{ attachmentIds: [id] }`.
`mimeType` may be left out for a Blob / File with a type or a `data:` URL.

Limits: images (PNG, JPEG, WebP, GIF) 5 MB, PDF 10 MB, text / CSV /
Markdown / JSON / YAML 1 MB; at most 5 files and 15 MB a message. The
agent's model must read the kind, or the send fails with
`attachments-unsupported`. Stored messages list their files
(`message.attachments`), and `EmbedAgent.allowAttachments` says whether to
show a paperclip.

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

## Skills and knowledge (server, secret key)

Give agents **skills** (instructions loaded when a question needs them) and
**knowledge** (named sets of facts they search, read-only). The key needs
`skills:manage` / `knowledge:manage` - switch them on when you create it.

```ts
import { lastValueFrom } from 'rxjs';

const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_KEY!, projectId });

// a collection, kept equal to your data: only changed items are re-embedded
await lastValueFrom(lf.knowledge.createCollection({ name: 'vat-rules-bg', title: 'VAT rules' }));
const result = await lastValueFrom(
  lf.knowledge.sync('vat-rules-bg', [
    { title: 'Standard rate', text: 'The standard VAT rate is 20 %.' },
    { title: 'Threshold', text: 'Registration above EUR 51 130 turnover.' },
  ]),
); // { added, updated, removed, unchanged }

// a skill that opens the collection only when it is loaded
const skill = await lastValueFrom(
  lf.skills.create({
    title: 'VAT questions',
    description: 'VAT rates, thresholds and deadlines',
    instructions: 'Quote the rule and its article. Say when you are not sure.',
    knowledge: ['vat-rules-bg'],
  }),
);
await lastValueFrom(lf.agents.setSkills(agentId, [{ skillId: skill.id, mode: 'auto' }]));

// or search it from the agent's first message
await lastValueFrom(lf.agents.setKnowledge(agentId, ['vat-rules-bg']));
await lastValueFrom(lf.knowledge.search('hotel VAT', ['vat-rules-bg']));
```

`sync` handles up to 500 items (titles unique); `add` up to 100 a call.
From files in CI, `gcli agent:knowledge:push <collection> ./docs` does the
same with a CI/CD token that has `knowledge:write`.

## Embeddings for your own vector store (server, secret key)

Keep your own knowledge graph (for example the FalkorDB plugin in your
project) without an embedding provider of your own: Lambforge turns texts
into vectors and bills the tokens as the project's AI usage (an
"Embeddings" line on the invoice, its price in your plan). The key needs the
scope `embeddings:create`; the plan needs the Embeddings API.

```ts
const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_KEY!, projectId });

// store: documents (no instruction)
lf.embeddings.create(chunks.map((c) => c.text)).subscribe(({ model, vectors }) =>
  saveVectors(chunks, vectors, model),
);

// search: a query (an instruction in front, yours or a neutral one)
lf.embeddings
  .create([question], { kind: 'query', instruction: 'Find the law article that answers it' })
  .subscribe(({ vectors: [v] }) => searchVectors(v));
```

- `model` defaults to `qwen/qwen3-embedding-8b` and that default never
  changes; the answer names the model - store it, and embed queries with the
  same one (vectors of different models never match). `qwen/qwen3-embedding-4b`
  is the other choice.
- `dimensions`: default 1024, up to the model's size (cut and re-normalised).
- Limits: 100 texts a call, 8 KB each, and the plan's tokens a month
  (`embeddings-cap-reached`); a plan without it answers `embeddings-off`.

## Usage and cost for your own statistics (server, secret key)

What your agents cost you so far - tokens, money, conversations - per day,
agent, model and visitor, from the same ledger the dashboard's Usage tab
and the invoice use. The key needs the scope `usage:read`.

```ts
const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_KEY!, projectId });

// the whole project, this month
lf.usage.get({ from: '2026-12-01' }).subscribe((u) => {
  console.log(u.totals.costAmount, u.currency); // e.g. 4.27 EUR
  for (const m of u.models) console.log(m.modelName, m.totalTokens, m.costAmount);
});

// one of your users (the subject you create its sessions with), last 90 days
lf.usage.get({ subject: user.id, days: 90 }).subscribe((u) => show(u.totals, u.days));
```

- Filters: `agentId`, `subject` (exact), `days` (1-400, default 30) or
  `from` / `to` (`YYYY-MM-DD`, UTC). Days are UTC; the ledger keeps 400 days.
- Every row has `totalTokens`, `promptTokens`, `completionTokens`,
  `cachedTokens`, `costAmount` (what you are charged, 0 inside the plan's
  included tokens), `listCostAmount` (at the model's price, what the spend
  caps count), `conversations` and `requests` (model calls).
- The report also has `days`, `agents`, `models`, the 10 most expensive
  `subjects`, this `month` / `today` against the plan's caps and the thumbs
  up / down `feedback`.
- A key limited to some agents must pass `agentId` (one of its agents).
- The numbers are settled when an answer finishes; an answer still running
  shows in `month.reserved` / `today.reserved` only.

## Errors

Failures are `LambforgeError` with a `code`: `limit-reached`,
`cap-reached`, `agent-unavailable`, `session-expired`,
`credential-expired`, `aborted`, `timeout`, `internal`, `unauthorized`,
`embeddings-off`, `embeddings-cap-reached`,
`bad-request`, `network`, and for files `attachments-off`,
`attachments-unsupported`, `attachment-invalid`, `attachment-too-large`,
`attachment-limit`, `attachment-missing`, `attachment-not-uploaded`. A refused session is renewed once
automatically; a message is never resent.
