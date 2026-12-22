import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { firstValueFrom } from 'rxjs';

import { connectionProblem, McpConnectionsApi, McpConnectionsError } from '../src/mcp-connections';

describe('mcp-connections', () => {
  it('maps platform codes to problems', () => {
    assert.equal(connectionProblem('mcp-wrong-account: x'), 'wrong-account');
    assert.equal(connectionProblem('mcp-two-step-required: enrol a second factor'), 'two-step');
    assert.equal(connectionProblem('something else'), null);
    assert.equal(new McpConnectionsError('mcp-fresh-sign-in-required').problem, 'fresh-sign-in');
  });
  it('sends the token as an argument, never as a header', async () => {
    let sent: { headers: Record<string, string>; body: { variables: Record<string, unknown> } } | undefined;
    const fakeFetch = (async (_: string, init: RequestInit) => {
      sent = { headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ data: { myMcpConnections: [] } }));
    }) as typeof fetch;
    const api = new McpConnectionsApi({ projectId: 'p1', lambda: 'mcp', token: () => 'tok', fetch: fakeFetch });
    assert.deepEqual(await firstValueFrom(api.list()), []);
    assert.equal(sent?.body.variables.idToken, 'tok');
    assert.equal(sent?.body.variables.projectId, 'p1');
    assert.equal(Object.keys(sent?.headers ?? {}).some((h) => h.toLowerCase() === 'authorization'), false);
  });
  it('a refusal becomes McpConnectionsError with its problem', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ errors: [{ message: 'mcp-request-closed' }] }))) as unknown as typeof fetch;
    const api = new McpConnectionsApi({ projectId: 'p1', lambda: 'mcp', token: () => Promise.resolve('tok'), fetch: fakeFetch });
    await assert.rejects(firstValueFrom(api.deny('r1')), (e: McpConnectionsError) => e.problem === 'request-closed');
  });
  it('McpConnectionsApi reads the answer before the request ends (no abort on completion)', async () => {
    const f = (async (_url: string, init: RequestInit) => {
      const signal = init.signal as AbortSignal;
      return {
        status: 200,
        text: () =>
          new Promise<string>((resolve, reject) =>
            setTimeout(() => (signal?.aborted ? reject(new Error('The user aborted a request.')) : resolve('{"data":{"myMcpConnections":[]}}')), 5),
          ),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    const api = new McpConnectionsApi({ projectId: 'p', lambda: 'mcp', token: () => 't', fetch: f });
    assert.deepEqual(await firstValueFrom(api.list()), []);
  });
  it('McpConnectionsApi: network, non-JSON and empty answers are McpConnectionsError unavailable; signed out = invalid-token', async () => {
    const api = (f: typeof fetch, token: string | null = 't') =>
      new McpConnectionsApi({ projectId: 'p', lambda: 'mcp', token: () => token, fetch: f });
    const cases: Array<[typeof fetch, string | null, string]> = [
      [(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch, 't', 'unavailable'],
      [(async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch, 't', 'unavailable'],
      [(async () => new Response('{"data":null}')) as unknown as typeof fetch, 't', 'unavailable'],
      [(async () => new Response('{"errors":[{"message":"mcp-token-limit: 20"}]}')) as unknown as typeof fetch, 't', 'limit'],
      [(async () => new Response('{}')) as unknown as typeof fetch, null, 'invalid-token'],
    ];
    for (const [f, token, problem] of cases) {
      await assert.rejects(firstValueFrom(api(f, token).list()), (e: McpConnectionsError) => {
        assert.ok(e instanceof McpConnectionsError, `${problem}: ${e?.constructor?.name} ${(e as Error)?.message}`);
        assert.equal(e.problem, problem);
        return true;
      });
    }
  });
});
