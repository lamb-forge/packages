/**
 * `@lambforge/sdk/agents`: the server half of embedded agents with an API
 * key - list the agents, mint a short-lived visitor session (hand its
 * `token` to the browser's `AgentClient`), embeddings for your own vector
 * store. Arguments, results and wire operations (`createAgentSession`,
 * `createEmbeddings`, `listProjectAgents`) are those of `@lambforge/agents`.
 * Scopes: `agents:session`, `embeddings:create`, `agents:manage` (list).
 */
import { Observable } from 'rxjs';

import { LambforgeClient } from './client';
import { AGENT_DOCS } from './documents';
import {
  CreateSessionInput,
  EmbeddingOptions,
  EmbeddingsResult,
  ProjectAgent,
  SessionToken,
} from './types';

export { LambforgeClient, LambforgeOptions } from './client';
export type {
  AgentSessionOptions,
  CreateSessionInput,
  EmbedAgent,
  EmbeddingOptions,
  EmbeddingsResult,
  ProjectAgent,
  SessionToken,
} from './types';

/** `lf.agents.sessions` (and `lf.sessions`) */
export interface SessionsApi {
  /**
   * A session for one of your users - hand `token` to the browser. A key
   * limited to some agents may only name those. No project lookup: the
   * session's project is the key's.
   */
  create(input: CreateSessionInput): Observable<SessionToken>;
}

/** `lf.agents.embeddings` (and `lf.embeddings`) */
export interface EmbeddingsApi {
  /**
   * Vectors for your own vector store, billed as the project's AI usage.
   * At most 100 texts a call, 8 KB each. Store `model` with the vectors.
   */
  create(texts: string[], options?: EmbeddingOptions): Observable<EmbeddingsResult>;
}

export class AgentsApi {
  readonly sessions: SessionsApi;
  readonly embeddings: EmbeddingsApi;

  constructor(private readonly client: LambforgeClient) {
    this.sessions = {
      create: (input) => client.call$(AGENT_DOCS.createSession, { ...input }, 'createAgentSession'),
    };
    this.embeddings = {
      create: (texts, options = {}) =>
        client.project$(
          AGENT_DOCS.createEmbeddings,
          {
            input: texts,
            ...(options.kind ? { kind: options.kind } : {}),
            ...(options.model ? { model: options.model } : {}),
            ...(options.dimensions ? { dimensions: options.dimensions } : {}),
            ...(options.instruction ? { instruction: options.instruction } : {}),
          },
          'createEmbeddings',
        ),
    };
  }

  /** the project's agents (the ones the key may use) */
  list(): Observable<ProjectAgent[]> {
    return this.client.project$(AGENT_DOCS.listAgents, {}, 'listProjectAgents');
  }
}
