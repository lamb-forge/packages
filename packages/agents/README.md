# @lambforge/agents

Put your [Lambforge](https://lambforge.com) agents on your own site or API.
Your server mints a short-lived session for each of your users; the browser
(or any Node process) chats with the agent and gets the answer as live
events. Every method returns an RxJS `Observable`.

```sh
npm install @lambforge/agents rxjs
```

> **Server-side platform calls: [`@lambforge/sdk`](../sdk).** One project API
> key (Project -> API keys) for billing, AI usage and budgets, webhooks,
> sessions and embeddings - `lf.sessions.create` and `lf.embeddings.create`
> keep the same arguments and results, so a server moves by changing the
> import (and drops `projectId`: the key knows its project). The server
> methods below keep working during the transition.

## On your server: sessions (and agents)

Create a **secret** agent key (`lfk_...`) in the dashboard with the scopes you
need (`agents:session` to mint sessions, `agents:manage` to manage agents,
`usage:read`, `budgets:manage`, `webhooks:manage`, ...).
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
client polls. A read lost on the way (no connection, a 5xx) is repeated for
about 45 seconds: the run goes on without you.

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

## Sound into text (audio agents)

An agent of the kind **Audio** (AI -> Agents, a plan with audio agents)
writes down the sound it gets. One sound file with each message; the text is
an optional hint (names, special words):

```ts
client
  .agent('LISTENER')
  .conversation()
  .send('', { attachments: [{ name: 'part.webm', data: recordedBlob }] })
  .subscribe(handle);
```

The answer's `text` is what was said (empty = nobody spoke) and its `data`
is `{ seconds, language, segments: [{ start, end, text }] }`, in seconds from
the start of the file. WebM, MP4 / M4A, OGG, MP3 and WAV up to 15 MB. The
sound is deleted as soon as the text is ready. The language is the agent's,
or the session's: `sessions.create({ ..., variables: { language: 'bg' } })`.
Errors: `audio-off` (not in the plan), `audio-cap-reached` (the month's
minutes are used up).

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
- `agents` rows carry the agent's `name` and `modelName`, `feedbackByAgent`
  rows its `name`.
- Charts: pass `fillDays: true` and `days` has every day of the window,
  the quiet ones as zeros (or `fillUsageDays(report)` on a report you
  already have).

**By your own groups (session tags).** Tag sessions (see below) and read
the usage of one tag value, or split the report by a tag key:

```ts
// one school
lf.usage.get({ tag: 'school=sofia-42', days: 30 });

// every class, top 50 by cost: report.tags = [{ key, value, costAmount, ... }]
lf.usage.get({ groupByTag: 'class' }).subscribe((u) => table(u.tags));
```

With `tag` the report's `subjects` is empty (the tag ledger has no
visitors).

**CSV** for a spreadsheet or your accountant - one row per `day`, `model`,
`agent`, `subject`, `conversation` or `tag:<key>`; columns group,
conversations, requests, promptTokens, completionTokens, cachedTokens,
totalTokens, costAmount, listCostAmount, currency:

```ts
lf.usage.csv({ groupBy: 'tag:school', from: '2026-12-01' }).subscribe((csv) => res.type('text/csv').send(csv));
```

**Per conversation**, newest first, a page at a time:

```ts
lf.usage.conversations({ subject: user.id, limit: 25 }).subscribe(({ items, nextCursor }) => {
  for (const c of items) console.log(c.title, c.models, c.usage?.costAmount, c.tags);
  // next page: lf.usage.conversations({ subject: user.id, after: nextCursor })
});
```

**On your own page**: answer the report from your server and show it with
`<lambforge-agent-usage usage-url="/my/usage">` from `@lambforge/agent-chat`
(cost cards, a bar per day, models, agents).

## Session tags and options (server)

A session can carry up to 5 **tags** (your own grouping - a school, a
plan, a customer) and **options** that narrow the agent for that session
only. Options never widen: fewer tools, a smaller answer, a feature off, a
cheaper model from the agent's **session models** (dashboard -> the agent
-> Publish -> Session options).

```ts
lf.sessions.create({
  subject: student.id,
  tags: { school: 'sofia-42', grade: '5' },  // key ^[a-zA-Z][a-zA-Z0-9_]{0,31}$, value 1-64 chars
  options: {
    model: 'google/gemini-2.5-flash',       // one of the agent's session models
    denyTools: ['DeleteHomework'],          // or allowTools: [...]
    maxAnswerTokens: 800,
    attachments: false,                     // no files in this session
    feedback: false,
    liveAnswer: false,                      // no delta events
    variables: { studentName: student.firstName }, // {{studentName}} in the instructions
  },
});
```

Tags go onto every conversation of the session; usage, CSV and budgets
can then be read per tag. A refused tag or option fails with
`session-option-refused` (the message says which). Anonymous and exchanged
sessions take no tags or options.

## Structured output (JSON answers)

Give `send` a JSON Schema (root `type: 'object'`, at most 16 KB) and the
answer comes as JSON matching it - the `message` event's `data`:

```ts
const schema = {
  type: 'object',
  properties: { total: { type: 'number' }, overdue: { type: 'array', items: { type: 'string' } } },
  required: ['total', 'overdue'],
};
task.send('Sum up the open invoices', { output: schema }).subscribe((e) => {
  if (e.type === 'message' && e.data.role === 'assistant') save(e.data.data); // { total, overdue }
});
```

The server checks the answer against the schema and asks the model to
repair it once; if it still does not match, the run ends with an `error`
event `output-invalid`.

## Budgets for your customers (server)

Limit what each of your users (or groups) may spend, at the model's list
price in the project's currency - inside the plan's included tokens too.
Keys need `budgets:manage` to change budgets (`usage:read` is enough to
read them).

```ts
lf.budgets.set({ scope: 'default', daily: 0.5, monthly: 5 });              // every visitor
lf.budgets.set({ scope: 'subject', subject: 'vip-7', monthly: 50 });       // one visitor (replaces the default)
lf.budgets.set({ scope: 'tag', tagKey: 'school', tagValue: 'sofia-42', monthly: 200 }); // shared by a tag

lf.budgets.list();                      // AgentBudget[]
lf.budgets.delete(id);
lf.budgets.status({ subject: 'vip-7', tags: { school: 'sofia-42' } })
  .subscribe(({ currency, windows }) => windows.forEach((w) => console.log(w.target, w.period, w.remaining)));
```

`null` means no limit. A run over a budget is refused with
`budget-reached`; at 80 % and 100 % the webhooks get `budget.warning` /
`budget.reached` (once per window).

## Webhooks (server)

Lambforge POSTs signed events to your https endpoint: `answer.finished`
(tokens, cost, model, duration; the text with `includeText`),
`answer.failed`, `conversation.started`, `spend.warning`,
`budget.warning`, `budget.reached` and `webhook.test`. Keys need
`webhooks:manage`; at most 10 per project. Failed deliveries are retried
(1 min, 5 min, 30 min, 2 h, 6 h); 50 failures in a row turn the webhook
off.

> **Billing events** (`billing.threshold`, `plan.limit.near`,
> `billing.invoice.issued`, `billing.invoice.paid`) and the event catalogue
> are in [`@lambforge/sdk`](../sdk/README.md) (`lf.webhooks`), not here: this
> package's webhook types cover the agent events only. A server that wants
> both uses the sdk's `lf.webhooks` for the webhook and its
> `WebhookEventData` types. In the bill, "no spending limit" is
> `spendLimit: null`; `-1 = unlimited` is only used for plan / agent limits.

```ts
lf.webhooks
  .create({ url: 'https://api.example.com/lambforge', events: ['answer.finished', 'budget.reached'] })
  .subscribe(({ secret, webhook }) => saveSecret(webhook.id, secret)); // shown only now

lf.webhooks.list();  lf.webhooks.update(id, { active: false });  lf.webhooks.delete(id);
lf.webhooks.rotate(id);      // a new secret (shown once)
lf.webhooks.test(id);        // sends webhook.test, emits the delivery
lf.webhooks.deliveries({ webhookId: id, limit: 20 });  lf.webhooks.redeliver(deliveryId);
```

Check every request with `verifyWebhook` (Node). Give it the **raw** body
(with Express: `express.raw({ type: 'application/json' })`):

```ts
import { verifyWebhook } from '@lambforge/agents/node';

app.post('/lambforge', express.raw({ type: 'application/json' }), (req, res) => {
  try {
    const event = verifyWebhook({ body: req.body, headers: req.headers, secret: process.env.LAMBFORGE_WEBHOOK_SECRET! });
    if (event.type === 'answer.finished') record(event.data.subject, event.data.costAmount);
    res.sendStatus(200);
  } catch (e) {
    res.status(400).send(e.hint); // code webhook-invalid
  }
});
```

It checks `lambforge-webhook-signature: v1=<hex HMAC-SHA256(secret, "<timestamp>.<body>")>`
(constant-time) and that `lambforge-webhook-timestamp` is within
`toleranceSeconds` (default 300). The event `id` stays the same on every
retry - dedupe by it. `signWebhook({ body, secret })` makes the headers for
your own tests.

## Instruction versions and A/B tests (server)

Every change of an agent's instructions is saved as a version (the last
20 are kept). Restore one, or test two against each other - a conversation
keeps its version from start to end. The key needs `agents:manage`.

```ts
lf.agents.versions(agentId);                                  // newest first, `current` marked
lf.agents.restore(agentId, 3, 'back to the short answers');   // saved as a new version
lf.agents.setExperiment(agentId, { active: true, versionB: 5, split: 20 }); // 20 % get v5
lf.agents.experiment(agentId, 14).subscribe(({ arms }) =>
  arms.forEach((a) => console.log(a.version, a.costPerAnswer, a.feedback?.satisfaction)),
);
lf.agents.setExperiment(agentId, { active: false });         // stop
```

A session can pin a version for testing: `options: { instructionVersion: 4 }`.

## Testing your code (`@lambforge/agents/testing`)

No network, no key: the real `AgentClient` and `Lambforge` answered from
memory.

```ts
import { createMockAgentClient, createMockLambforge, mockRefusal } from '@lambforge/agents/testing';

// UI / client code: send() gives message, run-started, the answer, done
const client = createMockAgentClient({
  agents: [{ id: 'a1', name: 'Tutor' }],
  reply: (text, { output }) => (output ? { text: '{}', data: { total: 3 } } : `You asked: ${text}`),
  delayMs: 50,            // optional
  cost: true,             // done events carry a cost (like the dashboard preview)
});
document.querySelector('lambforge-agent-chat')!.client = client;
client.mock.sent;         // what was sent

// server code (Node): usage, CSV, budgets, webhooks, versions, sessions
const lf = createMockLambforge({ usage: { currency: 'EUR', days: [/* ... */] } });
lf.mock.calls;            // every operation received
createMockLambforge({
  answer: (field) => {
    if (field === 'setAgentBudget') throw mockRefusal('budget-reached: the school budget');
  },
});
```

`reply` may return a string, `{ text, data }`, a Promise or an Observable;
throwing `mockRefusal('code: message')` ends the run with that error
event. `answer` returning `undefined` keeps the mock's own answer.

## Errors

Failures are `LambforgeError` with a `code` and a `hint` - one sentence
saying what to do (`ERROR_HINTS`, `hintFor(code)`; a run's `error` event
carries the server's hint in `data.hint`):

```ts
lf.budgets.set({ scope: 'default', daily: 1 }).subscribe({
  error: (e: LambforgeError) => console.error(e.code, e.hint),
  // scope-missing  Add the scope to this key in the dashboard (Agents -> Keys) or with gcli agent:key:update <id> --add-scope <scope>.
});
```

| Code | |
|---|---|
| `limit-reached`, `cap-reached`, `budget-reached` | a conversation, the project's spend cap, a customer budget |
| `agent-unavailable`, `session-expired`, `credential-expired`, `unauthorized` | session and agent |
| `aborted`, `timeout`, `internal`, `network`, `bad-request` | the run / the call |
| `embeddings-off`, `embeddings-cap-reached` | the Embeddings API |
| `audio-off`, `audio-cap-reached` | audio agents: the plan, the month's minutes |
| `attachments-off`, `attachments-unsupported`, `attachment-invalid`, `attachment-too-large`, `attachment-limit`, `attachment-missing`, `attachment-not-uploaded` | files |
| `output-invalid`, `session-option-refused`, `webhook-invalid` | structured output, session options, webhooks |
| `scope-missing`, `wrong-key-kind`, `wrong-project`, `unknown-agent`, `origin-not-allowed`, `pass-agent-id` | the agent key refused the call |

A refused session is renewed once automatically; a message is never
resent.
