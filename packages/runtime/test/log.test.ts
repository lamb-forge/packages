import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import {
  consoleLevel,
  currentRequestId,
  log,
  logLine,
  patchConsole,
  REQUEST_CONTEXT,
  requestIdFrom,
  runWithRequestId,
} from '../src';

const g = globalThis as unknown as Record<symbol, unknown>;

/** Lines written to stdout + stderr while `fn` runs. */
const capture = (fn: () => void): string[] => {
  const lines: string[] = [];
  const out = process.stdout.write;
  const err = process.stderr.write;
  const grab = (chunk: unknown) => {
    lines.push(String(chunk).trimEnd());
    return true;
  };
  process.stdout.write = grab as typeof out;
  process.stderr.write = grab as typeof err;
  try {
    fn();
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
  }
  return lines;
};

afterEach(() => {
  delete g[REQUEST_CONTEXT];
});

describe('log', () => {
  it('a JSON line with fields, text and level; no request = no id', () => {
    const [line] = capture(() => log.info('order paid', { orderId: 'o-1' }));
    assert.deepEqual(JSON.parse(line), {
      orderId: 'o-1',
      _msg: 'order paid',
      level: 'info',
    });
  });

  it('inside a request every line carries its id; child adds fields', () => {
    const lines = capture(() =>
      runWithRequestId('r-1', () => {
        assert.equal(currentRequestId(), 'r-1');
        log.child({ module: 'orders' }).warn('slow', { ms: 900 });
      }),
    );
    assert.deepEqual(JSON.parse(lines[0]), {
      module: 'orders',
      ms: 900,
      _msg: 'slow',
      level: 'warn',
      requestId: 'r-1',
    });
    assert.equal(currentRequestId(), undefined);
  });

  it('the id follows async work of the request', async () => {
    const seen = await runWithRequestId('r-2', async () => {
      await new Promise((r) => setTimeout(r, 1));
      return currentRequestId();
    });
    assert.equal(seen, 'r-2');
  });

  it('fields cannot replace the text, level or id; errors keep message + stack', () => {
    const line = JSON.parse(
      logLine('error', 'boom', { _msg: 'x', level: 'info', err: new Error('bad') }, 'r-3'),
    );
    assert.equal(line._msg, 'boom');
    assert.equal(line.level, 'error');
    assert.equal(line.requestId, 'r-3');
    assert.equal(line.err.message, 'bad');
    assert.match(line.err.stack, /Error: bad/);
  });

  it('a circular field keeps the line', () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    assert.deepEqual(JSON.parse(logLine('info', 'hi', { a }, 'r-4')), {
      _msg: 'hi',
      level: 'info',
      requestId: 'r-4',
    });
  });
});

describe('patchConsole', () => {
  it('console inside a request = JSON with the id; outside = as before', () => {
    const fake = {
      log: (...args: unknown[]) => process.stdout.write(`plain ${args.join(' ')}\n`),
      info: () => undefined,
      debug: () => undefined,
      warn: () => undefined,
      error: (...args: unknown[]) => process.stderr.write(`plain ${args.join(' ')}\n`),
    } as unknown as Console;
    patchConsole(fake);
    patchConsole(fake); // idempotent
    const lines = capture(() => {
      fake.log('start', 1);
      runWithRequestId('r-5', () => {
        fake.log('user %s', 'ann', { id: 7 });
        fake.error('failed');
      });
    });
    assert.equal(lines[0], 'plain start 1');
    assert.deepEqual(JSON.parse(lines[1]), {
      _msg: "user ann { id: 7 }",
      level: 'info',
      requestId: 'r-5',
    });
    assert.equal(JSON.parse(lines[2]).level, 'error');
  });
});

describe('requestIdFrom', () => {
  it('keeps a sane caller id, else a new UUID', () => {
    assert.equal(requestIdFrom('abc-123'), 'abc-123');
    assert.equal(requestIdFrom(['trace.1:2']), 'trace.1:2');
    assert.match(requestIdFrom('bad id"'), /^[0-9a-f-]{36}$/);
    assert.match(requestIdFrom(undefined), /^[0-9a-f-]{36}$/);
    assert.match(requestIdFrom('x'.repeat(200)), /^[0-9a-f-]{36}$/);
  });
});

describe('consoleLevel', () => {
  it("Node's warnings printed as errors are warn; real errors stay error", () => {
    assert.equal(
      consoleLevel('error', '[2026-12-07T22:57:38Z] (node:7) [DEP0005] DeprecationWarning: Buffer() is deprecated'),
      'warn',
    );
    assert.equal(consoleLevel('error', '(node:7) [MONGOOSE] Warning: Duplicate schema index'), 'warn');
    assert.equal(consoleLevel('error', '(node:12) Warning: Accessing non-existent property'), 'warn');
    assert.equal(consoleLevel('error', 'payment failed: Warning: card expired'), 'error');
    assert.equal(consoleLevel('info', '(node:7) DeprecationWarning: x'), 'info');
  });
});
