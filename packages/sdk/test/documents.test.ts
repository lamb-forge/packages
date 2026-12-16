import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// the agents package's source documents (not exported by the package)
import { DOCS } from '../../agents/src/documents';
import { AGENT_DOCS, AI_DOCS, BILLING_DOCS, KEY_DOCS, WEBHOOK_CATALOGUE_DOC, WEBHOOK_DOCS } from '../src/documents';

const field = (query: string) => query.match(/\{\s*([A-Za-z]+)/)?.[1] ?? '';

describe('documents', () => {
  it('the AI, webhook and agent operations are byte-for-byte those of @lambforge/agents', () => {
    for (const [name, query] of Object.entries({ ...AI_DOCS, ...WEBHOOK_DOCS, ...AGENT_DOCS })) {
      assert.equal(query, (DOCS as Record<string, string>)[name], name);
    }
  });

  it('the wire operation names of the contract (plan 68 V1, V4, V5) and agents (unchanged)', () => {
    assert.deepEqual(
      [
        KEY_DOCS.currentKey,
        ...Object.values(BILLING_DOCS),
        WEBHOOK_CATALOGUE_DOC,
        ...Object.values(AI_DOCS),
        ...Object.values(WEBHOOK_DOCS),
        ...Object.values(AGENT_DOCS),
      ].map(field),
      [
        'currentKey',
        'projectBill', 'projectCostDaily', 'projectCostMonthly', 'projectBillCsv', 'projectInvoices',
        'webhookEventCatalogue',
        'projectAgentUsage', 'projectAgentUsageCsv', 'projectAgentConversationUsage',
        'agentBudgets', 'setAgentBudget', 'deleteAgentBudget', 'agentBudgetStatus',
        'agentWebhooks', 'createAgentWebhook', 'updateAgentWebhook', 'rotateAgentWebhookSecret',
        'deleteAgentWebhook', 'testAgentWebhook', 'agentWebhookDeliveries', 'redeliverAgentWebhook',
        'listProjectAgents', 'createAgentSession', 'createEmbeddings',
      ],
    );
  });

  it('every billing operation takes projectId: String!', () => {
    for (const query of Object.values(BILLING_DOCS)) assert.match(query, /\(\$projectId: String!/);
  });
});
