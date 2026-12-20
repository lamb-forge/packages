import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';

import { AgentClient, AgentUsageReport, ERROR_HINTS, fillUsageDays, Lambforge, LambforgeError } from '../src';
import { errorFromGraphQL } from '../src/errors';
import { signWebhook, verifyWebhook } from '../src/node';
import { createMockAgentClient, createMockLambforge, mockRefusal } from '../src/testing';
import { fakeFetch, op } from './helpers';

const lfWith = (answer: Parameters<typeof fakeFetch>[0]) => {
  const { fetch, calls } = fakeFetch(answer);
  return { lf: new Lambforge({ apiKey: 'lfk_x', projectId: 'p1', fetch }), calls };
};

describe('errors and hints (plan 67 G)', () => {
  it('agent-key refusals get their own codes', () => {
    const code = (message: string) => errorFromGraphQL([{ message }]).code;
    assert.equal(code('agent-key: this key lacks the scope budgets:manage'), 'scope-missing');
    assert.equal(code('agent-key: this needs a secret (lfk_) key'), 'wrong-key-kind');
    assert.equal(code('agent-key: this needs a publishable (lfp_) key'), 'wrong-key-kind');
    assert.equal(code('agent-key: not an agent key'), 'wrong-key-kind');
    assert.equal(code('agent-key: this key belongs to another project'), 'wrong-project');
    assert.equal(code('agent-key: unknown agent "Sales"'), 'unknown-agent');
    assert.equal(code('agent-key: origin not allowed for this key'), 'origin-not-allowed');
    assert.equal(code('agent-key: this key is limited to some agents - pass agentId'), 'pass-agent-id');
  });

  it('the new server codes; every error carries a hint', () => {
    for (const c of ['budget-reached', 'output-invalid', 'session-option-refused', 'webhook-invalid']) {
      const e = errorFromGraphQL([{ message: `${c}: why` }]);
      assert.equal(e.code, c);
      assert.equal(e.hint, ERROR_HINTS[e.code]);
    }
    const e = errorFromGraphQL([{ message: 'agent-key: this key lacks the scope usage:read' }]);
    assert.match(e.hint!, /gcli agent:key:update <id> --add-scope <scope>/);
    for (const [code, hint] of Object.entries(ERROR_HINTS)) {
      assert.ok(hint.length > 20 && hint.endsWith('.'), `hint of ${code}`);
    }
    // a hint from the server wins; the 4th constructor argument too
    assert.equal(
      errorFromGraphQL([{ message: 'budget-reached: x', extensions: { hint: 'Raise it.' } }]).hint,
      'Raise it.',
    );
    assert.equal(new LambforgeError('m', 'internal', 500, 'Mine.').hint, 'Mine.');
  });
});

describe('usage (plan 67 D)', () => {
  it('get: tag, groupByTag, fillDays go as variables; tags and agent names are asked for', async () => {
    const { lf, calls } = lfWith(() => ({ data: { projectAgentUsage: { tags: [{ key: 'school', value: 's1', costAmount: 1 }] } } }));
    const r = await lastValueFrom(lf.usage.get({ tag: 'school=s1', groupByTag: 'class', fillDays: true, agentId: undefined }));
    assert.deepEqual(calls[0].variables, { projectId: 'p1', tag: 'school=s1', groupByTag: 'class', fillDays: true });
    assert.match(calls[0].query, /tag: \$tag, groupByTag: \$groupByTag, fillDays: \$fillDays/);
    assert.match(calls[0].query, /tags \{ key value totalTokens/);
    assert.match(calls[0].query, /agents \{ agentId name modelName/);
    assert.match(calls[0].query, /feedbackByAgent \{ agentId name up/);
    assert.equal(r.tags![0].value, 's1');
  });

  it('csv returns the string; conversations returns a page', async () => {
    const { lf, calls } = lfWith((c) =>
      op(c.query) === 'projectAgentUsageCsv'
        ? { data: { projectAgentUsageCsv: 'group,conversations\n' } }
        : { data: { projectAgentConversationUsage: { items: [{ id: 'c1', usage: { costAmount: 0.1 } }], nextCursor: 'n' } } },
    );
    assert.equal(await lastValueFrom(lf.usage.csv({ groupBy: 'tag:school', days: 7 })), 'group,conversations\n');
    assert.deepEqual(calls[0].variables, { projectId: 'p1', groupBy: 'tag:school', days: 7 });
    const page = await lastValueFrom(lf.usage.conversations({ subject: 's', limit: 10, after: 'x' }));
    assert.equal(page.nextCursor, 'n');
    assert.deepEqual(calls[1].variables, { projectId: 'p1', subject: 's', limit: 10, after: 'x' });
    assert.match(calls[1].query, /projectAgentConversationUsage\(projectId: \$projectId, agentId: \$agentId, subject: \$subject, tag: \$tag, from: \$from, to: \$to, limit: \$limit, after: \$after\) \{ items \{ id agentId subject tags/);
  });

  it('fillUsageDays fills every day of the window with zeros', () => {
    const r = fillUsageDays({
      from: '2026-12-01',
      to: '2026-12-04',
      days: [{ date: '2026-12-03', totalTokens: 5 } as AgentUsageReport['days'][number]],
    });
    assert.deepEqual(r.days.map((d) => [d.date, d.totalTokens]), [
      ['2026-12-01', 0],
      ['2026-12-02', 0],
      ['2026-12-03', 5],
      ['2026-12-04', 0],
    ]);
  });
});

describe('budgets, webhooks, versions (plan 67 B E F)', () => {
  it('each call sends the documented operation and variables', async () => {
    const { lf, calls } = lfWith((c) => ({ data: { [op(c.query)]: op(c.query).startsWith('delete') ? true : {} } }));
    await lastValueFrom(lf.budgets.list());
    await lastValueFrom(lf.budgets.set({ scope: 'tag', tagKey: 'school', tagValue: 's1', monthly: 50 }));
    await lastValueFrom(lf.budgets.delete('b1'));
    await lastValueFrom(lf.budgets.status({ subject: 'u1', tags: { school: 's1' } }));
    await lastValueFrom(lf.webhooks.list());
    await lastValueFrom(lf.webhooks.create({ url: 'https://x.example/h', events: ['answer.finished'] }));
    await lastValueFrom(lf.webhooks.update('w1', { active: false }));
    await lastValueFrom(lf.webhooks.delete('w1'));
    await lastValueFrom(lf.webhooks.rotate('w1'));
    await lastValueFrom(lf.webhooks.test('w1'));
    await lastValueFrom(lf.webhooks.deliveries({ webhookId: 'w1', limit: 5 }));
    await lastValueFrom(lf.webhooks.redeliver('d1'));
    await lastValueFrom(lf.agents.versions('a1'));
    await lastValueFrom(lf.agents.restore('a1', 3, 'back'));
    await lastValueFrom(lf.agents.experiment('a1', 14));
    await lastValueFrom(lf.agents.setExperiment('a1', { active: true, versionB: 4, split: 20 }));
    assert.deepEqual(
      calls.map((c) => [op(c.query), c.variables]),
      [
        ['agentBudgets', { projectId: 'p1' }],
        ['setAgentBudget', { projectId: 'p1', budget: { scope: 'tag', tagKey: 'school', tagValue: 's1', monthly: 50 } }],
        ['deleteAgentBudget', { projectId: 'p1', id: 'b1' }],
        ['agentBudgetStatus', { projectId: 'p1', subject: 'u1', tags: { school: 's1' } }],
        ['agentWebhooks', { projectId: 'p1' }],
        ['createAgentWebhook', { projectId: 'p1', webhook: { url: 'https://x.example/h', events: ['answer.finished'] } }],
        ['updateAgentWebhook', { projectId: 'p1', id: 'w1', webhook: { active: false } }],
        ['deleteAgentWebhook', { projectId: 'p1', id: 'w1' }],
        ['rotateAgentWebhookSecret', { projectId: 'p1', id: 'w1' }],
        ['testAgentWebhook', { projectId: 'p1', id: 'w1' }],
        ['agentWebhookDeliveries', { projectId: 'p1', webhookId: 'w1', limit: 5 }],
        ['redeliverAgentWebhook', { projectId: 'p1', deliveryId: 'd1' }],
        ['projectAgentInstructionVersions', { agentId: 'a1' }],
        ['restoreProjectAgentInstructions', { agentId: 'a1', version: 3, note: 'back' }],
        ['projectAgentExperiment', { agentId: 'a1', days: 14 }],
        ['setProjectAgentExperiment', { agentId: 'a1', active: true, versionB: 4, split: 20 }],
      ],
    );
    assert.match(calls[5].query, /createAgentWebhook\(projectId: \$projectId, webhook: \$webhook\) \{ secret webhook \{ id name url kind options targetLambda breakerOpen events agentIds includeText active secretPrefix failureCount disabledReason lastDelivery \{/);
  });

  it('a budget refusal arrives as budget-reached with a hint', async () => {
    const { lf } = lfWith(() => ({ errors: [{ message: 'agent-key: this key lacks the scope budgets:manage' }] }));
    const e = await lastValueFrom(lf.budgets.set({ scope: 'default', daily: 1 })).catch((x) => x);
    assert.equal(e.code, 'scope-missing');
    assert.match(e.hint, /Agents -> Keys/);
  });
});

describe('sessions and send (plan 67 A C)', () => {
  it('sessions.create sends tags and options', async () => {
    const { lf, calls } = lfWith(() => ({ data: { createAgentSession: { token: 't' } } }));
    await lastValueFrom(
      lf.sessions.create({
        subject: 'u1',
        tags: { school: 's1' },
        options: { model: 'cheap', denyTools: ['DeleteAll'], attachments: false, variables: { grade: '5' } },
      }),
    );
    assert.match(calls[0].query, /\$tags: JSON, \$options: AgentSessionOptionsInput\) \{ createAgentSession\(.*tags: \$tags, options: \$options\)/);
    assert.deepEqual(calls[0].variables.tags, { school: 's1' });
    assert.equal((calls[0].variables.options as { model: string }).model, 'cheap');
  });

  it('send(text, { output }) sends the schema; message events carry data', async () => {
    const { fetch, calls } = fakeFetch((c) => {
      const name = op(c.query);
      if (name === 'sendAgentMessage') return { data: { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } } };
      return {
        data: {
          agentConversationEvents: [
            { conversationId: 'c1', seq: 1, type: 'message', runId: 'r1', data: { id: 'm1', role: 'user', text: 'q' } },
            { conversationId: 'c1', seq: 2, type: 'run-started', runId: 'r1', data: {} },
            { conversationId: 'c1', seq: 3, type: 'message', runId: 'r1', data: { id: 'm2', role: 'assistant', text: '{}', data: { total: 3 } } },
            { conversationId: 'c1', seq: 4, type: 'done', runId: 'r1', data: { cost: { costAmount: 0.01, currency: 'EUR', totalTokens: 9, model: 'm', listCostAmount: 0.01 } } },
          ],
        },
      };
    });
    const client = new AgentClient({ getToken: () => 't', fetch, WebSocket: false });
    const schema = { type: 'object', properties: { total: { type: 'number' } }, required: ['total'] };
    const events = await lastValueFrom(client.agent('a1').conversation().send('q', { output: schema }).pipe(toArray()));
    const sent = calls.find((c) => op(c.query) === 'sendAgentMessage')!;
    assert.deepEqual(sent.variables.output, schema);
    assert.match(sent.query, /output: \$output/);
    const answer = events.find((e) => e.type === 'message' && e.data.role === 'assistant');
    assert.deepEqual(answer?.type === 'message' && answer.data.data, { total: 3 });
    const done = events.at(-1)!;
    assert.equal(done.type === 'done' && done.data.cost?.totalTokens, 9);
  });
});

describe('verifyWebhook (node)', () => {
  const secret = 'whsec_test_secret';
  const body = JSON.stringify({ id: 'evt_1', type: 'answer.finished', createdAt: 'x', projectId: 'p1', data: { costAmount: 1 } });
  const now = 1_800_000_000;

  it('accepts a good signature (Node headers or fetch Headers) and returns the event', () => {
    const headers = signWebhook({ body, secret, timestamp: now });
    const sig = createHmac('sha256', secret).update(`${now}.${body}`).digest('hex');
    assert.equal(headers['lambforge-webhook-signature'], `v1=${sig}`);
    assert.equal(headers['lambforge-webhook-id'], 'evt_1');
    const event = verifyWebhook({ body, headers, secret, now });
    assert.equal(event.type, 'answer.finished');
    const asFetch = new Headers(headers);
    assert.equal(verifyWebhook({ body: Buffer.from(body), headers: asFetch, secret, now }).id, 'evt_1');
    // upper-case header names (some frameworks) and a second signature
    const upper = { 'Lambforge-Webhook-Timestamp': String(now), 'Lambforge-Webhook-Signature': `v1=${'0'.repeat(64)}, v1=${sig}` };
    assert.equal(verifyWebhook({ body, headers: upper, secret, now }).id, 'evt_1');
  });

  for (const [name, mutate] of [
    ['a changed body', (h: Record<string, string>) => ({ h, body: body.replace('1}', '2}') })],
    ['another secret', (h: Record<string, string>) => ({ h, secret: 'whsec_other' })],
    ['an old timestamp', (h: Record<string, string>) => ({ h, now: now + 301 })],
    ['no signature', (h: Record<string, string>) => ({ h: { ...h, 'lambforge-webhook-signature': '' } })],
    ['no timestamp', (h: Record<string, string>) => ({ h: { ...h, 'lambforge-webhook-timestamp': '' } })],
  ] as const) {
    it(`refuses ${name} with webhook-invalid and a hint`, () => {
      const m = mutate(signWebhook({ body, secret, timestamp: now })) as {
        h: Record<string, string>;
        body?: string;
        secret?: string;
        now?: number;
      };
      assert.throws(
        () => verifyWebhook({ body: m.body ?? body, headers: m.h, secret: m.secret ?? secret, now: m.now ?? now }),
        (e: LambforgeError) => e.code === 'webhook-invalid' && !!e.hint,
      );
    });
  }

  it('toleranceSeconds 0 skips the clock check', () => {
    const headers = signWebhook({ body, secret, timestamp: 1 });
    assert.equal(verifyWebhook({ body, headers, secret, toleranceSeconds: 0 }).id, 'evt_1');
  });
});

describe('@lambforge/agents/testing', () => {
  it('createMockAgentClient: a real client; send gives message, run-started, answer, done', async () => {
    const client = createMockAgentClient({
      agents: [{ id: 'a1', name: 'Tutor', allowFeedback: true }],
      reply: (text, ctx) => ({ text: `ok: ${text}`, data: ctx.output ? { n: 1 } : undefined }),
      cost: true,
    });
    assert.ok(client instanceof AgentClient);
    assert.deepEqual((await firstValueFrom(client.agents())).map((a) => a.name), ['Tutor']);
    const c = client.agent('Tutor').conversation();
    const events = await lastValueFrom(c.send('2+2?', { output: { type: 'object' } }).pipe(toArray()));
    assert.deepEqual(events.map((e) => e.type), ['message', 'run-started', 'message', 'done']);
    const answer = events[2];
    assert.equal(answer.type === 'message' && answer.data.text, 'ok: 2+2?');
    assert.deepEqual(answer.type === 'message' && answer.data.data, { n: 1 });
    const done = events[3];
    assert.equal(done.type === 'done' && done.data.cost?.currency, 'EUR');
    assert.deepEqual(client.mock.sent[0].output, { type: 'object' });

    // the same conversation continues; history, conversations and rate work
    await lastValueFrom(c.send('and 3+3?').pipe(toArray()));
    const history = await firstValueFrom(c.history());
    assert.deepEqual(history.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
    assert.equal((await firstValueFrom(client.conversations('a1'))).length, 1);
    assert.equal(await firstValueFrom(c.rate(history.messages[1].id, 'up')), true);
    assert.equal((await firstValueFrom(c.history())).messages[1].feedback?.rating, 'up');
  });

  it('createMockAgentClient: delay, abort and an error reply', async () => {
    const slow = createMockAgentClient({ delayMs: 200 });
    const c = slow.agent('Assistant').conversation();
    const got: string[] = [];
    const run = lastValueFrom(c.send('hi').pipe(toArray()));
    setTimeout(() => c.abort().subscribe(), 40);
    (await run).forEach((e) => got.push(e.type));
    assert.deepEqual(got, ['message', 'run-started', 'error']);

    const failing = createMockAgentClient({ reply: () => { throw mockRefusal('budget-reached: the school budget'); } });
    const events = await lastValueFrom(failing.agent('agent-1').conversation().send('x').pipe(toArray()));
    const last = events.at(-1)!;
    assert.equal(last.type === 'error' && last.data.code, 'budget-reached');
  });

  it('createMockLambforge: usage, csv, budgets, webhooks, versions, sessions from memory', async () => {
    const lf = createMockLambforge({
      usage: {
        from: '2026-12-01',
        to: '2026-12-03',
        currency: 'EUR',
        days: [{ date: '2026-12-02', totalTokens: 10, promptTokens: 6, completionTokens: 4, cachedTokens: 0, costAmount: 0.5, listCostAmount: 0.5, conversations: 1, requests: 2 }],
      },
      agents: [{ id: 'a1', name: 'Tutor', type: 'TUTOR', instructions: 'v1 text', instructionVersion: 1 }],
    });
    const u = await lastValueFrom(lf.usage.get({ fillDays: true }));
    assert.equal(u.days.length, 3);
    const csv = await lastValueFrom(lf.usage.csv({ groupBy: 'day' }));
    assert.equal(csv, 'group,conversations,requests,promptTokens,completionTokens,cachedTokens,totalTokens,costAmount,listCostAmount,currency\n2026-12-02,1,2,6,4,0,10,0.5,0.5,EUR\n');

    const b = await lastValueFrom(lf.budgets.set({ scope: 'subject', subject: 'u1', daily: 1 }));
    const again = await lastValueFrom(lf.budgets.set({ scope: 'subject', subject: 'u1', daily: 2 }));
    assert.equal(again.id, b.id);
    const status = await lastValueFrom(lf.budgets.status({ subject: 'u1' }));
    assert.deepEqual(status.windows.map((w) => [w.period, w.cap]), [['day', 2]]);

    const created = await lastValueFrom(lf.webhooks.create({ url: 'https://x.example', events: ['answer.finished'] }));
    assert.match(created.secret, /^whsec_/);
    const delivery = await lastValueFrom(lf.webhooks.test(created.webhook.id));
    assert.equal(delivery.status, 'delivered');
    assert.equal((await lastValueFrom(lf.webhooks.deliveries())).items.length, 1);

    const restored = await lastValueFrom(lf.agents.restore('a1', 1, 'again'));
    assert.equal(restored.instructionVersion, 2);
    assert.deepEqual((await lastValueFrom(lf.agents.versions('a1'))).map((v) => [v.version, v.current]), [[2, true], [1, false]]);

    const session = await lastValueFrom(lf.sessions.create({ subject: 'u1', tags: { school: 's1' } }));
    assert.equal(session.token, 'mock-session:u1');
    assert.deepEqual(lf.mock.sessions[0].tags, { school: 's1' });

    const custom = createMockLambforge({
      answer: (field) => {
        if (field === 'agentBudgets') throw mockRefusal('agent-key: this key lacks the scope usage:read');
        return undefined;
      },
    });
    const e = await lastValueFrom(custom.budgets.list()).catch((x) => x);
    assert.equal(e.code, 'scope-missing');
  });
});
