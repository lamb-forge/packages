import { Observable } from 'rxjs';

import { DOCS } from './documents';
import { LambforgeError } from './errors';
import { DEFAULT_URL, Endpoint, FetchLike, request$ } from './http';
import {
  AgentEmbedSettings,
  AgentUsageReport,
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
 * `knowledge:manage`, `embeddings:create`, `usage:read`) - chosen when the key is created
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
        {
          projectId: this.projectId,
          ...Object.fromEntries(
            Object.entries(options).filter(([, v]) => v !== undefined && v !== null && v !== ''),
          ),
        },
        'projectAgentUsage',
      ),
  };

  readonly sessions = {
    /** A session for one of your users - hand `token` to the browser. */
    create: (input: CreateSessionInput): Observable<SessionToken> =>
      this.call$(DOCS.createSession, { ...input }, 'createAgentSession'),
  };
}
