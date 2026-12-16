export interface Call {
  url: string;
  query: string;
  variables: Record<string, unknown>;
  authorization?: string;
  signal?: AbortSignal;
}

type Answer = { data?: unknown; errors?: unknown[] };

/** A fetch that answers per call; `currentKey` gets `key` unless `answer` handles it. */
export function fakeFetch(
  answer: (call: Call) => Answer | undefined | Promise<Answer | undefined>,
  key: Record<string, unknown> = {
    keyId: 'k1',
    projectId: 'p1',
    role: 'INTEGRATION',
    scopes: ['billing:read'],
    agents: [],
    secret: true,
  },
) {
  const calls: Call[] = [];
  const fetch = async (
    url: string,
    init: { headers: Record<string, string>; body: string; signal: AbortSignal },
  ) => {
    const body = JSON.parse(init.body);
    const call: Call = {
      url,
      query: body.query,
      variables: body.variables,
      authorization: init.headers.authorization,
      signal: init.signal,
    };
    calls.push(call);
    const given = await answer(call);
    // currentKey: the test's answer only when it is about the key (data.currentKey or errors)
    const aboutKey = !!given && (!!given.errors || 'currentKey' in ((given.data ?? {}) as object));
    const result =
      op(call.query) === 'currentKey'
        ? aboutKey ? given : { data: { currentKey: key } }
        : given ?? { data: {} };
    return { status: 200, json: async () => result };
  };
  return { fetch, calls };
}

export const op = (query: string) => query.match(/\{\s*([A-Za-z]+)/)?.[1] ?? '';

/** the calls without the currentKey lookup */
export const work = (calls: Call[]) => calls.filter((c) => op(c.query) !== 'currentKey');
