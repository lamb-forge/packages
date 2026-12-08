import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  operationNameOf,
  requestLine,
  requestLinesOn,
  runWithRequestId,
} from '../src';

describe('requestLine', () => {
  it('one JSON line with the operation, level by status', () => {
    const line = JSON.parse(
      requestLine({
        method: 'post',
        path: '/graphql',
        status: 200,
        ms: 84.4,
        operation: 'GetTasks',
        requestId: 'r1',
      })!,
    );
    assert.equal(line._msg, 'POST /graphql GetTasks 200 84 ms');
    assert.equal(line.level, 'info');
    assert.equal(line.kind, 'request');
    assert.equal(line.status, 200);
    assert.equal(line.ms, 84);
    assert.equal(line.operation, 'GetTasks');
    assert.equal(line.requestId, 'r1');
    assert.equal(
      JSON.parse(requestLine({ method: 'GET', path: '/x', status: 404, ms: 1 })!)
        .level,
      'warn',
    );
    assert.equal(
      JSON.parse(requestLine({ method: 'GET', path: '/x', status: 502, ms: 1 })!)
        .level,
      'error',
    );
  });

  it('health and lifecycle paths print nothing', () => {
    assert.equal(
      requestLine({ method: 'GET', path: '/healthz', status: 200, ms: 1 }),
      null,
    );
    assert.equal(
      requestLine({ method: 'POST', path: '/specialize', status: 200, ms: 1 }),
      null,
    );
  });

  it('takes the request id of the current request', () => {
    const line = runWithRequestId('ctx-1', () =>
      requestLine({ method: 'GET', path: '/', status: 200, ms: 2 }),
    );
    assert.equal(JSON.parse(line!).requestId, 'ctx-1');
  });

  it('operationNameOf: object, batch, junk', () => {
    assert.equal(operationNameOf({ operationName: 'A' }), 'A');
    assert.equal(operationNameOf([{ operationName: 'B' }]), 'B');
    assert.equal(operationNameOf({ operationName: 'bad name' }), null);
    assert.equal(operationNameOf('x'), null);
    assert.equal(operationNameOf(null), null);
  });

  it('requestLinesOn reads LAMBFORGE_LOG_REQUESTS', () => {
    const before = process.env.LAMBFORGE_LOG_REQUESTS;
    process.env.LAMBFORGE_LOG_REQUESTS = 'true';
    assert.equal(requestLinesOn(), true);
    process.env.LAMBFORGE_LOG_REQUESTS = 'false';
    assert.equal(requestLinesOn(), false);
    if (before === undefined) delete process.env.LAMBFORGE_LOG_REQUESTS;
    else process.env.LAMBFORGE_LOG_REQUESTS = before;
  });
});

describe('operation from the query text + quiet operations', () => {
  it('reads the first named operation when operationName is missing', () => {
    assert.equal(operationNameOf({ query: 'query GetTasks { tasks { id } }' }), 'GetTasks');
    assert.equal(operationNameOf({ query: '  mutation Save($a: Int) { save(a: $a) }' }), 'Save');
    assert.equal(operationNameOf({ query: '{ tasks { id } }' }), null);
    assert.equal(operationNameOf({ operationName: 'A', query: 'query B { x }' }), 'A');
  });
  it("the gateway's schema poll prints nothing", () => {
    assert.equal(
      requestLine({
        method: 'POST',
        path: '/graphql',
        status: 200,
        ms: 3,
        operation:
          operationNameOf({ query: 'query __ApolloGetServiceDefinition__ { _service { sdl } }' }) ?? undefined,
      }),
      null,
    );
  });
});
