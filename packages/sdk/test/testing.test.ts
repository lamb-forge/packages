import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lastValueFrom } from 'rxjs';

import { LambforgeError } from '../src';
import { createMockLambforge, mockRefusal, MOCK_WEBHOOK_EVENTS } from '../src/testing';

describe('@lambforge/sdk/testing createMockLambforge', () => {
  it('answers the key and billing from memory', async () => {
    const lf = createMockLambforge({
      projectId: 'p9',
      bill: { currency: 'USD', monthToDate: 12 },
      daily: [{ date: '2026-12-02', total: 3, sections: [{ kind: 'shared', amount: 3 }] }],
      invoices: [{ id: 'i1', periodStart: '2026-11-01', periodEnd: '2026-11-30', status: 'paid', total: 9, currency: 'USD' }],
    });
    assert.equal((await lastValueFrom(lf.key())).projectId, 'p9');
    const bill = await lastValueFrom(lf.billing.current({ month: '2026-02' }));
    assert.deepEqual([bill.currency, bill.monthToDate, bill.periodStart, bill.periodEnd], ['USD', 12, '2026-02-01', '2026-02-28']);
    const days = await lastValueFrom(lf.billing.daily({ from: '2026-12-01', to: '2026-12-03', fillDays: true }));
    assert.deepEqual(days.map((d) => d.total), [0, 3, 0]);
    assert.equal((await lastValueFrom(lf.billing.monthly({ months: 3 }))).length, 3);
    assert.equal((await lastValueFrom(lf.billing.invoices())).items[0].id, 'i1');
    const csv = await lastValueFrom(lf.billing.csv({ from: '2026-12-01', to: '2026-12-31', groupBy: 'section' }));
    assert.equal(csv, 'group,amount,currency\r\nshared,3,USD\r\n');
    assert.ok(lf.mock.calls.every((c) => c.authorization === 'Bearer lfk_mock'));
  });

  it('ai, webhooks, agents through the @lambforge/agents mock; state is live', async () => {
    const lf = createMockLambforge({ agents: [{ id: 'a1', name: 'Legal' } as never] });
    await lastValueFrom(lf.ai.budgets.set({ scope: 'subject', subject: 'u1', monthly: 5 }));
    assert.equal(lf.mock.budgets.length, 1);
    const created = await lastValueFrom(lf.webhooks.create({ url: 'https://x', events: ['billing.threshold'] }));
    assert.match(created.secret, /^whsec_/);
    assert.deepEqual(lf.mock.webhooks[0].events, ['billing.threshold']);
    assert.equal((await lastValueFrom(lf.webhooks.test(created.webhook.id))).event, 'webhook.test');
    assert.deepEqual(await lastValueFrom(lf.webhooks.events()), MOCK_WEBHOOK_EVENTS);
    const session = await lastValueFrom(lf.sessions.create({ subject: 'u1', agents: ['Legal'] }));
    assert.equal(session.token, 'mock-session:u1');
    assert.equal(lf.mock.sessions.length, 1);
    const emb = await lastValueFrom(lf.agents.embeddings.create(['a', 'b'], { dimensions: 4 }));
    assert.deepEqual([emb.vectors.length, emb.vectors[0].length], [2, 4]);
    assert.equal((await lastValueFrom(lf.agents.list()))[0].name, 'Legal');
    assert.equal((await lastValueFrom(lf.ai.usage())).currency, 'EUR');
    // an agents-mock refusal arrives as a LambforgeError with its code
    await assert.rejects(lastValueFrom(lf.webhooks.test('nope')), (e: LambforgeError) => e.code === 'webhook-invalid');
  });

  it('projectIdOption mismatch -> wrong-project; answer() overrides; mockRefusal -> codes', async () => {
    const wrong = createMockLambforge({ projectIdOption: 'other' });
    await assert.rejects(lastValueFrom(wrong.billing.current()), (e: LambforgeError) => e.code === 'wrong-project');
    const lf = createMockLambforge({
      answer: (field) => {
        if (field === 'projectBill') throw mockRefusal('key: this key lacks the scope billing:read');
        return undefined;
      },
    });
    await assert.rejects(lastValueFrom(lf.billing.current()), (e: LambforgeError) => e.code === 'scope-missing');
    assert.deepEqual(await lastValueFrom(lf.ai.budgets.list()), []);
  });
});
