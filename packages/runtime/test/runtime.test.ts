import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { firstValueFrom, lastValueFrom, of, Subject, throwError, timer } from 'rxjs';
import { map } from 'rxjs/operators';

import {
  HEALTH_REGISTRY,
  healthAnswer,
  HealthRegistry,
  probe$,
  registerHealthCheck,
  trackWork,
  waitForIdle$,
  WORK_COUNTER,
  workCounter,
} from '../src';

const g = globalThis as unknown as Record<symbol, unknown>;

beforeEach(() => {
  delete g[HEALTH_REGISTRY];
  delete g[WORK_COUNTER];
});

describe('health', () => {
  it('no checks: ready and live are 200', async () => {
    assert.equal((await firstValueFrom(probe$('ready'))).status, 200);
    assert.equal((await firstValueFrom(probe$('live'))).status, 200);
  });

  it('a failing check: ready 503, live 200 unless liveness', async () => {
    registerHealthCheck({ name: 'redis', check: () => Promise.reject(new Error('down')) });
    const ready = await firstValueFrom(probe$('ready'));
    assert.equal(ready.status, 503);
    assert.equal(ready.body.checks[0].error, 'down');
    assert.equal((await firstValueFrom(probe$('live', 0))).status, 200);
  });

  it('liveness fails only after failAfter', async () => {
    let t = 1000;
    const reg = new HealthRegistry();
    reg.register({ name: 'nats', liveness: true, check: () => { throw new Error('x'); } });
    const first = await firstValueFrom(reg.run$(() => t));
    assert.equal(healthAnswer('live', first, 60_000).status, 200);
    t += 61_000;
    const later = await firstValueFrom(reg.run$(() => t));
    assert.equal(healthAnswer('live', later, 60_000).status, 503);
  });

  it('accepts Observable checks and times out slow ones', async () => {
    registerHealthCheck({ name: 'ok$', check: () => of(true) });
    registerHealthCheck({ name: 'bad$', check: () => throwError(() => new Error('nope')) });
    registerHealthCheck({ name: 'slow', timeout: 20, check: () => timer(500) });
    const { body } = await firstValueFrom(probe$('ready'));
    const byName = Object.fromEntries(body.checks.map((c) => [c.name, c]));
    assert.equal(byName.ok$.ok, true);
    assert.equal(byName.bad$.error, 'nope');
    assert.equal(byName.slow.ok, false);
  });

  it('shares the registry another copy created (global symbol)', () => {
    const foreign = new HealthRegistry();
    g[HEALTH_REGISTRY] = foreign;
    registerHealthCheck({ name: 'x', check: () => true });
    assert.equal(foreign.size, 1);
  });
});

describe('trackWork', () => {
  it('counts an Observable while subscribed', async () => {
    const done$ = new Subject<void>();
    const job$ = trackWork(done$.pipe(map(() => 'ok')));
    assert.equal(workCounter().value, 0, 'lazy until subscribed');
    const result = firstValueFrom(job$);
    assert.equal(workCounter().value, 1);
    done$.next();
    assert.equal(await result, 'ok');
    assert.equal(workCounter().value, 0);
  });

  it('counts a Promise until it settles, also on error', async () => {
    const p = trackWork(Promise.reject(new Error('x')));
    assert.equal(workCounter().value, 1);
    await assert.rejects(p);
    assert.equal(workCounter().value, 0);
  });

  it('by hand: the release is idempotent', () => {
    const done = trackWork();
    trackWork();
    done();
    done();
    assert.equal(workCounter().value, 1);
  });
});

describe('waitForIdle$', () => {
  it('waits for busy work, at least minMs', async () => {
    const done = trackWork();
    setTimeout(done, 120);
    const t = Date.now();
    const left = await lastValueFrom(
      waitForIdle$(() => workCounter().value, { minMs: 30, maxMs: 2000, pollMs: 10 }),
    );
    assert.equal(left, 0);
    assert.ok(Date.now() - t >= 110);
  });

  it('answers at maxMs with what is still running', async () => {
    trackWork();
    const left = await lastValueFrom(
      waitForIdle$(() => workCounter().value, { minMs: 10, maxMs: 60, pollMs: 10 }),
    );
    assert.equal(left, 1);
  });
});
