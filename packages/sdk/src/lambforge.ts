import { Observable } from 'rxjs';

import { AgentsApi, EmbeddingsApi, SessionsApi } from './agents';
import { AiApi } from './ai';
import { AuthUsersApi } from './auth-users';
import { BillingApi } from './billing';
import { LambforgeClient, LambforgeOptions } from './client';
import { StorageApi } from './storage-api';
import { KeyInfo } from './types';
import { WebhooksApi } from './webhooks';

/**
 * Lambforge from your server with ONE project API key (`lfk_...`, Project ->
 * API keys): `billing`, `ai`, `webhooks`, `agents`, `auth`, `storage`. The key knows its
 * project; it is looked up once (`lf.key()`) and shared by every call.
 * Each module needs its scope on the key (`billing:read`, `usage:read`,
 * `budgets:manage`, `webhooks:manage`, `agents:session`,
 * `embeddings:create`, `agents:manage`, `auth:users`, `storage:read`, `storage:write`,
 * `storage:delete`). Every method returns a cold RxJS
 * Observable - nothing is sent until you subscribe.
 */
export class Lambforge {
  readonly #client: LambforgeClient;
  readonly billing: BillingApi;
  readonly ai: AiApi;
  readonly webhooks: WebhooksApi;
  /** Lambforge Auth: the project's own people (scope `auth:users`) */
  readonly auth: AuthUsersApi;
  /** Storage: the project's files (scopes `storage:*`) */
  readonly storage: StorageApi;
  readonly agents: AgentsApi;
  /** = `agents.sessions` - the `@lambforge/agents` spelling (`lf.sessions.create`) */
  readonly sessions: SessionsApi;
  /** = `agents.embeddings` - the `@lambforge/agents` spelling (`lf.embeddings.create`) */
  readonly embeddings: EmbeddingsApi;

  constructor(options: LambforgeOptions) {
    this.#client = new LambforgeClient(options);
    this.billing = new BillingApi(this.#client);
    this.ai = new AiApi(this.#client);
    this.webhooks = new WebhooksApi(this.#client);
    this.auth = new AuthUsersApi(this.#client);
    this.storage = new StorageApi(this.#client);
    this.agents = new AgentsApi(this.#client);
    this.sessions = this.agents.sessions;
    this.embeddings = this.agents.embeddings;
  }

  /** The API key: project, role, scopes, agents limit (asked once, cached). */
  key(): Observable<KeyInfo> {
    return this.#client.key();
  }

  /** The key's project id (checked against the projectId option when given). */
  projectId(): Observable<string> {
    return this.#client.projectId();
  }

  toJSON() {
    return this.#client.toJSON();
  }

  [Symbol.for('nodejs.util.inspect.custom')]() {
    return `Lambforge { url: '${this.#client.toJSON().url}' }`;
  }
}
