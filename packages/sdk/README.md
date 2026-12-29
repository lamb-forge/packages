# @lambforge/sdk

[Lambforge](https://lambforge.com) from your server with **one API key**:
what your project costs (plan, infrastructure, AI, invoices), AI usage and
customer budgets, project webhooks, and the server half of embedded agents
(visitor sessions, embeddings). Every method returns a cold RxJS
`Observable` - nothing is sent until you subscribe.

```sh
npm install @lambforge/sdk rxjs
```

Create the key in the dashboard under **Project -> API keys** and tick the
scopes you need. It is shown once (`lfk_...`) and never leaves your server.

| Module | Scope on the key |
|---|---|
| `lf.billing` | `billing:read` |
| `lf.ai` | `usage:read` (reads), `budgets:manage` (budget writes) |
| `lf.webhooks` | `webhooks:manage` |
| `lf.agents` | `agents:session` (sessions), `embeddings:create`, `agents:manage` (list) |
| `lf.storage` | `storage:read`, `storage:write`, `storage:delete` |

```ts
import { Lambforge } from '@lambforge/sdk';

const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_API_KEY! });
```

The key knows its project: the sdk asks once (`currentKey`) and every call
after that reuses the answer. `projectId` is optional - when you pass it, it
is checked against the key (another project fails with `wrong-project`).

```ts
lf.key().subscribe(({ projectId, role, scopes, agents }) => ...);
```

Options: `apiKey` (required), `projectId?`, `url?` (default
`https://api.lambforge.com`), `fetch?` (default the global fetch). The key is
sent as `Authorization: Bearer <key>` and is never printed (`console.log(lf)`
and `JSON.stringify(lf)` show only the url).

## Billing: what you owe

Every amount is what you pay, in the bill's `currency`, exact in cents
that add up the way the invoice does: a section's rows add up to the
section, the metered sections (all but `plan` and `platform`) to
`monthToDate`, every section to the charge before credits, a day's
sections to the day's `total`. Show the numbers as they come - never round
or re-sum them (`unitPrice` is a rate and keeps its precision).

Some fields are `null` by design - map them as nullable in your own schema
(GraphQL `Float`, not `Float!`): a row's `unitPrice` (rows without a single
rate: "Not itemised", "Adjustment", CPU + RAM sums, rows the plan covers),
its `quantity` ("Adjustment"), `plan.tierKey` / `plan.name` (no plan),
`spendLimit` / `usedPercent` (no limit) and an invoice's `periodStart` /
`periodEnd` / `status`. `amount` is never null.

```ts
lf.billing.current();                       // this month: monthToDate, forecast, plan, sections, included
lf.billing.current({ month: '2026-11' });   // a past month
lf.billing.daily({ from: '2026-12-01', to: '2026-12-31', fillDays: true }); // per day + section
lf.billing.monthly({ months: 12 });         // closed months (invoices) + the current one, max 24
lf.billing.invoices({ limit: 20 });         // { items[{ number, status, total, pdfUrl, ... }], nextCursor }
lf.billing.csv({ from: '2026-01-01', to: '2026-12-31', groupBy: 'service' }); // day | month | section | service
```

`from`, `to`, `month`, `limit` and `after` are optional (the server's
default: the current period); `groupBy` is required for `csv`.

The bill (`ProjectBill`): `currency`, `periodStart`, `periodEnd`,
`plan { tierKey, name, monthlyFee, addons[] }`,
`sections[] { kind, amount, rows[] { product, name, quantity, unit, unitPrice, amount } }`
(`kind`: plan, shared, cluster, ai, storage, domains, plugins, platform),
`included[] { resource, included, used, unit }`, `usageAmount`,
`markupAmount`, `discountAmount` and `discount { percent, scope, label,
fromMonth, toMonth }` (a price agreed with Lambforge: deducted before
credits and tax, `null` when none), `creditsAmount`, `taxAmount`,
`subtotal`, `total` (what the invoice charges), `estimate` (true while the month is open),
`monthToDate`, `forecast`, `spendLimit`, `usedPercent`, `paused`.

### Example: an admin "Platform costs" page (GraphQL server, RxJS)

```ts
import { forkJoin, map } from 'rxjs';
import { Lambforge } from '@lambforge/sdk';

const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_API_KEY! });

// one resolver, admin only: the month so far, the forecast, the last 12 months
export const platformCosts = () =>
  forkJoin({
    bill: lf.billing.current(),
    months: lf.billing.monthly({ months: 12 }),
    invoices: lf.billing.invoices({ limit: 12 }),
  }).pipe(
    map(({ bill, months, invoices }) => ({
      currency: bill.currency,
      period: { start: bill.periodStart, end: bill.periodEnd },
      plan: `${bill.plan.name} (${bill.plan.monthlyFee} ${bill.currency})`,
      monthToDate: bill.monthToDate,
      forecast: bill.forecast,
      included: bill.included,                       // included vs used per resource
      perService: bill.sections.flatMap((s) => s.rows.map((r) => ({ kind: s.kind, ...r }))),
      months,                                        // 12-month chart
      invoices: invoices.items,                      // number, status, pdfUrl
    })),
  );

// a CSV download (CRLF, formula-safe)
export const costsCsv = (from: string, to: string) =>
  lf.billing.csv({ from, to, groupBy: 'day' });
```

## AI: usage and budgets

The same operations and types as `lf.usage` / `lf.budgets` of
`@lambforge/agents`:

```ts
lf.ai.usage({ days: 30, fillDays: true });   // tokens, money, conversations per day / agent / model / visitor / tag
lf.ai.conversations({ limit: 25 });          // cost per conversation, newest first
lf.ai.csv({ groupBy: 'day' });
lf.ai.budgets.list();
lf.ai.budgets.set({ scope: 'subject', subject: 'user-1', monthly: 5 });
lf.ai.budgets.delete(id);
lf.ai.budgets.status({ subject: 'user-1' });
```

## Webhooks: only the events you pick

Lambforge POSTs signed events to your https endpoint - only the events the
webhook ticked, nothing else is built or sent.

```ts
lf.webhooks.events();   // the catalogue: [{ event, group, description }]
lf.webhooks.create({
  name: 'Platform notices',
  url: 'https://api.example.com/lambforge-webhook',
  events: ['billing.threshold', 'plan.limit.near', 'budget.warning', 'budget.reached'],
}).subscribe(({ secret }) => saveSecret(secret)); // whsec_..., shown only now
lf.webhooks.list(); lf.webhooks.update(id, { active: false }); lf.webhooks.delete(id);
lf.webhooks.rotateSecret(id); lf.webhooks.test(id);
lf.webhooks.deliveries({ webhookId: id }); lf.webhooks.redeliver(deliveryId);
```

Events: agents (`answer.finished`, `answer.failed`, `conversation.started`,
`budget.warning`, `budget.reached`, `spend.warning`) and billing
(`billing.threshold` at 50 / 80 / 100 % of the monthly spend limit, once per
month each; `plan.limit.near` when an included resource reaches 80 %;
`billing.invoice.issued`, `billing.invoice.paid`).

### Example: platform-admin notifications from webhooks (Node)

```ts
import express from 'express';
import { verifyWebhook } from '@lambforge/sdk/node';

const app = express();

// the RAW body - verifyWebhook signs over the exact bytes
app.post('/lambforge-webhook', express.raw({ type: 'application/json' }), (req, res) => {
  let event;
  try {
    event = verifyWebhook({ body: req.body, headers: req.headers, secret: process.env.LAMBFORGE_WEBHOOK_SECRET! });
  } catch (e) {
    return res.status(400).send((e as Error).message); // code webhook-invalid
  }
  if (alreadySeen(event.id)) return res.sendStatus(200); // retries carry the same id
  switch (event.type) {
    case 'billing.threshold':
      notifyPlatformAdmins(`Lambforge spend at ${event.data.percent} %: ${event.data.monthToDate} of ${event.data.spendLimit} ${event.data.currency}`);
      break;
    case 'plan.limit.near':
      notifyPlatformAdmins(`${event.data.resource}: ${event.data.used} of ${event.data.included} included`);
      break;
    case 'budget.warning':
    case 'budget.reached':
      notifyPlatformAdmins(`Budget ${event.data.scope} ${event.data.target}: ${event.data.percent} %`);
      break;
    case 'answer.finished':
      finishLongRun(event.data.conversationId); // instead of polling a long answer
      break;
  }
  res.sendStatus(200);
});
```

`verifyWebhook` is the one of `@lambforge/agents/node` (same signing),
typed here with the billing events too. `signWebhook` builds the headers for
your own tests.

## Agents: sessions and embeddings

Arguments, results and wire operations are those of `@lambforge/agents`:

```ts
// GET /agent-token for a signed-in user - hand `token` to the browser's AgentClient
lf.agents.sessions.create({ subject: user.id, agents: ['Legal'], ttlSeconds: 600 });
lf.agents.embeddings.create(['text one', 'text two'], { kind: 'document' });
lf.agents.list();
```

`lf.sessions` and `lf.embeddings` are the same objects as
`lf.agents.sessions` / `lf.agents.embeddings` - the spelling of
`@lambforge/agents`' `Lambforge`.

### Moving from `@lambforge/agents` on the server

```diff
- import { Lambforge } from '@lambforge/agents';
- const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_AGENT_KEY, projectId, url, fetch });
+ import { Lambforge } from '@lambforge/sdk';
+ const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_API_KEY, url, fetch });
```

`lf.sessions.create(...)` (e.g. as `AgentClient`'s `getToken`) and
`lf.embeddings.create(texts, options)` stay as they are. The browser side
(`AgentClient`, `@lambforge/agent-chat`) does not change. If your tests fake
the Lambforge API, also answer `currentKey` (`{ keyId, projectId, role,
scopes, agents, secret }`) - the sdk asks it once before the first call that
needs the project (`sessions.create` does not).

## Storage: the files of your app

A private place for the project's own files. Make a bucket on Project ->
Storage (or with `lf.storage.createBucket('files')`), and a key with the
`storage:` scopes; it may be limited to buckets or folders.

```ts
const files = lf.storage.bucket('files');

files.upload('reports/2026-12.pdf', bytes, { type: 'application/pdf' }); // -> { key, size, updatedAt }
files.list({ folder: 'reports/' });                  // -> { folders, files, next }
files.link('reports/2026-12.pdf', { seconds: 600 }); // -> { url, expiresAt }: opens without a key
files.links([{ key: 'a.png' }, { key: 'b.pdf', saveAs: 'Report.pdf' }]); // many with one request
files.read('reports/2026-12.pdf');                   // -> Uint8Array; { first: 16 } = its start
files.delete('reports/2026-12.pdf');                 // -> 1
lf.storage.status();                                 // -> { usedBytes, maxBytes, buckets, ... }
```

Nothing is ever public: a file is opened with a link that expires (an hour by
default, 7 days at most; `saveAs` makes the browser save it).

### Uploads from a browser

The key stays on your server; the bytes do not pass through it:

```ts
// server: check who asks, then allow exactly this file
files.startUpload({ key: `avatars/${user.id}`, size, type }); // -> upload, send it to the browser
files.finishUpload(upload.id, parts);                          // looks at what arrived

// browser
import { sendFile } from '@lambforge/sdk/storage';
sendFile(file, upload).subscribe(({ sent, size, parts }) => ...); // parts: only in the last value
```

An upload takes only the size and type it was asked with, for an hour. A big
file goes in parts (24 hours); `sendFile` cuts it and tries a part again.
`cancelUpload(id)` gives its place back.

A refusal has `error.problem` (`storageProblemOf(e)`): `full`, `not-in-plan`,
`paused`, `no-bucket`, `bucket-exists`, `buckets-full`, `other-folder`,
`invalid-input`.

## Sign people in

Your app sends people to your project's sign-in page on `auth.lambforge.com` and
gets them back signed in: Google, e-mail and password, passkeys, two steps. There
is no other package to install and no secret in the browser.

**1. Turn it on.** Project -> Auth -> turn on, then Settings -> Sign-in page. Add
your return address, for example `https://app.example.com/callback`. The page shows
your `issuer` and `clientId`. Neither is a secret.

**2. The browser.**

```ts
import { lambforgeSignIn } from '@lambforge/sdk/sign-in';

const auth = lambforgeSignIn({
  issuer: 'https://auth.lambforge.com/p/<project id>',
  clientId: '<client id>',
});

auth.person().subscribe((person) => person?.email); // who is signed in, live
auth.signIn().subscribe();                          // the "Sign in" button
auth.signOut().subscribe();                         // the "Sign out" button
auth.token().subscribe((token) =>                   // call your API as the person
  fetch('/api/me', { headers: { authorization: `Bearer ${token}` } }),
);
```

Your site must load your app at the return address: `person()` finishes the sign-in
there and takes the person back to the page they came from.

A site installed on a phone works the same: the phone may open the return address in the
installed app although the sign-in began in a browser tab, and it finishes there.

**3. The server.** Set `LAMBFORGE_AUTH` to
`{"issuer":"https://auth.lambforge.com/p/<project id>"}`.

```ts
import { authConfigFromEnv, createTokenVerifier } from '@lambforge/sdk/auth';

const verify = createTokenVerifier(authConfigFromEnv()); // once, not per request

verify(token).subscribe({
  next: (person) => person.uid, // email, emailVerified, name, picture, secondFactor
  error: (e) => e.code,         // 'invalid-token' | 'no-subject' -> answer 401, 'keys-unavailable' -> 503
});
```

**People who administer your app.** Give them their rights only while
`person.confirmedUntil` (seconds since epoch) is ahead: two steps, not older than your app
asks for (Project -> Auth -> Security, 12 hours at first). When it has passed, show a button that
calls `signIn({ confirm: true })`. Check it on the server, at every request.

```ts
const mayAdminister = (person: LambforgeIdentity) =>
  isAdmin(person.uid) && (person.confirmedUntil ?? 0) * 1000 > Date.now();
```

**More than one app in the project.** Each app has its own `clientId`, return addresses and
rules; the people are the same. From the second app on, the settings also hold an
`audience`: copy the whole JSON of that app, so its server takes only its own sign-ins.

That is all of it. The rest is for when you need it.

### Browser: options and methods

| | |
|---|---|
| `redirectUri` | Another return address than `<your site>/callback`; it must be in Settings too |
| `remember: 'tab'` | Forget the person when the tab closes (default: until they sign out) |
| `slot: 'second'` | Several people in one browser: one `lambforgeSignIn` for each |
| `signIn({ returnTo })` | The page of your site to show afterwards |
| `signIn({ twoSteps: true })` | With a second step; who has none adds it on the page. `person.secondFactor` says so |
| `signIn({ again: true })` | Asks for the password again |
| `signIn({ confirm: true })` | "Confirm it is you", before something sensitive. In Lambforge's own apps who is signed in in this browser types only the code; else the whole sign-in with two steps |
| `signIn({ choose: true })` | Asks which account |
| `signInWithToken(token)` | One sign-in your server made, without the page (below) |
| `refresh()` | Reads the person again: a confirmed e-mail, a new name |
| `start()` | Says why a sign-in failed, as a `SignInError`: `error.problem` is `not-this-sign-in`, `expired`, `refused` or `unavailable`. `person()` never errors |

### Your people, from your server

With an API key that holds the scope `auth:users`:

```ts
import { Lambforge } from '@lambforge/sdk';

const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_API_KEY! });

lf.auth.createUser({ email, password, displayName }); // -> the person; the password is optional
lf.auth.getUserByEmail(email);                        // null = nobody
lf.auth.list();                                       // 100 per page
lf.auth.updateUser(uid, { displayName });
lf.auth.setPassword(uid, password);                   // ends their other sessions
lf.auth.setDisabled(uid, true);
lf.auth.delete(uid);
lf.auth.signInToken(uid);                             // -> one sign-in, see below
lf.auth.status();                                     // { allowed, enabled }
```

A refusal has `error.problem`: `user-exists`, `user-not-found`, `invalid-input`,
`auth-off` or `not-in-plan`.

`signInToken` signs somebody in without the page, for example with a code from a
teacher: your server checks the code and sends the token to the browser, which calls
`auth.signInWithToken(token)`. It works once, for 5 minutes, and never counts as two
steps.

### AI connections

The signed-in person's connections to your MCP server: an "AI connections" page and
the `/connect` approval page.

```ts
import { McpConnectionsApi } from '@lambforge/sdk/mcp-connections';

const connections = new McpConnectionsApi({ projectId, lambda: 'mcp', token: () => auth.token() });
connections.list().subscribe(console.log);
connections.approve(requestId, 'READ').subscribe((url) => location.assign(url));
```

Approving needs a fresh sign-in with two steps. On `error.problem` `fresh-sign-in` or
`two-step`: `auth.signIn({ twoSteps: true, returnTo: location.href }).subscribe()`.
Your MCP server gets the person's token, checked as in step 3.

### Lambforge's own apps

Lambforge, Accountant and Legends share one account: `issuer` is
`https://auth.lambforge.com` and `clientId` the app's name, in the browser and on the
server. A token of one app opens no other. `signInWithDevice({ requestId, secret })`
finishes a QR sign-in, and `person.sessionId` tells the sessions of two apps apart.

### Who is behind the request

`person.connection` is set when an AI (Claude, ChatGPT...) calls for the person: `id`,
`projectId`, `lambda` and `scope`. Refuse every change when `scope` is `READ`.
`person.actor` is set when one of your staff signed in as the person: the uid of who
really acts, for your activity log.

### From 0.1 to 0.2

Firebase is gone from the package.

| 0.1 | 0.2 |
|---|---|
| `/auth-firebase`, `/auth-web`, `/auth-helpers`, `lambforge-auth-helpers` | `/sign-in` |
| `createIdTokenVerifier`, `verifyIdToken` | `createTokenVerifier` |
| `LAMBFORGE_AUTH` with `tenantId`, `FIREBASE_*` | `LAMBFORGE_AUTH` with `issuer` |
| `lf.auth.customToken(uid)` -> `{ token, tenantId }` | `lf.auth.signInToken(uid)` -> the token |
| `new McpConnectionsApi({ idToken })` | `new McpConnectionsApi({ token })` |

### Bundlers

The package is CommonJS. Bundlers that ignore `exports` (Parcel without
`packageExports`) find the root files `auth.js`, `sign-in.js` and
`mcp-connections.js`.

## Just one module

Each module is its own subpath; it loads only what it needs:

```ts
import { BillingApi, LambforgeClient } from '@lambforge/sdk/billing';

const billing = new BillingApi(new LambforgeClient({ apiKey: process.env.LAMBFORGE_API_KEY! }));
billing.current().subscribe(...);
```

Subpaths: `@lambforge/sdk/billing`, `/ai`, `/webhooks`, `/agents`, `/node`,
`/testing` - each exports its API class, `LambforgeClient` and its types.

## Testing your code (`@lambforge/sdk/testing`)

A real `Lambforge` (key `lfk_mock`) wired to an in-memory fetch:

```ts
import { createMockLambforge } from '@lambforge/sdk/testing';

const lf = createMockLambforge({
  bill: { currency: 'EUR', monthToDate: 42, forecast: 90 },
  daily: [{ date: '2026-12-01', total: 3, sections: [{ kind: 'shared', amount: 3 }] }],
  invoices: [/* ... */],
});
lf.billing.current().subscribe((bill) => ...);
lf.mock.calls;     // every operation it received
lf.mock.webhooks;  // live state (budgets, deliveries, sessions, embeddings too)
```

Options: `projectId`, `key`, `projectIdOption`, `bill`, `daily`, `monthly`,
`invoices`, `events`, `agents`, `usage`, `conversations`, `budgets`,
`webhooks`, `deliveries`, `answer(field, variables)` (answer anything
yourself; throw `mockRefusal('key: this key lacks the scope billing:read')`
for an error). AI, webhooks, agents and sessions are answered by
`@lambforge/agents/testing`'s mock - the same behaviour in both packages.

## Errors

Every failure is a `LambforgeError` (the same class as `@lambforge/agents`)
with a stable `code` and a `hint` - one sentence what to do:

```ts
lf.billing.current().subscribe({
  error: (e: LambforgeError) => console.error(e.code, e.message, e.hint),
});
```

| Code | When |
|---|---|
| `scope-missing` | the key lacks the scope (hint: Project -> API keys, `gcli token:create --scope`) |
| `wrong-project` | the `projectId` option or argument is not the key's project |
| `wrong-key-kind` | a publishable `lfp_` key, or a secret key in a browser |
| `unauthorized` | the key was refused (revoked, expired, mistyped) |
| `unknown-agent`, `pass-agent-id` | the key's agents limit |
| `budget-reached`, `embeddings-off`, `embeddings-cap-reached`, ... | as in `@lambforge/agents` |
| `webhook-invalid` | `verifyWebhook` refused the request |
| `bad-request` | arguments refused (also checked before sending: dates `YYYY-MM-DD`, month `YYYY-MM`, months 1-24, groupBy) |
| `network` | Lambforge could not be reached |

`SDK_ERROR_HINTS` and `hintFor(code)` give the hints; a hint sent by the
server wins.
