import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { firstValueFrom, lastValueFrom, toArray, take } from 'rxjs';

import { AgentClient, Lambforge, LambforgeError } from '../src';
import { errorFromGraphQL } from '../src/errors';
import { verifyAgentAssertion } from '../src/node';
import { fakeFetch, FakeSocket, op, tick } from './helpers';

const ev = (seq: number, type: string, runId = 'r1', data: unknown = {}) => ({
  conversationId: 'c1',
  seq,
  type,
  runId,
  data,
});

describe('errors', () => {
  it('server prefixes become codes; auth refusals are unauthorized', () => {
    assert.equal(errorFromGraphQL([{ message: 'cap-reached: the project limit' }]).code, 'cap-reached');
    assert.equal(errorFromGraphQL([{ message: 'session-expired' }]).code, 'session-expired');
    assert.equal(errorFromGraphQL([{ message: 'You are not authorized' }]).code, 'unauthorized');
    assert.equal(errorFromGraphQL([{ message: 'agent-key: this key lacks the scope x' }]).code, 'scope-missing');
    assert.equal(errorFromGraphQL([{ message: 'agent-key: a revoked key cannot change' }]).code, 'bad-request');
  });
});

describe('Lambforge (server, secret key)', () => {
  it('refuses anything but a secret key, and refuses to run in a browser', () => {
    assert.throws(() => new Lambforge({ apiKey: 'lfp_x', projectId: 'p' }), /lfk_/);
    (globalThis as { document?: unknown }).document = {};
    try {
      assert.throws(() => new Lambforge({ apiKey: 'lfk_x', projectId: 'p' }), /browser/);
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  });

  it('sends the raw key and the project; returns the field', async () => {
    const { fetch, calls } = fakeFetch((c) =>
      op(c.query) === 'createAgentSession'
        ? { data: { createAgentSession: { token: 't', expiresAt: null, agents: [] } } }
        : { data: { listProjectAgents: [{ id: 'a1', name: 'Support' }] } },
    );
    const lf = new Lambforge({ apiKey: 'lfk_secret', projectId: 'p1', fetch });
    const agents = await firstValueFrom(lf.agents.list());
    assert.equal(agents[0].name, 'Support');
    assert.deepEqual(calls[0].variables, { projectId: 'p1' });
    assert.equal(calls[0].authorization, 'lfk_secret');
    const session = await firstValueFrom(
      lf.sessions.create({ subject: 'user-7', claims: { companyId: 'c' } }),
    );
    assert.equal(session.token, 't');
    assert.deepEqual(calls[1].variables, { subject: 'user-7', claims: { companyId: 'c' } });
  });

  it('GraphQL errors arrive as LambforgeError', async () => {
    const { fetch } = fakeFetch(() => ({ errors: [{ message: 'limit-reached: too many agents' }] }));
    const lf = new Lambforge({ apiKey: 'lfk_s', projectId: 'p', fetch });
    await assert.rejects(firstValueFrom(lf.agents.list()), (e: LambforgeError) => e.code === 'limit-reached');
  });
});

describe('AgentClient sessions', () => {
  it('needs exactly one token source; anonymous needs a publishable key', () => {
    assert.throws(() => new AgentClient({}), /exactly one/);
    assert.throws(
      () => new AgentClient({ anonymous: { publishableKey: 'lfk_x', turnstileToken: () => 't' } }),
      /publishable/,
    );
  });

  it('caches the session, renews it once when the server refuses it', async () => {
    let minted = 0;
    let refuseOnce = true;
    const { fetch, calls } = fakeFetch((c) => {
      if (c.authorization === 'session-1' && refuseOnce) {
        refuseOnce = false;
        return { errors: [{ message: 'session-expired' }] };
      }
      return { data: { sessionAgents: [{ id: 'a', name: 'Support' }] } };
    });
    const client = new AgentClient({
      fetch,
      WebSocket: false,
      getToken: async () => ({
        token: `session-${++minted}`,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      }),
    });
    await firstValueFrom(client.agents());
    await firstValueFrom(client.agents());
    assert.equal(minted, 2);
    assert.deepEqual(calls.map((c) => c.authorization), ['session-1', 'session-2', 'session-2']);
  });

  it('exchange: the visitor token goes to exchangeAgentSession without authorization', async () => {
    const { fetch, calls } = fakeFetch((c) =>
      op(c.query) === 'exchangeAgentSession'
        ? { data: { exchangeAgentSession: { token: 'S', expiresAt: null } } }
        : { data: { sessionAgents: [] } },
    );
    const client = new AgentClient({
      fetch,
      WebSocket: false,
      exchange: { projectId: 'p1', idToken: () => 'firebase-id-token' },
    });
    await firstValueFrom(client.agents());
    assert.equal(calls[0].authorization, undefined);
    assert.deepEqual(calls[0].variables, { projectId: 'p1', token: 'firebase-id-token' });
    assert.equal(calls[1].authorization, 'S');
  });

  it('exchange: every message carries a fresh id token as the credential (forward agents)', async () => {
    let n = 0;
    const { fetch, calls } = fakeFetch((c) =>
      op(c.query) === 'exchangeAgentSession'
        ? { data: { exchangeAgentSession: { token: 'S', expiresAt: null } } }
        : op(c.query) === 'sendAgentMessage'
          ? { data: { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } } }
          : { data: { agentConversationEvents: [] } },
    );
    const client = new AgentClient({
      fetch,
      WebSocket: false,
      exchange: { projectId: 'p1', idToken: () => `id-${++n}` },
    });
    const sub = client.agent('Support').conversation().send('hi').subscribe();
    await tick(5);
    sub.unsubscribe();
    const sent = calls.find((c) => op(c.query) === 'sendAgentMessage')!;
    assert.equal(sent.variables.credential, 'id-1'); // fetched per message, before the session
    assert.equal(sent.authorization, 'S');
  });

  it('credential: false never sends one; an explicit send credential wins', async () => {
    const { fetch, calls } = fakeFetch((c) =>
      op(c.query) === 'sendAgentMessage'
        ? { data: { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } } }
        : { data: { agentConversationEvents: [] } },
    );
    const off = new AgentClient({ fetch, WebSocket: false, getToken: () => 'S', credential: false });
    const a = off.agent('Support').conversation().send('hi').subscribe();
    await tick(5);
    a.unsubscribe();
    const b = off.agent('Support').conversation().send('hi', { credential: 'mine' }).subscribe();
    await tick(5);
    b.unsubscribe();
    const sends = calls.filter((c) => op(c.query) === 'sendAgentMessage');
    assert.equal(sends[0].variables.credential, undefined);
    assert.equal(sends[1].variables.credential, 'mine');
  });

  it('anonymous: publishable key + turnstile + a valid device id', async () => {
    const { fetch, calls } = fakeFetch(() => ({
      data: { createAnonymousAgentSession: { token: 'A' }, sessionAgents: [] },
    }));
    const client = new AgentClient({
      fetch,
      WebSocket: false,
      anonymous: { publishableKey: 'lfp_pub', turnstileToken: async () => 'ts' },
    });
    await firstValueFrom(client.agents());
    assert.equal(calls[0].authorization, 'lfp_pub');
    assert.equal(calls[0].variables.turnstileToken, 'ts');
    assert.match(String(calls[0].variables.deviceId), /^[A-Za-z0-9_-]{16,128}$/);
  });
});

describe('events', () => {
  beforeEach(() => {
    FakeSocket.all = [];
    FakeSocket.serverProtocol = 'graphql-ws';
  });

  const clientWith = (answers: Record<number, unknown[]>) => {
    const { fetch, calls } = fakeFetch((c) => {
      if (op(c.query) === 'sendAgentMessage') {
        return { data: { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } } };
      }
      if (op(c.query) === 'agentConversations') {
        return { data: { agentConversations: [] } };
      }
      const after = Number(c.variables.afterSeq);
      return { data: { agentConversationEvents: answers[after] ?? [] } };
    });
    return {
      calls,
      client: new AgentClient({ fetch, getToken: () => 'S', WebSocket: FakeSocket as never }),
    };
  };

  for (const protocol of ['graphql-ws', 'graphql-transport-ws']) {
    it(`${protocol}: send streams its run in order, catches up after start, stops at done`, async () => {
      FakeSocket.serverProtocol = protocol;
      // the catch-up has the visitor message + run-started
      const { client, calls } = clientWith({ 0: [ev(1, 'message'), ev(2, 'run-started')] });
      const got = lastValueFrom(client.agent('Support').conversation().send('hi').pipe(toArray()));
      await tick(5);
      const ws = FakeSocket.all[0];
      assert.deepEqual(ws.protocols, ['graphql-ws', 'graphql-transport-ws']);
      assert.deepEqual(ws.sent[0], { type: 'connection_init', payload: { agentSession: 'S' } });
      ws.server({ type: 'connection_ack' });
      assert.equal(ws.sent[1].type, protocol === 'graphql-ws' ? 'start' : 'subscribe');
      const data = protocol === 'graphql-ws' ? 'data' : 'next';
      // live: a duplicate, the answer, done of ANOTHER run, then our done
      ws.server({ id: '1', type: data, payload: { data: { agentEvents: ev(2, 'run-started') } } });
      ws.server({ id: '1', type: data, payload: { data: { agentEvents: ev(3, 'message', 'r1', { role: 'assistant', text: 'hello' }) } } });
      ws.server({ id: '1', type: data, payload: { data: { agentEvents: ev(4, 'done', 'r1') } } });
      const events = await got;
      assert.deepEqual(events.map((e) => `${e.seq}:${e.type}`), ['1:message', '2:run-started', '3:message', '4:done']);
      assert.ok(calls.some((c) => op(c.query) === 'agentConversationEvents' && c.variables.afterSeq === 0));
      assert.equal(ws.sent.at(-1)?.type, protocol === 'graphql-ws' ? 'stop' : 'complete');
      assert.ok(ws.closed);
    });
  }

  it('delta events pass straight through: no seq gap, no catch-up, order kept', async () => {
    const { client, calls } = clientWith({ 0: [ev(1, 'message'), ev(2, 'run-started')] });
    const got = lastValueFrom(client.agent('Support').conversation().send('hi').pipe(toArray()));
    await tick(5);
    const ws = FakeSocket.all[0];
    ws.server({ type: 'connection_ack' });
    await tick(5);
    const before = calls.filter((c) => op(c.query) === 'agentConversationEvents').length;
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(0, 'delta', 'r1', { segment: 0, text: 'hel' }) } } });
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(0, 'delta', 'r1', { segment: 0, text: 'hello' }) } } });
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(3, 'message', 'r1', { role: 'assistant', text: 'hello' }) } } });
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(4, 'done', 'r1') } } });
    const events = await got;
    assert.deepEqual(events.map((e) => `${e.seq}:${e.type}`), ['1:message', '2:run-started', '0:delta', '0:delta', '3:message', '4:done']);
    assert.equal(calls.filter((c) => op(c.query) === 'agentConversationEvents').length, before);
  });

  it('step events (progress) pass straight through like delta', async () => {
    const { client } = clientWith({ 0: [ev(1, 'message'), ev(2, 'run-started')] });
    const got = lastValueFrom(client.agent('Support').conversation().send('hi').pipe(toArray()));
    await tick(5);
    const ws = FakeSocket.all[0];
    ws.server({ type: 'connection_ack' });
    await tick(5);
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(0, 'step', 'r1', { step: 1, tool: null }) } } });
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(0, 'step', 'r1', { step: 2, tool: 'ListInvoices' }) } } });
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(3, 'message', 'r1', { role: 'assistant', text: 'ok' }) } } });
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(4, 'done', 'r1') } } });
    const events = await got;
    assert.deepEqual(events.map((e) => `${e.seq}:${e.type}`), ['1:message', '2:run-started', '0:step', '0:step', '3:message', '4:done']);
  });

  it('a task conversation sends its kind with the first message only; lists ask for a kind', async () => {
    const { client, calls } = clientWith({ 0: [ev(1, 'message'), ev(2, 'run-started'), ev(3, 'done', 'r1')] });
    const task = client.agent('Accountant').conversation({ kind: 'task' });
    const run = async (text: string) => {
      const got = lastValueFrom(task.send(text).pipe(toArray()));
      await tick(5);
      FakeSocket.all[FakeSocket.all.length - 1].server({ type: 'connection_ack' });
      return got;
    };
    await run('Read this');
    const sends = () => calls.filter((c) => op(c.query) === 'sendAgentMessage');
    assert.equal(sends()[0].variables.kind, 'task');
    await run('And this');
    assert.equal(sends()[1].variables.kind, undefined);
    assert.equal(sends()[1].variables.conversationId, 'c1');
    await lastValueFrom(client.agent('Accountant').conversations('task'));
    const list = calls.filter((c) => op(c.query) === 'agentConversations').pop()!;
    assert.equal(list.variables.kind, 'task');
  });

  it('a gap in the live stream is filled from the server before delivering', async () => {
    const { client } = clientWith({ 0: [], 1: [ev(2, 'run-started')] });
    const got = lastValueFrom(client.events('c1', 0).pipe(take(3), toArray()));
    await tick(5);
    const ws = FakeSocket.all[0];
    ws.server({ type: 'connection_ack' });
    await tick(5);
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(1, 'message') } } });
    ws.server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(3, 'done') } } });
    const events = await got;
    assert.deepEqual(events.map((e) => e.seq), [1, 2, 3]);
  });

  it('reconnects after a dropped socket and catches up', async () => {
    const { client } = clientWith({ 0: [], 1: [ev(2, 'done')] });
    const got = lastValueFrom(client.events('c1', 0).pipe(take(2), toArray()));
    await tick(5);
    FakeSocket.all[0].server({ type: 'connection_ack' });
    await tick(5);
    FakeSocket.all[0].server({ id: '1', type: 'data', payload: { data: { agentEvents: ev(1, 'message') } } });
    FakeSocket.all[0].drop();
    await tick(1400);
    assert.equal(FakeSocket.all.length, 2);
    FakeSocket.all[1].server({ type: 'connection_ack' });
    const events = await got;
    assert.deepEqual(events.map((e) => e.seq), [1, 2]);
  });

  it('without a WebSocket it polls', async () => {
    let n = 0;
    const { fetch } = fakeFetch((c) => {
      if (op(c.query) === 'sendAgentMessage') {
        return { data: { sendAgentMessage: { conversationId: 'c1', runId: 'r1', seq: 2 } } };
      }
      n++;
      return {
        data: {
          agentConversationEvents:
            n === 1 ? [ev(1, 'message'), ev(2, 'run-started')] : n === 3 ? [ev(3, 'done')] : [],
        },
      };
    });
    const client = new AgentClient({ fetch, getToken: () => 'S', WebSocket: false, pollIntervalMs: 20 });
    const events = await lastValueFrom(client.agent('a').conversation().send('hi').pipe(toArray()));
    assert.deepEqual(events.map((e) => e.seq), [1, 2, 3]);
  });

  const polled = (answers: (() => { status: number; json: () => Promise<unknown> })[]) => {
    let reads = 0;
    const fetch = async (_url: string, init: { body: string }) => {
      if (op(JSON.parse(init.body).query) === 'sendAgentMessage') {
        const sent = { conversationId: 'c1', runId: 'r1', seq: 2 };
        return { status: 200, json: async () => ({ data: { sendAgentMessage: sent } }) };
      }
      return answers[Math.min(reads++, answers.length - 1)]();
    };
    const client = new AgentClient({
      fetch: fetch as never,
      getToken: () => 'S',
      WebSocket: false,
      pollIntervalMs: 20,
    });
    return {
      reads: () => reads,
      run: () => lastValueFrom(client.agent('a').conversation().send('hi').pipe(toArray())),
    };
  };
  const events = (...list: unknown[]) => () => ({
    status: 200,
    json: async () => ({ data: { agentConversationEvents: list } }),
  });

  it('a lost read is asked again: the run is still going on', async () => {
    const { run } = polled([
      events(ev(1, 'message'), ev(2, 'run-started')),
      // what a proxy answers when its connection is reset
      () => ({ status: 500, json: async () => ({ statusCode: 500 }) }),
      () => {
        throw new TypeError('fetch failed');
      },
      events(ev(3, 'done')),
    ]);
    assert.deepEqual((await run()).map((e) => e.seq), [1, 2, 3]);
  });

  it('a refused read is not asked again', async () => {
    const { run, reads } = polled([
      () => ({ status: 200, json: async () => ({ errors: [{ message: 'agent-unavailable: not published' }] }) }),
    ]);
    await assert.rejects(run(), (e: LambforgeError) => e.code === 'agent-unavailable');
    assert.equal(reads(), 1);
  });
});

describe('verifyAgentAssertion (node)', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, string>;
  const kid = createHash('sha256')
    .update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }))
    .digest('base64url');
  const realFetch = globalThis.fetch;
  let jwksCalls = 0;
  beforeEach(() => {
    jwksCalls = 0;
    globalThis.fetch = (async () => {
      jwksCalls++;
      return new Response(JSON.stringify({ keys: [{ ...jwk, kid, use: 'sig', alg: 'ES256' }] }));
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const assertion = (over: Record<string, unknown> = {}, header: Record<string, unknown> = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const h = enc({ alg: 'ES256', typ: 'JWT', kid, ...header });
    const p = enc({
      typ: 'agent-assertion', pid: 'p1', agent: { id: 'a1', name: 'Support' },
      conversation: 'c1', anonymous: false, claims: { companyId: 'c' },
      iss: 'lambforge', sub: 'user-7', aud: 'https://mcp.example/mcp', iat: now, exp: now + 300,
      ...over,
    });
    const s = sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' });
    return `Bearer ${h}.${p}.${s.toString('base64url')}`;
  };
  const opts = { projectId: 'p1', audience: 'https://mcp.example/mcp', jwksUrl: 'https://jwks.test/k' + Math.random() };

  it('accepts a good assertion and returns the visitor', async () => {
    const a = await firstValueFrom(verifyAgentAssertion(assertion(), opts));
    assert.equal(a.subject, 'user-7');
    assert.deepEqual(a.claims, { companyId: 'c' });
    assert.equal(a.agent.name, 'Support');
    await firstValueFrom(verifyAgentAssertion(assertion(), opts));
    assert.equal(jwksCalls, 1); // cached
  });

  for (const [name, token, why] of [
    ['another project', () => assertion({ pid: 'p2' }), /another project/],
    ['another audience', () => assertion({ aud: 'https://other/mcp' }), /audience/],
    ['expired', () => assertion({ exp: 1 }), /expired/],
    ['wrong issuer', () => assertion({ iss: 'x' }), /issuer/],
    ['a session token', () => assertion({ typ: 'agent-session' }), /not an agent assertion/],
    ['HS256', () => assertion({}, { alg: 'HS256' }), /algorithm/],
    ['tampered', () => assertion().replace(/\.([^.]+)\./, (_m, p) => `.${p}x.`), /signature|JWT/],
    ['unknown kid', () => assertion({}, { kid: 'nope' }), /unknown signing key/],
  ] as const) {
    it(`refuses ${name}`, async () => {
      await assert.rejects(
        firstValueFrom(verifyAgentAssertion(token(), { ...opts, jwksUrl: opts.jwksUrl + name })),
        (e: LambforgeError) => e.code === 'unauthorized' && (why as RegExp).test(e.message),
      );
    });
  }
});

describe('Lambforge skills and knowledge (plan 52 S3)', () => {
  it('sync sends the project, collection, items and prune; returns the counts', async () => {
    const { fetch, calls } = fakeFetch((c) =>
      op(c.query) === 'syncKnowledgeItems'
        ? { data: { syncKnowledgeItems: { added: 1, updated: 0, removed: 2, unchanged: 3 } } }
        : { data: { setAgentKnowledge: true } },
    );
    const lf = new Lambforge({ apiKey: 'lfk_s', projectId: 'p1', fetch });
    const result = await firstValueFrom(
      lf.knowledge.sync('vat-rules-bg', [{ title: 'Rate', text: '20 %' }], { prune: false }),
    );
    assert.deepEqual(result, { added: 1, updated: 0, removed: 2, unchanged: 3 });
    assert.deepEqual(calls[0].variables, {
      projectId: 'p1',
      collection: 'vat-rules-bg',
      items: [{ title: 'Rate', text: '20 %' }],
      prune: false,
    });
    assert.equal(await firstValueFrom(lf.agents.setKnowledge('a1', ['vat-rules-bg'])), true);
    assert.deepEqual(calls[1].variables, { agentId: 'a1', collections: ['vat-rules-bg'] });
  });

  it('skills: create in the key project, attach with modes', async () => {
    const { fetch, calls } = fakeFetch((c) =>
      op(c.query) === 'createProjectSkill'
        ? { data: { createProjectSkill: { id: 's1', name: 'vat-questions' } } }
        : { data: { setAgentSkills: true } },
    );
    const lf = new Lambforge({ apiKey: 'lfk_s', projectId: 'p1', fetch });
    const skill = await firstValueFrom(
      lf.skills.create({ title: 'VAT questions', description: 'VAT rates and deadlines', knowledge: ['vat-rules-bg'] }),
    );
    assert.equal(skill.name, 'vat-questions');
    assert.equal(calls[0].variables.projectId, 'p1');
    await firstValueFrom(lf.agents.setSkills('a1', [{ skillId: 's1', mode: 'auto' }]));
    assert.deepEqual(calls[1].variables, { agentId: 'a1', skills: [{ skillId: 's1', mode: 'auto' }] });
  });
});

describe('feedback (plan 51 §15 #7)', () => {
  it('rate sends the conversation, message and rating; a comment only with a thumbs down', async () => {
    const { fetch, calls } = fakeFetch(() => ({ data: { rateAgentMessage: true } }));
    const client = new AgentClient({
      fetch,
      WebSocket: false,
      getToken: async () => ({ token: 'S', expiresAt: null }),
    });
    const conversation = client.agent('Support').conversation('c1');
    assert.equal(await firstValueFrom(conversation.rate('m1', 'down', 'wrong total')), true);
    await firstValueFrom(conversation.rate('m1', 'up', 'ignored'));
    await firstValueFrom(conversation.rate('m1', null));
    assert.deepEqual(
      calls.map((c) => c.variables),
      [
        { conversationId: 'c1', messageId: 'm1', rating: 'down', comment: 'wrong total' },
        { conversationId: 'c1', messageId: 'm1', rating: 'up' },
        { conversationId: 'c1', messageId: 'm1', rating: null },
      ],
    );
    assert.equal(op(calls[0].query), 'rateAgentMessage');
  });

  it('rate needs a conversation first', async () => {
    const { fetch } = fakeFetch(() => ({ data: {} }));
    const client = new AgentClient({ fetch, WebSocket: false, getToken: async () => ({ token: 'S' }) });
    await assert.rejects(firstValueFrom(client.agent('Support').conversation().rate('m1', 'up')), /send a message first/);
  });
});

describe('embeddings (server, secret key)', () => {
  it('sends the project, texts and only the options given; returns the vectors', async () => {
    const { fetch, calls } = fakeFetch(() => ({
      data: { createEmbeddings: { model: 'qwen/qwen3-embedding-8b', dimensions: 2, vectors: [[0.6, 0.8]], tokens: 3 } },
    }));
    const lf = new Lambforge({ apiKey: 'lfk_x', projectId: 'p1', fetch });
    const r = await lastValueFrom(lf.embeddings.create(['VAT rate?'], { kind: 'query' }));
    assert.equal(op(calls[0].query), 'createEmbeddings');
    assert.deepEqual(calls[0].variables, { projectId: 'p1', input: ['VAT rate?'], kind: 'query' });
    assert.deepEqual(r.vectors, [[0.6, 0.8]]);
    assert.equal(r.model, 'qwen/qwen3-embedding-8b');
  });

  it('plan without embeddings: the code embeddings-off', async () => {
    const { fetch } = fakeFetch(() => ({
      errors: [{ message: 'embeddings-off: the embeddings API is not part of this project plan' }],
    }));
    const lf = new Lambforge({ apiKey: 'lfk_x', projectId: 'p1', fetch });
    await assert.rejects(lastValueFrom(lf.embeddings.create(['a'])), (e: { code?: string }) => e.code === 'embeddings-off');
  });
});

describe('usage (server, secret key)', () => {
  it('sends the project and only the filters given; returns the report', async () => {
    const report = {
      from: '2026-12-01',
      to: '2026-12-15',
      currency: 'EUR',
      totals: { totalTokens: 1000, costAmount: 0.12, conversations: 3 },
      models: [{ modelName: 'minimax-m3.1-flash', totalTokens: 1000, costAmount: 0.12 }],
    };
    const { fetch, calls } = fakeFetch(() => ({ data: { projectAgentUsage: report } }));
    const lf = new Lambforge({ apiKey: 'lfk_x', projectId: 'p1', fetch });
    const r = await lastValueFrom(lf.usage.get({ subject: 'student-42', from: '2026-12-01', agentId: undefined }));
    assert.equal(op(calls[0].query), 'projectAgentUsage');
    assert.match(calls[0].query, /cachedTokens/);
    assert.deepEqual(calls[0].variables, { projectId: 'p1', subject: 'student-42', from: '2026-12-01' });
    assert.equal(r.currency, 'EUR');
    assert.equal(r.models[0].costAmount, 0.12);
  });

  it('a key without the scope: unauthorized-style error surfaces', async () => {
    const { fetch } = fakeFetch(() => ({
      errors: [{ message: 'agent-key: this key lacks the scope usage:read' }],
    }));
    const lf = new Lambforge({ apiKey: 'lfk_x', projectId: 'p1', fetch });
    await assert.rejects(lastValueFrom(lf.usage.get()), /usage:read/);
  });
});
