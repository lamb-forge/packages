import { Observable } from 'rxjs';

import { DOCS } from './documents';
import { LambforgeError } from './errors';
import { DEFAULT_URL, Endpoint, FetchLike, request$ } from './http';
import {
  AgentEmbedSettings,
  CreateAgentInput,
  CreateSessionInput,
  ProjectAgent,
  SessionToken,
  UpdateAgentInput,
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
 * Server side: manage the project's agents and mint visitor sessions with a
 * secret agent key. The key needs the scopes it uses (`agents:manage`,
 * `agents:session`) - the dashboard sets them.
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
  };

  readonly sessions = {
    /** A session for one of your users - hand `token` to the browser. */
    create: (input: CreateSessionInput): Observable<SessionToken> =>
      this.call$(DOCS.createSession, { ...input }, 'createAgentSession'),
  };
}
