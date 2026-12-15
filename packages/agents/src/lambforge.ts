import { Observable } from 'rxjs';

import { DOCS } from './documents';
import { LambforgeError } from './errors';
import { DEFAULT_URL, Endpoint, FetchLike, request$ } from './http';
import {
  AgentBudget,
  AgentBudgetInput,
  AgentBudgetStatus,
  AgentEmbedSettings,
  AgentExperimentResult,
  AgentInstructionVersion,
  AgentUsageReport,
  AgentWebhook,
  AgentWebhookDelivery,
  AgentWebhookInput,
  ConversationUsage,
  ConversationUsageOptions,
  CreatedAgentWebhook,
  Page,
  SetExperimentInput,
  UsageCsvOptions,
  WebhookDeliveryOptions,
  AgentSkillInput,
  CreateAgentInput,
  CreateSessionInput,
  EmbeddingOptions,
  EmbeddingsResult,
  KnowledgeCollection,
  KnowledgeCollectionInput,
  KnowledgeHit,
  KnowledgeItem,
  KnowledgeItemInput,
  KnowledgeSyncResult,
  ProjectAgent,
  ProjectSkill,
  SessionToken,
  SkillInput,
  UpdateAgentInput,
  UsageOptions,
} from './types';

/** Only the options given (drops undefined, null and ''). */
const given = (options: object): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(options).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

export interface LambforgeOptions {
  /** a secret agent key (`lfk_...`) - server side only */
  apiKey: string;
  /** the project the key belongs to */
  projectId: string;
  /** default https://api.lambforge.com */
  url?: string;
  fetch?: FetchLike;
}

/**
 * Server side: manage the project's agents, skills and knowledge and mint
 * visitor sessions with a secret agent key. The key needs the scopes it
 * uses (`agents:manage`, `agents:session`, `skills:manage`,
 * `knowledge:manage`, `embeddings:create`, `usage:read`,
 * `budgets:manage`, `webhooks:manage`) - chosen when the key is created
 * in the dashboard.
 */
export class Lambforge {
  private readonly endpoint: Endpoint;
  private readonly apiKey: string;
  readonly projectId: string;

  constructor(options: LambforgeOptions) {
    if (!options?.apiKey?.startsWith('lfk_')) {
      throw new LambforgeError(
        'Lambforge: apiKey must be a secret agent key (lfk_...)',
        'bad-request',
      );
    }
    if (
      typeof (globalThis as { document?: unknown }).document !== 'undefined'
    ) {
      throw new LambforgeError(
        'Lambforge: a secret key must never reach a browser - mint sessions on your server and use AgentClient here',
        'bad-request',
      );
    }
    this.apiKey = options.apiKey;
    this.projectId = options.projectId;
    this.endpoint = { url: options.url ?? DEFAULT_URL, fetch: options.fetch };
  }

  private call$<T>(
    query: string,
    variables: Record<string, unknown>,
    field: string,
  ): Observable<T> {
    return request$<T>(this.endpoint, this.apiKey, query, variables, field);
  }

  readonly agents = {
    list: (): Observable<ProjectAgent[]> =>
      this.call$(DOCS.listAgents, { projectId: this.projectId }, 'listProjectAgents'),
    get: (id: string): Observable<ProjectAgent> =>
      this.call$(DOCS.getAgent, { id }, 'getProjectAgent'),
    create: (input: CreateAgentInput): Observable<ProjectAgent> =>
      this.call$(
        DOCS.createAgent,
        { projectId: this.projectId, payload: input },
        'createProjectAgent',
      ),
    /** a key may change instructions, tools, description and isActive */
    update: (id: string, input: UpdateAgentInput): Observable<ProjectAgent> =>
      this.call$(DOCS.updateAgent, { id, payload: input }, 'updateProjectAgent'),
    delete: (id: string): Observable<boolean> =>
      this.call$(DOCS.deleteAgent, { id }, 'deleteProjectAgent'),
    /** publish / unpublish and the visitor settings */
    embed: (id: string, embed: AgentEmbedSettings): Observable<ProjectAgent> =>
      this.call$(DOCS.updateEmbed, { agentId: id, embed }, 'updateAgentEmbed'),
    /** the agent's skills (replaces the list); `useProjectSkills: false`
        opts out of the project's default skills - needs `skills:manage` */
    setSkills: (
      id: string,
      skills: AgentSkillInput[],
      useProjectSkills?: boolean,
    ): Observable<boolean> =>
      this.call$(
        DOCS.setAgentSkills,
        { agentId: id, skills, ...(useProjectSkills === undefined ? {} : { useProjectSkills }) },
        'setAgentSkills',
      ),
    /** the collections the agent searches (replaces the list) - needs `knowledge:manage` */
    setKnowledge: (id: string, collections: string[]): Observable<boolean> =>
      this.call$(DOCS.setAgentKnowledge, { agentId: id, collections }, 'setAgentKnowledge'),
    /** the saved instruction versions (the last 20 + any an experiment uses), newest first */
    versions: (id: string): Observable<AgentInstructionVersion[]> =>
      this.call$(DOCS.instructionVersions, { agentId: id }, 'projectAgentInstructionVersions'),
    /** make an earlier version current again (saved as a new version) */
    restore: (id: string, version: number, note?: string): Observable<ProjectAgent> =>
      this.call$(
        DOCS.restoreInstructions,
        given({ agentId: id, version, note }),
        'restoreProjectAgentInstructions',
      ),
    /** the A/B test's results per version (default the last 30 days) */
    experiment: (id: string, days?: number): Observable<AgentExperimentResult> =>
      this.call$(DOCS.experiment, given({ agentId: id, days }), 'projectAgentExperiment'),
    /** start (`active: true, versionB, split`) or stop (`active: false`) an A/B test */
    setExperiment: (id: string, input: SetExperimentInput): Observable<ProjectAgent> =>
      this.call$(
        DOCS.setExperiment,
        given({ agentId: id, active: input.active, versionB: input.versionB, split: input.split }),
        'setProjectAgentExperiment',
      ),
  };

  /** Project skills - the key needs `skills:manage`. */
  readonly skills = {
    list: (): Observable<ProjectSkill[]> =>
      this.call$(DOCS.skills, { projectId: this.projectId }, 'projectSkills'),
    get: (id: string): Observable<ProjectSkill> =>
      this.call$(DOCS.skill, { id }, 'projectSkill'),
    versions: (id: string): Observable<ProjectSkill[]> =>
      this.call$(DOCS.skillVersions, { id }, 'projectSkillVersions'),
    create: (skill: SkillInput): Observable<ProjectSkill> =>
      this.call$(DOCS.createSkill, { projectId: this.projectId, skill }, 'createProjectSkill'),
    /** saves a new version (the old one stays in `versions`) */
    update: (id: string, skill: SkillInput): Observable<ProjectSkill> =>
      this.call$(DOCS.updateSkill, { id, skill }, 'updateProjectSkill'),
    restore: (id: string, version: number): Observable<ProjectSkill> =>
      this.call$(DOCS.restoreSkill, { id, version }, 'restoreProjectSkillVersion'),
    delete: (id: string): Observable<boolean> =>
      this.call$(DOCS.deleteSkill, { id }, 'deleteProjectSkill'),
  };

  /**
   * Knowledge collections: named sets of facts agents and skills search
   * (read-only for the agent). The key needs `knowledge:manage`. Adding
   * or changing items costs embeddings on the project.
   */
  readonly knowledge = {
    collections: (): Observable<KnowledgeCollection[]> =>
      this.call$(DOCS.collections, { projectId: this.projectId }, 'knowledgeCollections'),
    createCollection: (collection: KnowledgeCollectionInput): Observable<KnowledgeCollection> =>
      this.call$(
        DOCS.createCollection,
        { projectId: this.projectId, collection },
        'createKnowledgeCollection',
      ),
    /** title and description only - the name never changes */
    updateCollection: (name: string, collection: KnowledgeCollectionInput): Observable<boolean> =>
      this.call$(
        DOCS.updateCollection,
        { projectId: this.projectId, name, collection },
        'updateKnowledgeCollection',
      ),
    /** removes its items and detaches it from every agent and skill */
    deleteCollection: (name: string): Observable<boolean> =>
      this.call$(
        DOCS.deleteCollection,
        { projectId: this.projectId, name },
        'deleteKnowledgeCollection',
      ),
    items: (collection: string): Observable<KnowledgeItem[]> =>
      this.call$(DOCS.items, { projectId: this.projectId, collection }, 'knowledgeItems'),
    /** up to 100 items a call; returns the new ids */
    add: (collection: string, items: KnowledgeItemInput[]): Observable<string[]> =>
      this.call$(
        DOCS.addItems,
        { projectId: this.projectId, collection, items },
        'addKnowledgeItems',
      ),
    /**
     * Make the collection hold exactly `items` (up to 500), matched by
     * title: new ones added, changed texts re-embedded, the same texts
     * left alone. `prune: false` keeps items that are not in the list.
     */
    sync: (
      collection: string,
      items: KnowledgeItemInput[],
      options: { prune?: boolean } = {},
    ): Observable<KnowledgeSyncResult> =>
      this.call$(
        DOCS.syncItems,
        {
          projectId: this.projectId,
          collection,
          items,
          ...(options.prune === undefined ? {} : { prune: options.prune }),
        },
        'syncKnowledgeItems',
      ),
    updateItem: (id: string, item: Partial<KnowledgeItemInput>): Observable<boolean> =>
      this.call$(DOCS.updateItem, { projectId: this.projectId, id, item }, 'updateKnowledgeItem'),
    deleteItem: (id: string): Observable<boolean> =>
      this.call$(DOCS.deleteItem, { projectId: this.projectId, id }, 'deleteKnowledgeItem'),
    /** what an agent with these collections would find */
    search: (query: string, collections: string[], limit?: number): Observable<KnowledgeHit[]> =>
      this.call$(
        DOCS.search,
        { projectId: this.projectId, query, collections, ...(limit ? { limit } : {}) },
        'searchKnowledge',
      ),
  };

  /**
   * Vectors for your own vector store (e.g. a FalkorDB plugin in your
   * project): Lambforge's embedding service, billed as the project's AI
   * usage. The key needs `embeddings:create`, and the project's plan the
   * Embeddings API. Store `model` with the vectors and pass it again: the
   * default never changes, but vectors of different models never match.
   * At most 100 texts a call, 8 KB each.
   */
  readonly embeddings = {
    create: (texts: string[], options: EmbeddingOptions = {}): Observable<EmbeddingsResult> =>
      this.call$(
        DOCS.createEmbeddings,
        {
          projectId: this.projectId,
          input: texts,
          ...(options.kind ? { kind: options.kind } : {}),
          ...(options.model ? { model: options.model } : {}),
          ...(options.dimensions ? { dimensions: options.dimensions } : {}),
          ...(options.instruction ? { instruction: options.instruction } : {}),
        },
        'createEmbeddings',
      ),
  };

  /**
   * What the agents cost you so far, for your own statistics: tokens,
   * money (`costAmount`, in `currency`), conversations and model calls per
   * day, agent, model and visitor. The key needs `usage:read`; a key
   * limited to some agents passes `agentId`. Default the last 30 UTC days.
   */
  readonly usage = {
    get: (options: UsageOptions = {}): Observable<AgentUsageReport> =>
      this.call$(
        DOCS.usage,
        { projectId: this.projectId, ...given(options) },
        'projectAgentUsage',
      ),
    /**
     * The same numbers as CSV (header row + one row per group): columns
     * group, conversations, requests, promptTokens, completionTokens,
     * cachedTokens, totalTokens, costAmount, listCostAmount, currency.
     */
    csv: (options: UsageCsvOptions): Observable<string> =>
      this.call$(
        DOCS.usageCsv,
        { projectId: this.projectId, ...given(options) },
        'projectAgentUsageCsv',
      ),
    /** What each conversation cost, newest first (pass `nextCursor` as `after`). */
    conversations: (options: ConversationUsageOptions = {}): Observable<Page<ConversationUsage>> =>
      this.call$(
        DOCS.conversationUsage,
        { projectId: this.projectId, ...given(options) },
        'projectAgentConversationUsage',
      ),
  };

  /**
   * Customer budgets (list price, the project's currency): per visitor
   * (`subject`), a default for every visitor, or per session tag (shared,
   * e.g. a school). A run over budget is refused with `budget-reached`.
   * Reads need `usage:read` or `budgets:manage`; writes `budgets:manage`.
   */
  readonly budgets = {
    list: (): Observable<AgentBudget[]> =>
      this.call$(DOCS.budgets, { projectId: this.projectId }, 'agentBudgets'),
    /** create or replace the budget of that scope + target */
    set: (budget: AgentBudgetInput): Observable<AgentBudget> =>
      this.call$(DOCS.setBudget, { projectId: this.projectId, budget }, 'setAgentBudget'),
    delete: (id: string): Observable<boolean> =>
      this.call$(DOCS.deleteBudget, { projectId: this.projectId, id }, 'deleteAgentBudget'),
    /** the budget windows that apply to a visitor and / or tags, with what is left */
    status: (
      options: { subject?: string; tags?: Record<string, string> } = {},
    ): Observable<AgentBudgetStatus> =>
      this.call$(
        DOCS.budgetStatus,
        { projectId: this.projectId, ...given(options) },
        'agentBudgetStatus',
      ),
  };

  /**
   * Webhooks: Lambforge POSTs signed events (answer.finished, answer.failed,
   * conversation.started, spend / budget warnings) to your https endpoint;
   * check them with `verifyWebhook` from `@lambforge/agents/node`. The key
   * needs `webhooks:manage`. At most 10 per project.
   */
  readonly webhooks = {
    list: (): Observable<AgentWebhook[]> =>
      this.call$(DOCS.webhooks, { projectId: this.projectId }, 'agentWebhooks'),
    /** the `secret` is shown only in this answer - store it */
    create: (webhook: AgentWebhookInput): Observable<CreatedAgentWebhook> =>
      this.call$(DOCS.createWebhook, { projectId: this.projectId, webhook }, 'createAgentWebhook'),
    update: (id: string, webhook: AgentWebhookInput): Observable<AgentWebhook> =>
      this.call$(
        DOCS.updateWebhook,
        { projectId: this.projectId, id, webhook },
        'updateAgentWebhook',
      ),
    delete: (id: string): Observable<boolean> =>
      this.call$(DOCS.deleteWebhook, { projectId: this.projectId, id }, 'deleteAgentWebhook'),
    /** a new secret (shown once); the old one stops at once */
    rotate: (id: string): Observable<CreatedAgentWebhook> =>
      this.call$(
        DOCS.rotateWebhook,
        { projectId: this.projectId, id },
        'rotateAgentWebhookSecret',
      ),
    /** sends a `webhook.test` event; emits its delivery */
    test: (id: string): Observable<AgentWebhookDelivery> =>
      this.call$(DOCS.testWebhook, { projectId: this.projectId, id }, 'testAgentWebhook'),
    /** recent deliveries (kept 30 days), newest first */
    deliveries: (options: WebhookDeliveryOptions = {}): Observable<Page<AgentWebhookDelivery>> =>
      this.call$(
        DOCS.webhookDeliveries,
        { projectId: this.projectId, ...given(options) },
        'agentWebhookDeliveries',
      ),
    /** send a delivery again (same event id) */
    redeliver: (deliveryId: string): Observable<AgentWebhookDelivery> =>
      this.call$(
        DOCS.redeliverWebhook,
        { projectId: this.projectId, deliveryId },
        'redeliverAgentWebhook',
      ),
  };

  readonly sessions = {
    /**
     * A session for one of your users - hand `token` to the browser.
     * `tags` group its usage and budgets; `options` narrow the agent.
     */
    create: (input: CreateSessionInput): Observable<SessionToken> =>
      this.call$(DOCS.createSession, { ...input }, 'createAgentSession'),
  };
}
