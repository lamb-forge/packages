/**
 * `@lambforge/agents/testing`: an AgentClient and a Lambforge that never
 * touch the network - for your own tests (Node or a browser test runner)
 * and for building a UI before the agent exists. Both are the REAL classes
 * wired to an in-memory `fetch` that answers the GraphQL operations.
 */
import { defer, from, isObservable, Observable, Subscription, timer } from 'rxjs';
import { switchMap, take } from 'rxjs/operators';

import { AgentClient } from './client';
import { DEFAULT_URL, FetchLike } from './http';
import { Lambforge } from './lambforge';
import {
  AgentBudget,
  AgentBudgetInput,
  AgentEvent,
  AgentInstructionVersion,
  AgentMessage,
  AgentUsageReport,
  AgentWebhook,
  AgentWebhookDelivery,
  AnswerCost,
  ConversationKind,
  ConversationUsage,
  EmbedAgent,
  ProjectAgent,
  UsageTotals,
} from './types';
import { fillUsageDays, zeroTotals } from './usage';

type Vars = Record<string, unknown>;
type GraphQLAnswer = { data?: Record<string, unknown>; errors?: Array<{ message: string }> };

/** One GraphQL call the mock received. */
export interface MockCall {
  /** the root field, e.g. `sendAgentMessage` */
  field: string;
  variables: Vars;
  authorization?: string;
}

class MockRefusal extends Error {}

/** Throw it from `answer` / `reply` to answer with a server error (`code: message`). */
export const mockRefusal = (message: string) => new MockRefusal(message);

const fieldOf = (query: string) => query.match(/\{\s*([A-Za-z]+)/)?.[1] ?? '';

/** An in-memory `fetch` (the FetchLike the SDK takes) over a handler per field. */
function memoryFetch(
  handle: (field: string, variables: Vars) => unknown,
  calls: MockCall[],
): FetchLike {
  // a Promise here: FetchLike is the boundary the SDK's request$ expects
  return (url, init) => {
    if (!url.endsWith('/graphql')) {
      // the attachment PUT to "storage"
      return Promise.resolve({ status: 200, json: () => Promise.resolve({}) });
    }
    const body = JSON.parse(init.body) as { query: string; variables?: Vars };
    const field = fieldOf(body.query);
    const variables = body.variables ?? {};
    calls.push({ field, variables, authorization: init.headers.authorization });
    let answer: GraphQLAnswer;
    try {
      answer = { data: { [field]: handle(field, variables) } };
    } catch (e) {
      answer = { errors: [{ message: String((e as Error)?.message ?? e) }] };
    }
    return Promise.resolve({ status: 200, json: () => Promise.resolve(answer) });
  };
}

// ------------------------------------------------------------ the client

/** What `reply` gets with the visitor's text. */
export interface MockReplyContext {
  agent: EmbedAgent;
  conversationId: string;
  /** the JSON Schema of `send(text, { output })` */
  output?: Record<string, unknown>;
  /** the conversation so far (the new visitor message included) */
  messages: AgentMessage[];
  attachments: string[];
}

export type MockReply = string | { text: string; data?: unknown };

export interface MockAgentClientOptions {
  /** the session's agents (default one agent "Assistant", id `agent-1`) */
  agents?: EmbedAgent[];
  /** the answer (default `You said: <text>`); may return a Promise or an
      Observable; throw `mockRefusal('code: message')` for an error event */
  reply?: (text: string, ctx: MockReplyContext) => MockReply | Promise<MockReply> | Observable<MockReply>;
  /** wait this long before answering (default 0) */
  delayMs?: number;
  /** `done` events carry a cost like a dashboard preview (show-cost) */
  cost?: boolean | Partial<AnswerCost>;
  /** how often the client polls for events (default 10 ms) */
  pollIntervalMs?: number;
}

interface MockConversation {
  id: string;
  agentId: string;
  kind: ConversationKind;
  title: string;
  messages: AgentMessage[];
  events: AgentEvent[];
  answering: boolean;
  run?: Subscription;
  createdAt: string;
  lastMessageAt: string;
}

/** The mock's memory, for assertions. */
export interface AgentClientMock {
  calls: MockCall[];
  /** every message sent, in order */
  sent: Array<{ agent: string; conversationId: string; text: string; output?: Record<string, unknown> }>;
  conversations: Map<string, MockConversation>;
}

export type MockAgentClient = AgentClient & { readonly mock: AgentClientMock };

const DEFAULT_AGENT: EmbedAgent = {
  id: 'agent-1',
  name: 'Assistant',
  description: 'A mock agent',
  welcome: 'Hi! How can I help?',
  suggestions: [],
  allowAttachments: true,
  allowFeedback: true,
};

const tokensOf = (text: string) => Math.max(1, Math.ceil(text.length / 4));

/**
 * A real AgentClient (getToken `'mock'`, no WebSocket - polled) answering
 * from memory: `agents()`, `conversations()`, `send()` (visitor message,
 * run-started, the answer, done), `history()`, `rate()`, `abort()` and
 * uploads all work. `client.mock` holds what it received.
 */
export function createMockAgentClient(options: MockAgentClientOptions = {}): MockAgentClient {
  const agents = options.agents?.length ? options.agents : [DEFAULT_AGENT];
  const reply = options.reply ?? ((text: string) => `You said: ${text}`);
  const mock: AgentClientMock = { calls: [], sent: [], conversations: new Map() };
  let ids = 0;
  const id = (prefix: string) => `${prefix}-${++ids}`;
  const now = () => new Date().toISOString();

  const agentOf = (ref: unknown) => {
    const agent = agents.find((a) => a.id === ref || a.name === ref);
    if (!agent) throw mockRefusal(`agent-unavailable: no agent "${String(ref)}" in this session`);
    return agent;
  };
  const conversationOf = (ref: unknown) => {
    const c = mock.conversations.get(String(ref));
    if (!c) throw mockRefusal('not found: conversation');
    return c;
  };
  const push = (c: MockConversation, type: AgentEvent['type'], runId: string | null, data: unknown) => {
    const event = {
      conversationId: c.id,
      seq: c.events.length + 1,
      type,
      runId,
      data,
      createdAt: now(),
    } as AgentEvent;
    c.events.push(event);
    c.lastMessageAt = event.createdAt ?? now();
    return event;
  };
  const summary = (c: MockConversation) => ({
    id: c.id,
    agentId: c.agentId,
    kind: c.kind,
    title: c.title,
    messageCount: c.messages.length,
    lastSeq: c.events.length,
    answering: c.answering,
    lastMessageAt: c.lastMessageAt,
    createdAt: c.createdAt,
  });
  const costOf = (totalTokens: number): AnswerCost | undefined => {
    if (!options.cost) return undefined;
    const extra = typeof options.cost === 'object' ? options.cost : {};
    const amount = Number((totalTokens * 0.000002).toFixed(6));
    return {
      costAmount: amount,
      listCostAmount: amount,
      currency: 'EUR',
      totalTokens,
      model: 'mock/model',
      fallbackUsed: false,
      ...extra,
    };
  };

  const answer = (c: MockConversation, agent: EmbedAgent, runId: string, text: string, vars: Vars) => {
    const ctx: MockReplyContext = {
      agent,
      conversationId: c.id,
      output: (vars.output as Record<string, unknown>) ?? undefined,
      messages: [...c.messages],
      attachments: (vars.attachments as string[]) ?? [],
    };
    const reply$ = defer(() => {
      const value = reply(text, ctx);
      return isObservable(value) ? value.pipe(take(1)) : from(Promise.resolve(value));
    });
    c.run = timer(options.delayMs ?? 0)
      .pipe(switchMap(() => reply$))
      .subscribe({
        next: (r) => {
          const body = typeof r === 'string' ? { text: r } : r;
          const message: AgentMessage = {
            id: id('msg'),
            role: 'assistant',
            text: body.text,
            toolCalls: [],
            feedback: null,
            ...(body.data !== undefined ? { data: body.data } : {}),
            createdAt: now(),
          };
          c.messages.push(message);
          push(c, 'message', runId, message);
          const totalTokens = tokensOf(text) + tokensOf(body.text);
          const cost = costOf(totalTokens);
          c.answering = false;
          push(c, 'done', runId, { usage: { totalTokens }, ...(cost ? { cost } : {}) });
        },
        error: (e) => {
          const msg = String((e as Error)?.message ?? e);
          const code = msg.match(/^([a-z-]+):/)?.[1] ?? 'internal';
          c.answering = false;
          push(c, 'error', runId, { code, message: msg });
        },
      });
  };

  const handle = (field: string, v: Vars): unknown => {
    switch (field) {
      case 'sessionAgents':
        return agents;
      case 'agentConversations':
        return [...mock.conversations.values()]
          .filter((c) => !v.agent || c.agentId === agentOf(v.agent).id)
          .filter((c) => v.kind === 'all' || c.kind === (v.kind ?? 'chat'))
          .reverse()
          .map(summary);
      case 'agentConversation': {
        const c = conversationOf(v.id);
        return { ...summary(c), messages: c.messages };
      }
      case 'agentConversationEvents': {
        const c = conversationOf(v.conversationId);
        return c.events.filter((e) => e.seq > Number(v.afterSeq ?? 0));
      }
      case 'sendAgentMessage': {
        const agent = agentOf(v.agent);
        const text = String(v.text ?? '');
        let c = v.conversationId ? conversationOf(v.conversationId) : null;
        if (c && c.answering) throw mockRefusal('agent-unavailable: still answering');
        if (!c) {
          c = {
            id: id('conv'),
            agentId: agent.id,
            kind: (v.kind as ConversationKind) ?? 'chat',
            title: text.slice(0, 60),
            messages: [],
            events: [],
            answering: false,
            createdAt: now(),
            lastMessageAt: now(),
          };
          mock.conversations.set(c.id, c);
        }
        mock.sent.push({
          agent: agent.id,
          conversationId: c.id,
          text,
          ...(v.output ? { output: v.output as Record<string, unknown> } : {}),
        });
        const runId = id('run');
        const visitor: AgentMessage = {
          id: id('msg'),
          role: 'user',
          text,
          attachments: ((v.attachments as string[]) ?? []).map((a) => ({
            id: a,
            name: a,
            mimeType: 'application/octet-stream',
            size: 0,
          })),
          createdAt: now(),
        };
        c.messages.push(visitor);
        push(c, 'message', runId, visitor);
        const started = push(c, 'run-started', runId, { agent: agent.name });
        c.answering = true;
        answer(c, agent, runId, text, v);
        return { conversationId: c.id, runId, seq: started.seq };
      }
      case 'abortAgentRun': {
        const c = conversationOf(v.conversationId);
        if (!c.answering) return false;
        c.run?.unsubscribe();
        c.answering = false;
        const runId = [...c.events].reverse().find((e) => e.type === 'run-started')?.runId ?? null;
        push(c, 'error', runId, { code: 'aborted', message: 'aborted: stopped by the visitor' });
        return true;
      }
      case 'rateAgentMessage': {
        const c = conversationOf(v.conversationId);
        const m = c.messages.find((x) => x.id === v.messageId && x.role === 'assistant');
        if (!m) throw mockRefusal('not found: message');
        m.feedback = v.rating
          ? { rating: v.rating as 'up' | 'down', comment: (v.comment as string) ?? null }
          : null;
        return true;
      }
      case 'createAgentAttachmentUpload': {
        const agent = agentOf(v.agent);
        if (!agent.allowAttachments) throw mockRefusal('attachments-off: this agent does not take files');
        const upload = id('file');
        return {
          id: upload,
          uploadUrl: `https://storage.mock/${upload}`,
          method: 'PUT',
          contentType: String(v.mimeType),
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          maxBytes: 10 * 1024 * 1024,
        };
      }
      default:
        throw mockRefusal(`the mock client has no answer for ${field}`);
    }
  };

  const client = new AgentClient({
    url: DEFAULT_URL,
    getToken: () => 'mock',
    WebSocket: false,
    pollIntervalMs: options.pollIntervalMs ?? 10,
    credential: false,
    fetch: memoryFetch(handle, mock.calls),
  });
  return Object.assign(client, { mock });
}

// ---------------------------------------------------------- the server

export interface MockLambforgeOptions {
  projectId?: string;
  /** merged over an empty report (window: the last 30 days) */
  usage?: Partial<AgentUsageReport>;
  /** `lf.usage.conversations()` items */
  conversations?: ConversationUsage[];
  agents?: ProjectAgent[];
  budgets?: AgentBudget[];
  webhooks?: AgentWebhook[];
  deliveries?: AgentWebhookDelivery[];
  /**
   * Answer any operation yourself (by root field, e.g. `projectAgentUsage`):
   * return a value to answer with it, `undefined` for the mock's own
   * answer; throw `mockRefusal('budget-reached: ...')` for an error.
   */
  answer?: (field: string, variables: Record<string, unknown>) => unknown;
}

export interface LambforgeMock {
  calls: MockCall[];
  agents: ProjectAgent[];
  budgets: AgentBudget[];
  webhooks: AgentWebhook[];
  deliveries: AgentWebhookDelivery[];
  /** sessions minted with lf.sessions.create */
  sessions: Array<Record<string, unknown>>;
}

export type MockLambforge = Lambforge & { readonly mock: LambforgeMock };

const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

/** An empty usage report for the last `days` UTC days. */
export function emptyUsageReport(days = 30): AgentUsageReport {
  const to = Date.now();
  return {
    from: ymd(to - (days - 1) * 86_400_000),
    to: ymd(to),
    currency: 'EUR',
    totals: zeroTotals(),
    days: [],
    agents: [],
    models: [],
    subjects: [],
    tags: [],
    month: { spent: 0, reserved: 0, cap: -1 },
    today: { spent: 0, reserved: 0, cap: -1 },
    subjectDailyCap: -1,
    includedTokensPerMonth: 0,
    monthTokens: 0,
    feedback: { up: 0, down: 0, satisfaction: null },
    feedbackByAgent: [],
  };
}

const CSV_COLUMNS: Array<keyof UsageTotals> = [
  'conversations',
  'requests',
  'promptTokens',
  'completionTokens',
  'cachedTokens',
  'totalTokens',
  'costAmount',
  'listCostAmount',
];
const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function usageCsv(report: AgentUsageReport, conversations: ConversationUsage[], groupBy: string): string {
  const rows: Array<[string, Partial<UsageTotals>]> =
    groupBy === 'day'
      ? report.days.map((r) => [r.date, r])
      : groupBy === 'model'
        ? report.models.map((r) => [r.modelName, r])
        : groupBy === 'agent'
          ? report.agents.map((r) => [r.agentId, r])
          : groupBy === 'subject'
            ? report.subjects.map((r) => [r.subject, r])
            : groupBy === 'conversation'
              ? conversations.map((c) => [c.id, c.usage ?? {}])
              : groupBy.startsWith('tag:')
                ? (report.tags ?? [])
                    .filter((t) => t.key === groupBy.slice(4))
                    .map((t) => [t.value, t])
                : [];
  const lines = [
    ['group', ...CSV_COLUMNS, 'currency'].join(','),
    ...rows.map(([group, t]) =>
      [group, ...CSV_COLUMNS.map((k) => t[k] ?? 0), report.currency].map(csvCell).join(','),
    ),
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * A real Lambforge (key `lfk_mock`) answering from memory - for testing
 * your server code: usage (get / csv / conversations), budgets, webhooks,
 * agents (list / get / versions / restore / experiments) and sessions.
 * `lf.mock` holds what it received and its current state.
 */
export function createMockLambforge(options: MockLambforgeOptions = {}): MockLambforge {
  const projectId = options.projectId ?? 'project-mock';
  const report: AgentUsageReport = { ...emptyUsageReport(), ...(options.usage ?? {}) };
  const conversations = options.conversations ?? [];
  const mock: LambforgeMock = {
    calls: [],
    agents: [...(options.agents ?? [])],
    budgets: [...(options.budgets ?? [])],
    webhooks: [...(options.webhooks ?? [])],
    deliveries: [...(options.deliveries ?? [])],
    sessions: [],
  };
  const versions = new Map<string, AgentInstructionVersion[]>();
  let ids = 0;
  const id = (prefix: string) => `${prefix}-${++ids}`;
  const now = () => new Date().toISOString();

  const agentOf = (ref: unknown) => {
    const agent = mock.agents.find((a) => a.id === ref || a.name === ref);
    if (!agent) throw mockRefusal('agent-key: unknown agent');
    return agent;
  };
  const versionsOf = (agent: ProjectAgent) => {
    if (!versions.has(agent.id)) {
      versions.set(agent.id, [
        { version: agent.instructionVersion ?? 1, instructions: agent.instructions ?? '', current: true, createdAt: now() },
      ]);
    }
    return versions.get(agent.id)!;
  };
  const webhookOf = (ref: unknown) => {
    const w = mock.webhooks.find((x) => x.id === ref);
    if (!w) throw mockRefusal('webhook-invalid: no such webhook');
    return w;
  };
  const delivery = (webhookId: string, event: string, payload: unknown): AgentWebhookDelivery => {
    const d: AgentWebhookDelivery = {
      id: id('delivery'),
      webhookId,
      eventId: `evt_${String(++ids).padStart(24, '0')}`,
      event,
      status: 'delivered',
      attempts: 1,
      lastStatus: 200,
      lastError: null,
      durationMs: 12,
      createdAt: now(),
      deliveredAt: now(),
      nextAttemptAt: null,
      payload,
    };
    mock.deliveries.unshift(d);
    return d;
  };
  const page = <T>(items: T[], limit: unknown, after: unknown) => {
    const start = after ? Number(after) : 0;
    const size = Math.min(100, Math.max(1, Number(limit) || 25));
    const slice = items.slice(start, start + size);
    return { items: slice, nextCursor: start + size < items.length ? String(start + size) : null };
  };

  const own = (field: string, v: Vars): unknown => {
    switch (field) {
      case 'projectAgentUsage':
        return v.fillDays ? fillUsageDays(report) : report;
      case 'projectAgentUsageCsv':
        return usageCsv(report, conversations, String(v.groupBy));
      case 'projectAgentConversationUsage':
        return page(
          conversations.filter(
            (c) =>
              (!v.agentId || c.agentId === v.agentId) &&
              (!v.subject || c.subject === v.subject) &&
              (!v.tag || (() => {
                const [k, val] = String(v.tag).split('=');
                return c.tags?.[k] === val;
              })()),
          ),
          v.limit,
          v.after,
        );
      case 'agentBudgets':
        return mock.budgets;
      case 'setAgentBudget': {
        const b = v.budget as AgentBudgetInput;
        const same = (x: AgentBudget) =>
          x.scope === b.scope &&
          (x.subject ?? null) === (b.subject ?? null) &&
          (x.tagKey ?? null) === (b.tagKey ?? null) &&
          (x.tagValue ?? null) === (b.tagValue ?? null);
        const existing = mock.budgets.find(same);
        const next: AgentBudget = {
          id: existing?.id ?? id('budget'),
          scope: b.scope,
          subject: b.subject ?? null,
          tagKey: b.tagKey ?? null,
          tagValue: b.tagValue ?? null,
          daily: b.daily ?? null,
          monthly: b.monthly ?? null,
          updatedAt: now(),
        };
        mock.budgets = existing ? mock.budgets.map((x) => (x === existing ? next : x)) : [...mock.budgets, next];
        return next;
      }
      case 'deleteAgentBudget': {
        const before = mock.budgets.length;
        mock.budgets = mock.budgets.filter((b) => b.id !== v.id);
        return mock.budgets.length < before;
      }
      case 'agentBudgetStatus': {
        const tags = (v.tags ?? {}) as Record<string, string>;
        const applies = mock.budgets.filter((b) =>
          b.scope === 'tag'
            ? tags[b.tagKey ?? ''] === b.tagValue
            : b.scope === 'subject'
              ? !!v.subject && b.subject === v.subject
              : !!v.subject && !mock.budgets.some((x) => x.scope === 'subject' && x.subject === v.subject),
        );
        const windows = applies.flatMap((b) =>
          (['day', 'month'] as const)
            .map((period) => ({ period, cap: period === 'day' ? b.daily : b.monthly }))
            .filter((w) => w.cap !== null && w.cap !== undefined)
            .map((w) => ({
              scope: b.scope,
              target: b.scope === 'tag' ? `${b.tagKey}=${b.tagValue}` : String(v.subject),
              period: w.period,
              spent: 0,
              reserved: 0,
              cap: Number(w.cap),
              remaining: Number(w.cap),
            })),
        );
        return { currency: report.currency, windows };
      }
      case 'agentWebhooks':
        return mock.webhooks;
      case 'createAgentWebhook': {
        const input = v.webhook as Partial<AgentWebhook>;
        const secret = `whsec_mock${String(++ids).padStart(38, '0')}`;
        const webhook: AgentWebhook = {
          id: id('webhook'),
          name: input.name ?? null,
          url: String(input.url ?? ''),
          events: input.events ?? [],
          agentIds: input.agentIds ?? [],
          includeText: input.includeText ?? false,
          active: input.active ?? true,
          secretPrefix: secret.slice(0, 12),
          failureCount: 0,
          disabledReason: null,
          lastDelivery: null,
          createdAt: now(),
          updatedAt: now(),
        };
        mock.webhooks.push(webhook);
        return { secret, webhook };
      }
      case 'updateAgentWebhook': {
        const w = webhookOf(v.id);
        Object.assign(w, v.webhook, { updatedAt: now() });
        return w;
      }
      case 'rotateAgentWebhookSecret': {
        const w = webhookOf(v.id);
        const secret = `whsec_mock${String(++ids).padStart(38, '0')}`;
        w.secretPrefix = secret.slice(0, 12);
        return { secret, webhook: w };
      }
      case 'deleteAgentWebhook': {
        const before = mock.webhooks.length;
        mock.webhooks = mock.webhooks.filter((w) => w.id !== v.id);
        return mock.webhooks.length < before;
      }
      case 'testAgentWebhook': {
        const w = webhookOf(v.id);
        const d = delivery(w.id, 'webhook.test', { type: 'webhook.test', projectId, data: {} });
        w.lastDelivery = d;
        return d;
      }
      case 'agentWebhookDeliveries':
        return page(
          mock.deliveries.filter((d) => !v.webhookId || d.webhookId === v.webhookId),
          v.limit,
          v.after,
        );
      case 'redeliverAgentWebhook': {
        const d = mock.deliveries.find((x) => x.id === v.deliveryId);
        if (!d) throw mockRefusal('not found: delivery');
        return delivery(String(d.webhookId), String(d.event), d.payload);
      }
      case 'listProjectAgents':
        return mock.agents;
      case 'getProjectAgent':
        return agentOf(v.id);
      case 'projectAgentInstructionVersions':
        return [...versionsOf(agentOf(v.agentId))].reverse();
      case 'restoreProjectAgentInstructions': {
        const agent = agentOf(v.agentId);
        const list = versionsOf(agent);
        const old = list.find((x) => x.version === v.version);
        if (!old) throw mockRefusal(`not found: version ${String(v.version)}`);
        const version = Math.max(...list.map((x) => x.version)) + 1;
        list.forEach((x) => (x.current = false));
        list.push({ version, instructions: old.instructions, note: (v.note as string) ?? null, current: true, createdAt: now() });
        Object.assign(agent, { instructions: old.instructions, instructionVersion: version });
        return agent;
      }
      case 'setProjectAgentExperiment': {
        const agent = agentOf(v.agentId);
        agent.experiment = v.active
          ? { active: true, versionB: Number(v.versionB), split: Number(v.split ?? 50), startedAt: now() }
          : { ...(agent.experiment ?? {}), active: false };
        return agent;
      }
      case 'projectAgentExperiment': {
        const agent = agentOf(v.agentId);
        const e = agent.experiment ?? {};
        return {
          active: !!e.active,
          versionA: agent.instructionVersion ?? 1,
          versionB: e.versionB ?? null,
          split: e.split ?? null,
          startedAt: e.startedAt ?? null,
          arms: [],
        };
      }
      case 'createAgentSession': {
        mock.sessions.push(v);
        const allowed = (v.agents as string[] | undefined)?.length
          ? mock.agents.filter((a) => (v.agents as string[]).some((r) => r === a.id || r === a.name))
          : mock.agents;
        return {
          token: `mock-session:${String(v.subject)}`,
          expiresAt: new Date(Date.now() + Number(v.ttlSeconds ?? 3600) * 1000).toISOString(),
          agents: allowed.map((a) => ({ id: a.id, name: a.name, description: a.description ?? null })),
        };
      }
      default:
        throw mockRefusal(`the mock Lambforge has no answer for ${field}`);
    }
  };
  const handle = (field: string, v: Vars) => {
    const custom = options.answer?.(field, v);
    return custom !== undefined ? custom : own(field, v);
  };

  const lf = new Lambforge({
    apiKey: 'lfk_mock',
    projectId,
    fetch: memoryFetch(handle, mock.calls),
  });
  return Object.assign(lf, { mock });
}

