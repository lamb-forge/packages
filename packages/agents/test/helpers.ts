import { WebSocketLike } from '../src/ws';

export interface Call {
  query: string;
  variables: Record<string, unknown>;
  authorization?: string;
}

/** A fetch that answers by operation field name. */
export function fakeFetch(
  answer: (call: Call) => { data?: unknown; errors?: unknown[] } | Promise<{ data?: unknown; errors?: unknown[] }>,
) {
  const calls: Call[] = [];
  const fetch = async (
    _url: string,
    init: { headers: Record<string, string>; body: string },
  ) => {
    const body = JSON.parse(init.body);
    const call = {
      query: body.query,
      variables: body.variables,
      authorization: init.headers.authorization,
    };
    calls.push(call);
    const result = await answer(call);
    return { status: 200, json: async () => result };
  };
  return { fetch, calls };
}

export const op = (query: string) =>
  query.match(/\{\s*([A-Za-z]+)/)?.[1] ?? '';

/** A WebSocket double; the test plays the server. */
export class FakeSocket implements WebSocketLike {
  static all: FakeSocket[] = [];
  static serverProtocol = 'graphql-ws';
  protocol = '';
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  onopen: WebSocketLike['onopen'] = null;
  onmessage: WebSocketLike['onmessage'] = null;
  onclose: WebSocketLike['onclose'] = null;
  onerror: WebSocketLike['onerror'] = null;
  closed = false;
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    FakeSocket.all.push(this);
    queueMicrotask(() => {
      this.protocol = FakeSocket.serverProtocol;
      this.readyState = 1;
      this.onopen?.({});
    });
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  server(msg: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
