import { Observable, throwError } from 'rxjs';
import { map, shareReplay, switchMap } from 'rxjs/operators';

import { KEY_DOCS } from './documents';
import { sdkError } from './errors';
import { DEFAULT_URL, Endpoint, FetchLike, request$ } from './http';
import { KeyInfo } from './types';

export interface LambforgeOptions {
  /** a project API key (`lfk_...`, Project -> API keys) - server side only */
  apiKey: string;
  /**
   * Optional: the key knows its project. When given it is checked against
   * the key once (a mismatch fails every project call with `wrong-project`).
   */
  projectId?: string;
  /** default https://api.lambforge.com */
  url?: string;
  /** default the global fetch */
  fetch?: FetchLike;
}

/** Only the options given (drops undefined, null and ''). */
export const given = (options: object | undefined): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(options ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  );

/**
 * The connection every module uses: one key, one endpoint, the key's
 * project resolved once (`currentKey`) and shared by all calls. Modules
 * (`BillingApi`, `AiApi`, ...) take it in their constructor, so a server
 * that needs only one module can import just that subpath.
 */
export class LambforgeClient {
  /** #private: never enumerable, never printed by console.log / JSON */
  readonly #apiKey: string;
  readonly #endpoint: Endpoint;
  readonly #key$: Observable<KeyInfo>;
  readonly #projectId$: Observable<string>;

  constructor(options: LambforgeOptions) {
    const apiKey = options?.apiKey;
    if (typeof apiKey !== 'string' || !apiKey) {
      throw sdkError('Lambforge: apiKey is missing (an lfk_ API key)', 'bad-request');
    }
    if (apiKey.startsWith('lfp_')) {
      throw sdkError(
        'Lambforge: a publishable key (lfp_) is for browsers - use a secret API key (lfk_) on your server',
        'wrong-key-kind',
      );
    }
    if (!apiKey.startsWith('lfk_')) {
      throw sdkError('Lambforge: apiKey must be a secret API key (lfk_...)', 'bad-request');
    }
    if (typeof (globalThis as { document?: unknown }).document !== 'undefined') {
      throw sdkError(
        'Lambforge: a secret key must never reach a browser - call Lambforge from your server and use @lambforge/agents AgentClient with a session token in the browser',
        'wrong-key-kind',
      );
    }
    this.#apiKey = apiKey;
    this.#endpoint = { url: options.url ?? DEFAULT_URL, fetch: options.fetch };
    // one request per client; the answer completes, so the replay holds no
    // subscription open. A failed lookup is not cached: the next call retries.
    this.#key$ = this.call$<KeyInfo>(KEY_DOCS.currentKey, {}, 'currentKey').pipe(
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    const wanted = options.projectId;
    this.#projectId$ = this.#key$.pipe(
      map((key) => {
        if (wanted && wanted !== key.projectId) {
          throw sdkError(
            `key: this key belongs to another project (projectId ${wanted} was given)`,
            'wrong-project',
          );
        }
        return key.projectId;
      }),
    );
  }

  /** The API key: its project, role, scopes and agents (asked once, cached). */
  key(): Observable<KeyInfo> {
    return this.#key$;
  }

  /** The key's project (checked against the projectId option). */
  projectId(): Observable<string> {
    return this.#projectId$;
  }

  /** One GraphQL operation; emits the value of `field`. */
  call$<T>(query: string, variables: Record<string, unknown>, field: string): Observable<T> {
    return request$<T>(this.#endpoint, this.#apiKey, query, variables, field);
  }

  /** One operation on the key's project (`projectId` added to the variables). */
  project$<T>(query: string, variables: Record<string, unknown>, field: string): Observable<T> {
    return this.#projectId$.pipe(
      switchMap((projectId) => this.call$<T>(query, { projectId, ...variables }, field)),
    );
  }

  /** an argument problem found before calling (no request is sent) */
  refuse<T>(message: string): Observable<T> {
    return throwError(() => sdkError(message, 'bad-request'));
  }

  /** what console.log / util.inspect shows - never the key */
  toJSON() {
    return { url: this.#endpoint.url };
  }

  [Symbol.for('nodejs.util.inspect.custom')]() {
    return `LambforgeClient { url: '${this.#endpoint.url}' }`;
  }
}
