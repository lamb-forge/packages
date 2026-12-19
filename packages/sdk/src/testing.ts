/**
 * `@lambforge/sdk/testing`: a REAL `Lambforge` wired to an in-memory
 * `fetch` - for testing your server code without the network. Billing,
 * the key and the webhook catalogue are answered here; AI usage, budgets,
 * webhooks, agents and sessions by `@lambforge/agents/testing`'s mock (the
 * same behaviour in both packages).
 */
import { FetchLike } from '@lambforge/agents';
import { createMockLambforge as createAgentsMock, MockLambforge as AgentsMock, MockLambforgeOptions as AgentsMockOptions } from '@lambforge/agents/testing';
import { firstValueFrom, Observable } from 'rxjs';

import { Lambforge } from './lambforge';
import {
  AgentBudget,
  AgentWebhook,
  AgentWebhookDelivery,
  DailyCost,
  KeyInfo,
  MonthlyCost,
  ProjectAgent,
  ProjectBill,
  ProjectInvoice,
  WebhookEventInfo,
} from './types';

type Vars = Record<string, unknown>;

/** One GraphQL call the mock received. */
export interface MockCall {
  /** the root field, e.g. `projectBill` */
  field: string;
  variables: Vars;
  authorization?: string;
}

class MockRefusal extends Error {}

/** Throw it from `answer` to answer with a server error (`code: message`). */
export const mockRefusal = (message: string) => new MockRefusal(message);

/** The default catalogue (plan 68 C) - the server's list is the truth. */
export const MOCK_WEBHOOK_EVENTS: WebhookEventInfo[] = [
  { event: 'answer.finished', group: 'Agents', description: 'An agent finished an answer' },
  { event: 'answer.failed', group: 'Agents', description: 'An answer failed' },
  { event: 'conversation.started', group: 'Agents', description: 'A visitor started a conversation' },
  { event: 'budget.warning', group: 'Agents', description: 'A customer budget is at 80 %' },
  { event: 'budget.reached', group: 'Agents', description: 'A customer budget is used up' },
  { event: 'spend.warning', group: 'Agents', description: "The project's AI spend cap is near" },
  { event: 'billing.threshold', group: 'Billing', description: '50 / 80 / 100 % of the monthly spend limit' },
  { event: 'plan.limit.near', group: 'Billing', description: 'An included resource of the plan is at 80 %' },
  { event: 'billing.invoice.issued', group: 'Billing', description: 'An invoice was issued' },
  { event: 'billing.invoice.paid', group: 'Billing', description: 'An invoice was paid' },
];

export interface MockLambforgeOptions {
  /** the key's project (default `project-mock`) */
  projectId?: string;
  /** what `currentKey` answers (default an INTEGRATION key with every scope) */
  key?: Partial<KeyInfo>;
  /** pass as the `projectId` option of the Lambforge (to test the check) */
  projectIdOption?: string;
  /** merged into the default (empty, EUR) bill of the current month */
  bill?: Partial<ProjectBill>;
  /** the days `billing.daily` answers from (filtered by from / to) */
  daily?: DailyCost[];
  /** the months `billing.monthly` answers (default zeros) */
  monthly?: MonthlyCost[];
  /** newest first */
  invoices?: ProjectInvoice[];
  /** default MOCK_WEBHOOK_EVENTS */
  events?: WebhookEventInfo[];
  /** AI usage, conversations, budgets, webhooks, deliveries, agents: see @lambforge/agents/testing */
  agents?: ProjectAgent[];
  usage?: AgentsMockOptions['usage'];
  conversations?: AgentsMockOptions['conversations'];
  budgets?: AgentBudget[];
  webhooks?: AgentWebhook[];
  deliveries?: AgentWebhookDelivery[];
  /** answer any field yourself first (return undefined to fall through) */
  answer?: (field: string, variables: Vars) => unknown;
}

/** The mock's memory, for assertions (live views of the state). */
export interface LambforgeMock {
  calls: MockCall[];
  readonly key: KeyInfo;
  readonly agents: ProjectAgent[];
  readonly budgets: AgentBudget[];
  readonly webhooks: AgentWebhook[];
  readonly deliveries: AgentWebhookDelivery[];
  /** createAgentSession variables, in order */
  readonly sessions: Vars[];
  /** createEmbeddings inputs, in order */
  embeddings: string[][];
}

export type MockLambforge = Lambforge & { mock: LambforgeMock };

const fieldOf = (query: string) => query.match(/\{\s*([A-Za-z]+)/)?.[1] ?? '';
const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const DAY_MS = 86_400_000;
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
};

/** The empty bill of the current month (EUR). */
export function emptyBill(now = new Date()): ProjectBill {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
  return {
    currency: 'EUR',
    periodStart: start.toISOString().slice(0, 10),
    periodEnd: end.toISOString().slice(0, 10),
    plan: { tierKey: 'free', name: 'Free', monthlyFee: 0, addons: [] },
    sections: [],
    included: [],
    usageAmount: 0,
    markupAmount: 0,
    discountAmount: 0,
    discount: null,
    creditsAmount: 0,
    taxAmount: 0,
    subtotal: 0,
    total: 0,
    estimate: true,
    monthToDate: 0,
    forecast: 0,
    spendLimit: null,
    usedPercent: null,
    paused: false,
  };
}

/** One call of the agents mock (its public API) -> its answer. */
const AGENTS_FIELDS: Record<string, (m: AgentsMock, v: Vars) => Observable<unknown>> = {
  projectAgentUsage: (m, { projectId: _, ...v }) => m.usage.get(v),
  projectAgentUsageCsv: (m, { projectId: _, ...v }) => m.usage.csv(v as never),
  projectAgentConversationUsage: (m, { projectId: _, ...v }) => m.usage.conversations(v),
  agentBudgets: (m) => m.budgets.list(),
  setAgentBudget: (m, v) => m.budgets.set(v.budget as never),
  deleteAgentBudget: (m, v) => m.budgets.delete(String(v.id)),
  agentBudgetStatus: (m, v) => m.budgets.status({ subject: v.subject as string, tags: v.tags as never }),
  agentWebhooks: (m) => m.webhooks.list(),
  createAgentWebhook: (m, v) => m.webhooks.create(v.webhook as never),
  updateAgentWebhook: (m, v) => m.webhooks.update(String(v.id), v.webhook as never),
  deleteAgentWebhook: (m, v) => m.webhooks.delete(String(v.id)),
  rotateAgentWebhookSecret: (m, v) => m.webhooks.rotate(String(v.id)),
  testAgentWebhook: (m, v) => m.webhooks.test(String(v.id)),
  agentWebhookDeliveries: (m, { projectId: _, ...v }) => m.webhooks.deliveries(v),
  redeliverAgentWebhook: (m, v) => m.webhooks.redeliver(String(v.deliveryId)),
  listProjectAgents: (m) => m.agents.list(),
  createAgentSession: (m, v) => m.sessions.create(v as never),
};

/**
 * A real Lambforge (key `lfk_mock`) answering from memory: key, billing
 * (current / daily / monthly / invoices / csv), ai, webhooks (+ events),
 * agents (list, sessions, embeddings). `lf.mock` holds what it received.
 */
export function createMockLambforge(options: MockLambforgeOptions = {}): MockLambforge {
  const projectId = options.projectId ?? 'project-mock';
  const key: KeyInfo = {
    keyId: 'key-mock',
    projectId,
    role: 'INTEGRATION',
    scopes: [
      'billing:read',
      'usage:read',
      'budgets:manage',
      'webhooks:manage',
      'agents:manage',
      'agents:session',
      'embeddings:create',
    ],
    agents: [],
    secret: true,
    ...(options.key ?? {}),
  };
  const agentsMock = createAgentsMock({
    projectId,
    agents: options.agents,
    usage: options.usage,
    conversations: options.conversations,
    budgets: options.budgets,
    webhooks: options.webhooks,
    deliveries: options.deliveries,
  });
  const calls: MockCall[] = [];
  const embeddings: string[][] = [];
  const bill = (month?: string): ProjectBill => {
    const base = { ...emptyBill(), ...(options.bill ?? {}) };
    if (!month) return base;
    const [y, m] = month.split('-').map(Number);
    return {
      ...base,
      periodStart: new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10),
      periodEnd: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10),
    };
  };
  const daily = (v: Vars): DailyCost[] => {
    // like the server: no window = the current period up to today (UTC)
    const today = new Date().toISOString().slice(0, 10);
    const from = String(v.from ?? `${today.slice(0, 7)}-01`);
    const to = String(v.to ?? today);
    const rows = (options.daily ?? []).filter((d) => d.date >= from && d.date <= to);
    if (!v.fillDays) return rows;
    const byDate = new Map(rows.map((d) => [d.date, d]));
    return days(from, to).map((date) => byDate.get(date) ?? { date, total: 0, sections: [] });
  };
  const monthly = (months: number): MonthlyCost[] => {
    if (options.monthly) return options.monthly.slice(-months);
    const now = new Date();
    return Array.from({ length: months }, (_, i) => {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - i), 1));
      return { month: d.toISOString().slice(0, 7), total: 0, sections: [], invoiceStatus: null };
    });
  };
  const csv = (v: Vars): string => {
    const rows = daily({ from: v.from, to: v.to });
    const bySection = new Map<string, number>();
    const byMonth = new Map<string, number>();
    rows.forEach((d) => {
      byMonth.set(d.date.slice(0, 7), (byMonth.get(d.date.slice(0, 7)) ?? 0) + d.total);
      d.sections.forEach((s) => bySection.set(s.kind, (bySection.get(s.kind) ?? 0) + s.amount));
    });
    const currency = bill().currency;
    const lines: unknown[][] =
      v.groupBy === 'day'
        ? rows.map((d) => [d.date, d.total, currency])
        : v.groupBy === 'month'
          ? [...byMonth].map(([m, t]) => [m, t, currency])
          : [...bySection].map(([k, t]) => [k, t, currency]);
    return [['group', 'amount', 'currency'], ...lines].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  };
  const own = (field: string, v: Vars): unknown => {
    if (field !== 'currentKey' && field !== 'webhookEventCatalogue' && field !== 'createAgentSession'
      && v.projectId !== key.projectId) {
      throw mockRefusal('key: this key belongs to another project');
    }
    switch (field) {
      case 'currentKey':
        return key;
      case 'projectBill':
        return bill(v.month as string | undefined);
      case 'projectCostDaily':
        return daily(v);
      case 'projectCostMonthly':
        return monthly(Number(v.months ?? 12));
      case 'projectBillCsv':
        return csv(v);
      case 'projectInvoices': {
        const all = options.invoices ?? [];
        const start = v.after ? Number(v.after) : 0;
        const size = Math.min(100, Math.max(1, Number(v.limit) || 20)); // 20 = the mock's default
        return {
          items: all.slice(start, start + size),
          nextCursor: start + size < all.length ? String(start + size) : null,
        };
      }
      case 'webhookEventCatalogue':
        return options.events ?? MOCK_WEBHOOK_EVENTS;
      case 'createEmbeddings': {
        const texts = (v.input as string[]) ?? [];
        embeddings.push(texts);
        const dimensions = Number(v.dimensions ?? 8);
        return {
          model: String(v.model ?? 'mock-embedding'),
          dimensions,
          vectors: texts.map((t) =>
            Array.from({ length: dimensions }, (_, i) => ((t.charCodeAt(i % Math.max(1, t.length)) || 0) % 10) / 10),
          ),
          tokens: texts.reduce((n, t) => n + Math.ceil(t.length / 4), 0),
        };
      }
      default:
        return undefined;
    }
  };

  // a Promise here: FetchLike is the boundary the sdk's request$ expects
  const fetch: FetchLike = (_url, init) => {
    const body = JSON.parse(init.body) as { query: string; variables?: Vars };
    const field = fieldOf(body.query);
    const variables = body.variables ?? {};
    calls.push({ field, variables, authorization: init.headers.authorization });
    const answer = (value: unknown) => ({ data: { [field]: value } });
    const refusal = (e: unknown) => ({ errors: [{ message: String((e as Error)?.message ?? e) }] });
    let result: Promise<unknown>;
    try {
      const custom = options.answer?.(field, variables);
      const mine = custom !== undefined ? custom : own(field, variables);
      if (mine !== undefined) {
        result = Promise.resolve(answer(mine));
      } else if (AGENTS_FIELDS[field]) {
        result = firstValueFrom(AGENTS_FIELDS[field](agentsMock, variables)).then(answer, refusal);
      } else {
        result = Promise.resolve(refusal(`the mock Lambforge has no answer for ${field}`));
      }
    } catch (e) {
      result = Promise.resolve(refusal(e));
    }
    return result.then((json) => ({ status: 200, json: () => Promise.resolve(json) }));
  };

  const lf = new Lambforge({
    apiKey: 'lfk_mock',
    projectId: options.projectIdOption,
    fetch,
  });
  const state = agentsMock.mock;
  const mock: LambforgeMock = {
    calls,
    key,
    embeddings,
    get agents() {
      return state.agents;
    },
    get budgets() {
      return state.budgets;
    },
    get webhooks() {
      return state.webhooks;
    },
    get deliveries() {
      return state.deliveries;
    },
    get sessions() {
      return state.sessions;
    },
  };
  return Object.assign(lf, { mock });
}
