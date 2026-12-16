import { DEFAULT_URL, FetchLike } from '@lambforge/agents';
import { defer, from, Observable, throwError } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';

import { errorFromGraphQL, LambforgeError, sdkError } from './errors';

export { DEFAULT_URL, FetchLike };

export interface Endpoint {
  /** `https://api.lambforge.com` (GraphQL at /graphql) */
  url: string;
  fetch?: FetchLike;
}

export const graphqlUrl = (url: string) => `${url.replace(/\/+$/, '')}/graphql`;

type GraphQLBody = { data?: Record<string, unknown>; errors?: never[] };

/**
 * One GraphQL operation over HTTP with `Authorization: Bearer <key>`
 * (plan 68 A). Emits the value of `field`; unsubscribing aborts the
 * request. The key is never part of an error or a log line.
 */
export function request$<T>(
  endpoint: Endpoint,
  apiKey: string,
  query: string,
  variables: Record<string, unknown>,
  field: string,
): Observable<T> {
  return defer(() => {
    const fetchImpl = (endpoint.fetch ?? (globalThis.fetch as never)) as FetchLike | undefined;
    if (!fetchImpl) {
      return throwError(() => sdkError('No fetch available - pass the fetch option', 'network'));
    }
    const controller = new AbortController();
    return from(
      fetchImpl(graphqlUrl(endpoint.url), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      }),
    ).pipe(
      switchMap((res) =>
        from(res.json()).pipe(
          catchError(() =>
            throwError(() =>
              sdkError(
                `Lambforge answered ${res.status}`,
                res.status === 401 ? 'unauthorized' : 'network',
                res.status,
              ),
            ),
          ),
          map((body) => {
            const b = body as GraphQLBody;
            if (b?.errors?.length) throw errorFromGraphQL(b.errors, res.status);
            if (!b?.data || !(field in b.data)) {
              throw sdkError(`Lambforge answered ${res.status} without ${field}`, 'network', res.status);
            }
            return b.data[field] as T;
          }),
        ),
      ),
      catchError((e) =>
        throwError(() =>
          e instanceof LambforgeError ? e : sdkError(String(e?.message ?? e), 'network'),
        ),
      ),
      // unsubscribe before the answer = abort the request (harmless after it)
      finalize(() => controller.abort()),
    );
  });
}
