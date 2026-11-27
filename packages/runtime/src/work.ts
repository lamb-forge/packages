/**
 * Work the pod must finish before it stops. When Kubernetes removes a pod
 * (deploy, scale-down, idle reap, node drain) the runtime holds it in
 * Terminating until no request is in flight. Requests are counted by the
 * runtime itself; work that runs outside a request - a job started by a
 * request that already answered, a queue consumer, a timer - is counted
 * only when it is wrapped in `trackWork`:
 *
 *   trackWork(job$)                    // an Observable: counted while subscribed
 *   await trackWork(promise)           // a Promise: counted until it settles
 *   const done = trackWork(); ...; done()   // by hand
 *
 * The pod is still stopped at its grace period (function timeout + 10 s),
 * so a job longer than the function timeout can still be cut.
 *
 * One counter per process on `globalThis[Symbol.for('lambforge.work')]`,
 * shared by the runtime and every bundled copy of this package.
 */
import { defer, isObservable, Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

export interface WorkCounterLike {
  /** +1; returns the release (idempotent) */
  hold(): () => void;
  readonly value: number;
}

export const WORK_COUNTER = Symbol.for('lambforge.work');

export class WorkCounter implements WorkCounterLike {
  private count = 0;

  hold() {
    this.count++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.count = Math.max(0, this.count - 1);
    };
  }

  get value() {
    return this.count;
  }
}

type Globals = Record<symbol, WorkCounterLike | undefined>;

/** The work counter of this process - the runtime's when there is one. */
export function workCounter(): WorkCounterLike {
  const g = globalThis as unknown as Globals;
  return (g[WORK_COUNTER] ??= new WorkCounter());
}

export function trackWork<T>(work: Observable<T>): Observable<T>;
export function trackWork<T>(work: Promise<T>): Promise<T>;
export function trackWork(): () => void;
export function trackWork<T>(
  work?: Observable<T> | Promise<T>,
): Observable<T> | Promise<T> | (() => void) {
  if (work === undefined) return workCounter().hold();
  if (isObservable(work)) {
    return defer(() => {
      const release = workCounter().hold();
      return work.pipe(finalize(release));
    });
  }
  const release = workCounter().hold();
  return Promise.resolve(work).finally(release);
}
