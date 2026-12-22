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

## Sign people in: the ready page (0.1.12)

Your project has a sign-in page on `auth.lambforge.com` (Project -> Auth ->
Settings -> Sign-in page). No Firebase package, no sign-in domain.

```ts
// browser
import { lambforgeSignIn } from '@lambforge/sdk/sign-in';

const auth = lambforgeSignIn({ issuer, clientId }); // both shown in Settings; not secrets
auth.person().subscribe((person) => person?.email);  // live; also finishes a sign-in
auth.signIn().subscribe();                           // the button
auth.token().subscribe((token) => fetch('/api/me', { headers: { authorization: `Bearer ${token}` } }));
auth.signOut().subscribe();
```

```ts
// server: LAMBFORGE_AUTH='{"issuer":"https://auth.lambforge.com/p/<project id>"}'
import { authConfigFromEnv, createIdTokenVerifier } from '@lambforge/sdk/auth';

const verify = createIdTokenVerifier(authConfigFromEnv());
verify(token).subscribe((person) => person.uid); // email, emailVerified, name, secondFactor
```

- The page returns to `<your site>/callback`; another address: `redirectUri`. It
  must be registered in Settings and your site must load your app there.
- `auth.start()` errors with a `SignInError` (`error.problem`:
  `not-this-sign-in`, `expired`, `refused`, `unavailable`); `person()` never errors.
- Your server can sign somebody in without the page (a one-time code of a
  teacher, an account it has just made): `lf.auth.customToken(uid)` there,
  `auth.signInWithToken(token)` here. It works once, for 5 minutes, and never
  counts as two steps. Needs your people kept at Lambforge.
- Several people in one browser: one `lambforgeSignIn({ ..., slot: 'second' })`
  for each. Open the return address with the slot the sign-in was started in.
- `auth.refresh()` after a change (a confirmed e-mail, a new name).
- `signIn({ returnTo })` = where on your site to land afterwards.
- `signIn({ twoSteps: true })` (0.1.13) = with a code from an authenticator app;
  the page helps a person who has none to add it. `person.secondFactor` says so.
- `remember: 'tab'` forgets the person when the tab closes.
- Lambforge's own apps (one account for all of them): `issuer` is
  `https://auth.lambforge.com` and `clientId` the app's name, on the server too
  (`{ issuer, clientId }`: a token of one app opens no other). `signIn({ choose })` asks which
  account, `signIn({ again })` asks for the password, `signInWithDevice({ requestId, secret })`
  finishes a QR sign-in, `person.sessionId` tells the sessions of two apps apart.
- `{ issuer, tenantId }` on the server accepts both this page's tokens and the
  Firebase ones below, while an app moves.

## Lambforge Auth: your project's own users

With Lambforge Auth (Project -> Auth, every plan after Free) your app's people
live in a **tenant** of the Lambforge accounts project: Google, e-mail and
two-step sign-in, kept by Lambforge. The token checks always look at the
tenant: a token of another app's tenant is refused.

Server - check a person's ID token (no service account needed):

```ts
import { authConfigFromEnv, createIdTokenVerifier } from '@lambforge/sdk/auth';

// FIREBASE_TENANT_ID = your tenant (Project -> Auth); FIREBASE_PROJECT_ID defaults to the Lambforge accounts project
const verify = createIdTokenVerifier(authConfigFromEnv());
verify(idToken).subscribe({
  next: (person) => console.log(person.uid, person.email, person.secondFactor),
  error: (e) => console.log(e.code), // 'invalid-token' | 'no-subject' | 'other-tenant'
});
```

Browser - point Firebase at your tenant:

```ts
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { applyTenant, webAuthConfig } from '@lambforge/sdk/auth-web';

const config = webAuthConfig({
  FIREBASE_API_KEY: process.env.FIREBASE_API_KEY,
  FIREBASE_AUTH_DOMAIN: process.env.FIREBASE_AUTH_DOMAIN, // your own host, with the helpers below
  FIREBASE_TENANT_ID: process.env.FIREBASE_TENANT_ID,
});
const auth = applyTenant(getAuth(initializeApp(config.firebase)), config);
```

Build - serve Firebase's sign-in helper pages from your own site, so Google
says "continue to <your host>" and sign-in stays same-site:

```bash
lambforge-auth-helpers dist   # after your build; writes dist/__/auth/* and dist/__/firebase/init.json
```

AI connections - the signed-in person's connections to your MCP server
(an "AI connections" page and the `/connect` consent page):

```ts
import { McpConnectionsApi } from '@lambforge/sdk/mcp-connections';

// auth = lambforgeSignIn(...); with Firebase: idToken: () => auth.currentUser!.getIdToken()
const connections = new McpConnectionsApi({ projectId, lambda: 'mcp', idToken: () => auth.token() });
connections.list().subscribe(console.log);
connections.approve(requestId, 'READ').subscribe((url) => location.assign(url));
```

Approving needs a fresh sign-in with a second factor. On `error.problem`
`fresh-sign-in` or `two-step` send the person to the page and back:
`auth.signIn({ twoSteps: true, returnTo: location.href }).subscribe()`.

Your MCP server gets the person's tenant token from Lambforge, so its check
needs the tenant too: `LAMBFORGE_AUTH='{"issuer":"...","tenantId":"..."}'`.

### Quick start (0.1.9): one JSON

Project -> Auth shows your settings as one JSON, for example
`{ "tenantId": "myapp-x7k2q" }`. That is all you set.

```ts
// browser (npm install @lambforge/sdk firebase)
import { lambforgeAuth, signInWithGoogle, idToken } from '@lambforge/sdk/auth-firebase';
const auth = lambforgeAuth({ tenantId: 'myapp-x7k2q' });
signInWithGoogle(auth).subscribe();
idToken(auth).subscribe((token) => fetch('/api/me', { headers: { authorization: `Bearer ${token}` } }));

// server: env LAMBFORGE_AUTH='{"tenantId":"myapp-x7k2q"}'
// people from your server (0.1.10): lf.auth.createUser / updateUser / setPassword /
// getUserByEmail / customToken; a refusal has error.problem (user-exists, user-not-found, ...)
import { authConfigFromEnv, createIdTokenVerifier } from '@lambforge/sdk/auth';
const verify = createIdTokenVerifier(authConfigFromEnv());
verify(token).subscribe((person) => person.uid);
```

### Your people from your server (0.1.8)

With an API key that holds the scope `auth:users`:

```ts
const lf = new Lambforge({ apiKey: process.env.LAMBFORGE_API_KEY! });
lf.auth.createUser({ email, password, displayName });   // e-mail + password person
lf.auth.customToken(uid, { role: 'student' });           // -> { token, tenantId }
lf.auth.list(); lf.auth.setDisabled(uid, true); lf.auth.delete(uid); lf.auth.status();
```

No Google or Firebase credentials go in your app. Lambforge knows the project's tenant.

### Notes

- **Which verifier to use:** `createIdTokenVerifier(config)` is what servers use. It verifies the token and returns the identity.
  - `identityOf`, `tenantOf` and `tenantAllowed` are the pieces it is made of, for a gateway that already has a decoded token.
  - An unset `tenantId` accepts ONLY people without a tenant.
- **`lambforge-auth-helpers`** is opt-in: it does nothing unless `FIREBASE_AUTH_HELPER_PROJECT` is set or `--default-project` is passed.
- **Bundlers:**
  - `auth-web` and `mcp-connections` load neither jose nor `@lambforge/agents`.
  - The package is CommonJS.
  - Bundlers that ignore `exports` (Parcel without `packageExports`) find the root files `auth.js`, `auth-web.js`, `auth-helpers.js` and `mcp-connections.js`.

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
