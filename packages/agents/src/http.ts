import { Observable } from 'rxjs';

import { errorFromGraphQL, LambforgeError } from './errors';

export type FetchLike = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface Endpoint {
  /** `https://api.lambforge.com` (GraphQL at /graphql, WebSocket at /subscriptions) */
  url: string;
  fetch?: FetchLike;
}

export const DEFAULT_URL = 'https://api.lambforge.com';

export const graphqlUrl = (url: string) =>
  `${url.replace(/\/+$/, '')}/graphql`;

export const subscriptionsUrl = (url: string) =>
  `${url.replace(/\/+$/, '').replace(/^http/, 'ws')}/subscriptions`;

/**
 * One GraphQL operation over HTTP. `token` goes RAW in `authorization`
 * (an `lfk_` / `lfp_` key or a session token - never `Bearer `). Emits the
 * value of `field`; cancelling aborts the request.
 */
export function request$<T>(
  endpoint: Endpoint,
  token: string | null,
  query: string,
  variables: Record<string, unknown>,
  field: string,
): Observable<T> {
  return new Observable<T>((subscriber) => {
    const controller = new AbortController();
    const fetchImpl = (endpoint.fetch ?? (globalThis.fetch as never)) as FetchLike;
    if (!fetchImpl) {
      subscriber.error(new LambforgeError('No fetch available', 'network'));
      return undefined;
    }
    fetchImpl(graphqlUrl(endpoint.url), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: token } : {}),
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    })
      .then(async (res) => {
        let body: { data?: Record<string, unknown>; errors?: never[] };
        try {
          body = (await res.json()) as typeof body;
        } catch {
          throw new LambforgeError(
            `Lambforge answered ${res.status}`,
            res.status === 401 ? 'unauthorized' : 'network',
            res.status,
          );
        }
        if (body.errors?.length) throw errorFromGraphQL(body.errors, res.status);
        if (!body.data || !(field in body.data)) {
          throw new LambforgeError(
            `Lambforge answered ${res.status} without ${field}`,
            'network',
            res.status,
          );
        }
        subscriber.next(body.data[field] as T);
        subscriber.complete();
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        subscriber.error(
          e instanceof LambforgeError
            ? e
            : new LambforgeError(String(e?.message ?? e), 'network'),
        );
      });
    return () => controller.abort();
  });
}
