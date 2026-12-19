import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inspect } from 'node:util';
import { firstValueFrom, forkJoin, lastValueFrom } from 'rxjs';

import { Lambforge as AgentsLambforge, LambforgeError as AgentsLambforgeError } from '@lambforge/agents';

import {
  BillingApi,
  errorFromGraphQL,
  Lambforge,
  LambforgeClient,
  LambforgeError,
  SDK_ERROR_HINTS,
} from '../src';
import { fakeFetch, op, work } from './helpers';

const KEY = 'lfk_secret_never_printed';

const lfWith = (
  answer: Parameters<typeof fakeFetch>[0] = () => undefined,
  options: { projectId?: string; key?: Record<string, unknown> } = {},
) => {
  const { fetch, calls } = fakeFetch(answer, options.key);
  return { lf: new Lambforge({ apiKey: KEY, fetch, projectId: options.projectId }), calls };
};

const data = (field: string, value: unknown) => ({ data: { [field]: value } });

describe('construction and the key', () => {
  it('refuses missing, publishable and non-lfk keys; refuses a browser', () => {
    assert.throws(() => new Lambforge({ apiKey: '' }), (e: LambforgeError) => e.code === 'bad-request');
    assert.throws(() => new Lambforge({ apiKey: 'lfp_x' }), (e: LambforgeError) => e.code === 'wrong-key-kind' && !!e.hint);
    assert.throws(() => new Lambforge({ apiKey: 'eyJ.jwt.token' }), (e: LambforgeError) => e.code === 'bad-request');
    const g = globalThis as { document?: unknown };
    g.document = {};
    try {
      assert.throws(() => new Lambforge({ apiKey: KEY }), (e: LambforgeError) => e.code === 'wrong-key-kind');
    } finally {
      delete g.document;
    }
  });

  it('never prints the key: JSON, util.inspect, own keys', () => {
    const { lf } = lfWith();
    assert.ok(!JSON.stringify(lf).includes(KEY));
    assert.ok(!inspect(lf, { depth: 5, showHidden: true }).includes(KEY));
    assert.ok(!inspect(new LambforgeClient({ apiKey: KEY }), { depth: 5, showHidden: true }).includes(KEY));
    assert.ok(!Object.values(lf).some((v) => JSON.stringify(v ?? null)?.includes(KEY)));
  });

  it('sends Authorization: Bearer <key> to <url>/graphql', async () => {
    const { fetch, calls } = fakeFetch(() => undefined);
    const lf = new Lambforge({ apiKey: KEY, fetch, url: 'http://localhost:9004/' });
    await lastValueFrom(lf.key());
    assert.equal(calls[0].authorization, `Bearer ${KEY}`);
    assert.equal(calls[0].url, 'http://localhost:9004/graphql');
  });

  it('currentKey is asked ONCE and shared by every module, in parallel too', async () => {
    const { lf, calls } = lfWith((c) => {
      switch (op(c.query)) {
        case 'projectBill': return data('projectBill', { currency: 'EUR' });
        case 'agentWebhooks': return data('agentWebhooks', []);
        case 'projectAgentUsage': return data('projectAgentUsage', { currency: 'EUR' });
        default: return undefined;
      }
    });
    await lastValueFrom(forkJoin([lf.billing.current(), lf.webhooks.list(), lf.ai.usage()]));
    await lastValueFrom(lf.billing.current());
    assert.equal(calls.filter((c) => op(c.query) === 'currentKey').length, 1);
    assert.match(calls[0].query, /currentKey \{ keyId projectId role scopes agents secret \}/);
    for (const c of work(calls)) assert.equal(c.variables.projectId, 'p1');
    assert.deepEqual(await lastValueFrom(lf.key()), {
      keyId: 'k1', projectId: 'p1', role: 'INTEGRATION', scopes: ['billing:read'], agents: [], secret: true,
    });
    assert.equal(await lastValueFrom(lf.projectId()), 'p1');
  });

  it('nothing is sent before subscribe (cold)', () => {
    const { lf, calls } = lfWith();
    lf.billing.current();
    lf.key();
    assert.equal(calls.length, 0);
  });

  it('projectId option: the same as the key passes; another fails wrong-project before any call', async () => {
    const ok = lfWith(() => data('projectBill', {}), { projectId: 'p1' });
    await lastValueFrom(ok.lf.billing.current());
    assert.equal(work(ok.calls)[0].variables.projectId, 'p1');

    const bad = lfWith(() => data('projectBill', {}), { projectId: 'p2' });
    await assert.rejects(lastValueFrom(bad.lf.billing.current()), (e: LambforgeError) => {
      assert.equal(e.code, 'wrong-project');
      assert.match(e.hint!, /leave out the projectId option/);
      return true;
    });
    assert.equal(work(bad.calls).length, 0);
    // key() itself still answers
    assert.equal((await lastValueFrom(bad.lf.key())).projectId, 'p1');
  });

  it('a failed key lookup is not cached: the next call asks again', async () => {
    let fail = true;
    const { lf, calls } = lfWith((c) => {
      if (op(c.query) === 'currentKey' && fail) {
        fail = false;
        return { errors: [{ message: 'You are not authorized', extensions: { code: 'UNAUTHENTICATED' } }] };
      }
      return op(c.query) === 'projectBill' ? data('projectBill', {}) : undefined;
    });
    await assert.rejects(lastValueFrom(lf.billing.current()), (e: LambforgeError) => e.code === 'unauthorized');
    await lastValueFrom(lf.billing.current());
    assert.equal(calls.filter((c) => op(c.query) === 'currentKey').length, 2);
  });

  it('unsubscribing aborts the request', async () => {
    let signal: AbortSignal | undefined;
    const { fetch } = fakeFetch((c) => {
      signal = c.signal;
      return new Promise(() => undefined);
    });
    const lf = new Lambforge({ apiKey: KEY, fetch });
    // (the shared key lookup is not aborted by one subscriber - it is shared)
    const sub = lf.webhooks.events().subscribe();
    await new Promise((r) => setTimeout(r, 0));
    sub.unsubscribe();
    assert.equal(signal?.aborted, true);
  });

  it('modules work on their own with a LambforgeClient (subpath use)', async () => {
    const { fetch, calls } = fakeFetch(() => undefined);
    const billing = new BillingApi(new LambforgeClient({ apiKey: KEY, fetch }));
    await assert.rejects(lastValueFrom(billing.current()), (e: LambforgeError) => e.code === 'network');
    assert.deepEqual(calls.map((c) => op(c.query)), ['currentKey', 'projectBill']);
  });
});

describe('billing (V4, billing:read)', () => {
  it('current: projectBill with month, every contract field asked for', async () => {
    const { lf, calls } = lfWith(() => data('projectBill', { currency: 'EUR', monthToDate: 12.5 }), { projectId: 'p1' });
    const bill = await lastValueFrom(lf.billing.current({ month: '2026-11' }));
    assert.equal(bill.monthToDate, 12.5);
    const c = work(calls)[0];
    assert.deepEqual(c.variables, { projectId: 'p1', month: '2026-11' });
    assert.match(c.query, /^query \(\$projectId: String!, \$month: String\) \{ projectBill\(projectId: \$projectId, month: \$month\)/);
    for (const f of [
      'currency', 'periodStart', 'periodEnd', 'plan { tierKey name monthlyFee addons { key name amount } }',
      'sections { kind amount rows { product name quantity unit unitPrice amount } }',
      'included { resource included used unit }', 'markupAmount', 'creditsAmount', 'taxAmount',
      'monthToDate', 'forecast', 'spendLimit', 'usedPercent', 'paused',
    ]) {
      assert.ok(c.query.includes(f), f);
    }
    await lastValueFrom(lf.billing.current());
    assert.deepEqual(work(calls)[1].variables, { projectId: 'p1' });
    await assert.rejects(lastValueFrom(lf.billing.current({ month: '2026-1' })), (e: LambforgeError) => e.code === 'bad-request');
  });

  it('daily: projectCostDaily(from, to, fillDays)', async () => {
    const rows = [{ date: '2026-12-01', total: 1, sections: [{ kind: 'shared', amount: 1 }] }];
    const { lf, calls } = lfWith(() => data('projectCostDaily', rows));
    assert.deepEqual(await lastValueFrom(lf.billing.daily({ from: '2026-12-01', to: '2026-12-15', fillDays: true })), rows);
    const c = work(calls)[0];
    assert.deepEqual(c.variables, { projectId: 'p1', from: '2026-12-01', to: '2026-12-15', fillDays: true });
    assert.match(c.query, /projectCostDaily\(projectId: \$projectId, from: \$from, to: \$to, fillDays: \$fillDays\) \{ date total sections \{ kind amount \} \}/);
    await assert.rejects(lastValueFrom(lf.billing.daily({ from: '12/01', to: '2026-12-15' })), (e: LambforgeError) => e.code === 'bad-request');
    assert.equal(work(calls).length, 1);
    // from / to are optional (nullable on the server): not sent when not given
    await lastValueFrom(lf.billing.daily());
    assert.deepEqual(work(calls)[1].variables, { projectId: 'p1' });
    assert.match(work(calls)[1].query, /\$from: String, \$to: String, \$fillDays: Boolean\)/);
  });

  it('monthly: projectCostMonthly(months) default 12, 1-24', async () => {
    const { lf, calls } = lfWith(() => data('projectCostMonthly', []));
    await lastValueFrom(lf.billing.monthly());
    await lastValueFrom(lf.billing.monthly({ months: 24 }));
    assert.deepEqual(work(calls).map((c) => c.variables.months), [12, 24]);
    assert.match(work(calls)[0].query, /projectCostMonthly\(projectId: \$projectId, months: \$months\) \{ month total sections \{ kind amount \} invoiceStatus \}/);
    await assert.rejects(lastValueFrom(lf.billing.monthly({ months: 25 })), (e: LambforgeError) => e.code === 'bad-request');
  });

  it('invoices: projectInvoices(limit, after) -> items + nextCursor', async () => {
    const page = { items: [{ id: 'i1', number: 'LF-1', status: 'paid', total: 9, currency: 'EUR', pdfUrl: 'https://x/pdf' }], nextCursor: null };
    const { lf, calls } = lfWith(() => data('projectInvoices', page));
    assert.deepEqual(await lastValueFrom(lf.billing.invoices()), page);
    await lastValueFrom(lf.billing.invoices({ limit: 5, after: 'c1' }));
    assert.deepEqual(work(calls).map((c) => c.variables), [
      { projectId: 'p1' },
      { projectId: 'p1', limit: 5, after: 'c1' },
    ]);
    assert.match(work(calls)[0].query, /\$limit: Int, \$after: String\)/);
    assert.match(work(calls)[0].query, /items \{ id number periodStart periodEnd status total currency pdfUrl issuedAt paidAt \} nextCursor/);
  });

  it('csv: projectBillCsv(from, to, groupBy) as a String', async () => {
    const { lf, calls } = lfWith(() => data('projectBillCsv', 'group,amount\r\n'));
    assert.equal(await lastValueFrom(lf.billing.csv({ from: '2026-12-01', to: '2026-12-31', groupBy: 'service' })), 'group,amount\r\n');
    assert.deepEqual(work(calls)[0].variables, { projectId: 'p1', from: '2026-12-01', to: '2026-12-31', groupBy: 'service' });
    assert.match(work(calls)[0].query, /\$from: String, \$to: String, \$groupBy: String!\) \{ projectBillCsv\(projectId: \$projectId, from: \$from, to: \$to, groupBy: \$groupBy\) \}/);
    await assert.rejects(
      lastValueFrom(lf.billing.csv({ from: '2026-12-01', to: '2026-12-31', groupBy: 'week' as never })),
      (e: LambforgeError) => e.code === 'bad-request' && /day, month, section, service/.test(e.message),
    );
    await lastValueFrom(lf.billing.csv({ groupBy: 'month' }));
    assert.deepEqual(work(calls)[1].variables, { projectId: 'p1', groupBy: 'month' });
  });
});

describe('ai (= agents lf.usage / lf.budgets)', () => {
  it('usage, conversations, csv, budgets.* send the agents operations with the key project', async () => {
    const answers: Record<string, unknown> = {
      projectAgentUsage: { currency: 'EUR' },
      projectAgentConversationUsage: { items: [], nextCursor: null },
      projectAgentUsageCsv: 'group\n',
      agentBudgets: [],
      setAgentBudget: { id: 'b1' },
      deleteAgentBudget: true,
      agentBudgetStatus: { currency: 'EUR', windows: [] },
    };
    const { lf, calls } = lfWith((c) => (op(c.query) in answers ? data(op(c.query), answers[op(c.query)]) : undefined));
    await lastValueFrom(lf.ai.usage({ days: 7, tag: 'school=s1', agentId: undefined }));
    await lastValueFrom(lf.ai.conversations({ limit: 10 }));
    await lastValueFrom(lf.ai.csv({ groupBy: 'day' }));
    await lastValueFrom(lf.ai.budgets.list());
    await lastValueFrom(lf.ai.budgets.set({ scope: 'subject', subject: 'u1', monthly: 5 }));
    await lastValueFrom(lf.ai.budgets.delete('b1'));
    await lastValueFrom(lf.ai.budgets.status({ subject: 'u1' }));
    assert.deepEqual(
      work(calls).map((c) => [op(c.query), c.variables]),
      [
        ['projectAgentUsage', { projectId: 'p1', days: 7, tag: 'school=s1' }],
        ['projectAgentConversationUsage', { projectId: 'p1', limit: 10 }],
        ['projectAgentUsageCsv', { projectId: 'p1', groupBy: 'day' }],
        ['agentBudgets', { projectId: 'p1' }],
        ['setAgentBudget', { projectId: 'p1', budget: { scope: 'subject', subject: 'u1', monthly: 5 } }],
        ['deleteAgentBudget', { projectId: 'p1', id: 'b1' }],
        ['agentBudgetStatus', { projectId: 'p1', subject: 'u1' }],
      ],
    );
  });
});

describe('webhooks (project webhooks, webhooks:manage)', () => {
  it('list, create (billing events), update, delete, rotateSecret, test, deliveries, redeliver, events', async () => {
    const answers: Record<string, unknown> = {
      agentWebhooks: [],
      createAgentWebhook: { secret: 'whsec_1', webhook: { id: 'w1', url: 'https://x' } },
      updateAgentWebhook: { id: 'w1' },
      deleteAgentWebhook: true,
      rotateAgentWebhookSecret: { secret: 'whsec_2', webhook: { id: 'w1' } },
      testAgentWebhook: { id: 'd1' },
      agentWebhookDeliveries: { items: [], nextCursor: null },
      redeliverAgentWebhook: { id: 'd2' },
      webhookEventCatalogue: [{ event: 'billing.threshold', group: 'Billing', description: 'x' }],
    };
    const { lf, calls } = lfWith((c) => (op(c.query) in answers ? data(op(c.query), answers[op(c.query)]) : undefined));
    const input = { name: 'platform', url: 'https://x', events: ['billing.threshold', 'plan.limit.near', 'budget.reached'] as const };
    assert.equal((await lastValueFrom(lf.webhooks.create({ ...input, events: [...input.events] }))).secret, 'whsec_1');
    await lastValueFrom(lf.webhooks.list());
    await lastValueFrom(lf.webhooks.update('w1', { active: false }));
    await lastValueFrom(lf.webhooks.delete('w1'));
    await lastValueFrom(lf.webhooks.rotateSecret('w1'));
    await lastValueFrom(lf.webhooks.test('w1'));
    await lastValueFrom(lf.webhooks.deliveries({ webhookId: 'w1', limit: 5 }));
    await lastValueFrom(lf.webhooks.redeliver('d1'));
    const events = await lastValueFrom(lf.webhooks.events());
    assert.equal(events[0].group, 'Billing');
    assert.deepEqual(
      work(calls).map((c) => [op(c.query), c.variables]),
      [
        ['createAgentWebhook', { projectId: 'p1', webhook: { name: 'platform', url: 'https://x', events: ['billing.threshold', 'plan.limit.near', 'budget.reached'] } }],
        ['agentWebhooks', { projectId: 'p1' }],
        ['updateAgentWebhook', { projectId: 'p1', id: 'w1', webhook: { active: false } }],
        ['deleteAgentWebhook', { projectId: 'p1', id: 'w1' }],
        ['rotateAgentWebhookSecret', { projectId: 'p1', id: 'w1' }],
        ['testAgentWebhook', { projectId: 'p1', id: 'w1' }],
        ['agentWebhookDeliveries', { projectId: 'p1', webhookId: 'w1', limit: 5 }],
        ['redeliverAgentWebhook', { projectId: 'p1', deliveryId: 'd1' }],
        ['webhookEventCatalogue', {}],
      ],
    );
    assert.match(work(calls)[8].query, /webhookEventCatalogue \{ event group groupId description \}/);
  });

  it('events() does not need the project lookup', async () => {
    const { lf, calls } = lfWith(() => data('webhookEventCatalogue', []));
    await lastValueFrom(lf.webhooks.events());
    assert.deepEqual(calls.map((c) => op(c.query)), ['webhookEventCatalogue']);
  });
});

describe('agents (same shapes as @lambforge/agents)', () => {
  it('sessions.create = createAgentSession without a project lookup; lf.sessions is the same', async () => {
    const session = { token: 't', expiresAt: '2026-12-15T10:00:00Z', agents: [] };
    const { lf, calls } = lfWith(() => data('createAgentSession', session));
    const input = { subject: 'user-1', agents: ['Legal'], ttlSeconds: 600 };
    assert.deepEqual(await lastValueFrom(lf.agents.sessions.create(input)), session);
    await lastValueFrom(lf.sessions.create(input));
    assert.equal(lf.sessions, lf.agents.sessions);
    assert.deepEqual(calls.map((c) => [op(c.query), c.variables]), [
      ['createAgentSession', input],
      ['createAgentSession', input],
    ]);
  });

  it('the same wire request as @lambforge/agents for sessions and embeddings (Accountant switches by the import)', async () => {
    const answer = (c: { query: string }) =>
      op(c.query) === 'createEmbeddings'
        ? data('createEmbeddings', { model: 'm', dimensions: 2, vectors: [[0, 1]], tokens: 1 })
        : op(c.query) === 'createAgentSession'
          ? data('createAgentSession', { token: 't', expiresAt: 'x', agents: [] })
          : undefined;
    const sdk = fakeFetch(answer);
    const old = fakeFetch(answer);
    const next = new Lambforge({ apiKey: KEY, projectId: 'p1', url: 'https://api', fetch: sdk.fetch });
    const prev = new AgentsLambforge({ apiKey: KEY, projectId: 'p1', url: 'https://api', fetch: old.fetch });
    const opts = { kind: 'query' as const, model: 'm', dimensions: 2, instruction: 'find' };
    const a = await lastValueFrom(next.embeddings.create(['hello'], opts));
    const b = await lastValueFrom(prev.embeddings.create(['hello'], opts));
    assert.deepEqual(a, b);
    await lastValueFrom(next.sessions.create({ subject: 's', agents: ['A'], ttlSeconds: 60 }));
    await lastValueFrom(prev.sessions.create({ subject: 's', agents: ['A'], ttlSeconds: 60 }));
    const strip = (calls: typeof sdk.calls) => work(calls).map((c) => ({ query: c.query, variables: c.variables, url: c.url }));
    assert.deepEqual(strip(sdk.calls), strip(old.calls));
    // only the header differs: Bearer (plan 68 A) vs raw
    assert.equal(work(sdk.calls)[0].authorization, `Bearer ${KEY}`);
    assert.equal(old.calls[0].authorization, KEY);
  });

  it('list = listProjectAgents of the key project', async () => {
    const { lf, calls } = lfWith(() => data('listProjectAgents', [{ id: 'a1', name: 'Legal' }]));
    assert.equal((await lastValueFrom(lf.agents.list()))[0].name, 'Legal');
    assert.deepEqual(work(calls)[0].variables, { projectId: 'p1' });
  });
});

describe('errors and hints', () => {
  const code = (message: string) => errorFromGraphQL([{ message }]).code;

  it('API key refusals (key:) and agent key refusals (agent-key:) get their codes', () => {
    assert.equal(code('key: this key lacks the scope billing:read'), 'scope-missing');
    assert.equal(code('key: this key lacks one of the scopes usage:read, budgets:manage'), 'scope-missing');
    assert.equal(code('key: not a project key'), 'wrong-key-kind');
    assert.equal(code('key: this needs a secret (lfk_) key on your server'), 'wrong-key-kind');
    assert.equal(code('key: this key belongs to another project'), 'wrong-project');
    assert.equal(code('agent-key: this key lacks the scope usage:read'), 'scope-missing');
    assert.equal(code('agent-key: unknown agent "Sales"'), 'unknown-agent');
    assert.equal(code('agent-key: this key is limited to some agents - pass agentId'), 'pass-agent-id');
    assert.equal(code('budget-reached: the visitor budget'), 'budget-reached');
    assert.equal(code('embeddings-off: no plan'), 'embeddings-off');
    assert.equal(code('You are not authorized'), 'unauthorized');
    assert.equal(code('Cannot query field "projectBill" on type "Query".'), 'bad-request');
    // a key prefix with an unknown message, and a client-only code as a prefix
    assert.equal(code('key: something new'), 'bad-request');
    assert.equal(code('network: x'), 'bad-request');
  });

  it('every error has a hint; key hints point at API keys; a server hint wins', async () => {
    const e = errorFromGraphQL([{ message: 'key: this key lacks the scope billing:read' }]);
    assert.match(e.hint!, /Project -> API keys/);
    assert.match(e.hint!, /gcli token:create --scope <scope>/);
    for (const [c, hint] of Object.entries(SDK_ERROR_HINTS)) {
      assert.ok(hint.length > 20 && hint.endsWith('.'), `hint of ${c}`);
    }
    assert.equal(errorFromGraphQL([{ message: 'budget-reached: x', extensions: { hint: 'Raise it.' } }]).hint, 'Raise it.');
    // through a call; the class is the one of @lambforge/agents
    const { lf } = lfWith((c) =>
      op(c.query) === 'projectBill' ? { errors: [{ message: 'key: this key lacks the scope billing:read' }] } : undefined,
    );
    const err = await firstValueFrom(lf.billing.current()).catch((x) => x);
    assert.ok(err instanceof LambforgeError);
    assert.ok(err instanceof AgentsLambforgeError);
    assert.equal(err.code, 'scope-missing');
    assert.equal(err.status, 200);
    assert.ok(!String(err.message).includes(KEY) && !String(err.stack).includes(KEY));
  });

  it('a non-JSON answer: unauthorized on 401, network otherwise', async () => {
    const make = (status: number) =>
      new Lambforge({
        apiKey: KEY,
        fetch: async () => ({ status, json: async () => { throw new Error('not json'); } }),
      });
    await assert.rejects(lastValueFrom(make(401).key()), (e: LambforgeError) => e.code === 'unauthorized' && e.status === 401);
    await assert.rejects(lastValueFrom(make(502).key()), (e: LambforgeError) => e.code === 'network' && e.status === 502);
    const thrown = new Lambforge({ apiKey: KEY, fetch: async () => { throw new Error('ECONNREFUSED'); } });
    await assert.rejects(lastValueFrom(thrown.key()), (e: LambforgeError) => e.code === 'network' && /ECONNREFUSED/.test(e.message));
  });
});
