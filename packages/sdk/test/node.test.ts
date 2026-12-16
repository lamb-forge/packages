import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import * as agentsNode from '@lambforge/agents/node';

import { LambforgeError } from '../src';
import { signWebhook, verifyWebhook, WEBHOOK_HEADERS } from '../src/node';

const secret = 'whsec_test';

describe('@lambforge/sdk/node verifyWebhook', () => {
  it('shares the agents implementation (signWebhook, headers are the same objects)', () => {
    assert.equal(signWebhook, agentsNode.signWebhook);
    assert.equal(WEBHOOK_HEADERS, agentsNode.WEBHOOK_HEADERS);
  });

  it('verifies a billing.threshold event and types its data', () => {
    const body = JSON.stringify({
      id: 'evt_000000000000000000000001',
      type: 'billing.threshold',
      createdAt: '2026-12-15T10:00:00Z',
      projectId: 'p1',
      data: { percent: 80, monthToDate: 40, spendLimit: 50, currency: 'EUR', period: '2026-12' },
    });
    const event = verifyWebhook({ body, headers: signWebhook({ body, secret }), secret });
    assert.equal(event.type, 'billing.threshold');
    if (event.type === 'billing.threshold') {
      assert.equal(event.data.percent, 80);
      assert.equal(event.data.spendLimit, 50);
    }
  });

  it('refuses a wrong signature with webhook-invalid + hint (the agents error class)', () => {
    const body = '{"type":"plan.limit.near"}';
    const headers = signWebhook({ body, secret: 'whsec_other', id: 'evt_1' });
    assert.throws(
      () => verifyWebhook({ body, headers, secret }),
      (e: LambforgeError) => e instanceof LambforgeError && e.code === 'webhook-invalid' && !!e.hint,
    );
  });
});
