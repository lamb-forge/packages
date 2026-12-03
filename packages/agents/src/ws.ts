import { Observable } from 'rxjs';

import { errorFromGraphQL, LambforgeError } from './errors';

/** The part of a WebSocket this package uses (browser `WebSocket`, Node 22+, or `ws`). */
export interface WebSocketLike {
  readonly protocol: string;
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export type WebSocketConstructor = new (
  url: string,
  protocols: string[],
) => WebSocketLike;

/**
 * Both protocols are offered and the client follows the server's choice
 * (Lambforge plan 53 moves the platform from the legacy `graphql-ws`
 * protocol of subscriptions-transport-ws to `graphql-transport-ws` of the
 * graphql-ws package). The legacy one goes FIRST: a legacy server takes
 * the first offered protocol and closes with 1002 when it is not
 * `graphql-ws` (seen on api.lambforge.com 2026-12-03); a graphql-ws server
 * picks `graphql-transport-ws` wherever it is in the list.
 */
export const WS_PROTOCOLS = ['graphql-ws', 'graphql-transport-ws'];

export interface SubscribeOptions {
  url: string;
  WebSocket: WebSocketConstructor;
  connectionParams: Record<string, unknown>;
  query: string;
  variables: Record<string, unknown>;
  field: string;
  /** called once the subscription is registered (catch up after this) */
  onStarted?: () => void;
}

/**
 * One subscription on its own socket. Emits `data[field]` per event;
 * errors with a LambforgeError (code `network` when the socket drops);
 * completes when the server completes. Unsubscribe stops and closes.
 */
export function subscription$<T>(o: SubscribeOptions): Observable<T> {
  return new Observable<T>((subscriber) => {
    const id = '1';
    let done = false;
    const ws = new o.WebSocket(o.url, WS_PROTOCOLS);
    const modern = () => ws.protocol === 'graphql-transport-ws';
    const send = (msg: Record<string, unknown>) => {
      if (ws.readyState === 1) ws.send(JSON.stringify(msg));
    };
    const fail = (e: LambforgeError) => {
      if (done) return;
      done = true;
      subscriber.error(e);
      try {
        ws.close(1000);
      } catch {
        /* already closed */
      }
    };

    ws.onopen = () =>
      send({ type: 'connection_init', payload: o.connectionParams });
    ws.onmessage = (ev) => {
      let msg: { type?: string; id?: string; payload?: unknown };
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case 'connection_ack':
          send({
            id,
            type: modern() ? 'subscribe' : 'start',
            payload: { query: o.query, variables: o.variables },
          });
          o.onStarted?.();
          return;
        case 'ping':
          send({ type: 'pong' });
          return;
        case 'next':
        case 'data': {
          const payload = msg.payload as {
            data?: Record<string, unknown>;
            errors?: never[];
          };
          if (payload?.errors?.length) {
            fail(errorFromGraphQL(payload.errors));
            return;
          }
          if (payload?.data) subscriber.next(payload.data[o.field] as T);
          return;
        }
        case 'error':
          fail(
            errorFromGraphQL(
              (Array.isArray(msg.payload)
                ? msg.payload
                : [msg.payload]) as never[],
            ),
          );
          return;
        case 'connection_error':
          fail(
            new LambforgeError(
              String(
                (msg.payload as { message?: string })?.message ??
                  'connection refused',
              ),
              'unauthorized',
            ),
          );
          return;
        case 'complete':
          if (done) return;
          done = true;
          subscriber.complete();
          ws.close(1000);
          return;
        default:
          return; // ka, pong
      }
    };
    ws.onclose = (ev) => {
      if (done) return;
      const unauthorized = ev?.code === 4401 || ev?.code === 4403;
      fail(
        new LambforgeError(
          `connection closed${ev?.code ? ` (${ev.code}${ev.reason ? ` ${ev.reason}` : ''})` : ''}`,
          unauthorized ? 'unauthorized' : 'network',
        ),
      );
    };
    ws.onerror = () => undefined; // onclose follows with the reason

    return () => {
      if (!done) {
        done = true;
        send({ id, type: modern() ? 'complete' : 'stop' });
      }
      ws.onmessage = ws.onclose = ws.onerror = ws.onopen = null;
      try {
        ws.close(1000);
      } catch {
        /* never opened */
      }
    };
  });
}
