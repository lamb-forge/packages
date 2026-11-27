/**
 * Drain until idle, for a runtime: the pod's preStop hook calls the
 * runtime's drain path (Environment annotation `lambforge.io/drain-path`),
 * which answers once nothing is running.
 *
 * - at least `minMs` first: the endpoints controller and the router need a
 *   moment to drop the pod from rotation, new requests may still arrive;
 * - then as soon as `busy()` is 0;
 * - never longer than `maxMs` (the kubelet's grace period kills the pod
 *   anyway; this only keeps the hook from hanging past it).
 */
import { interval, Observable, race, timer } from 'rxjs';
import { filter, map, skipUntil, take } from 'rxjs/operators';

export interface DrainOptions {
  minMs: number;
  maxMs: number;
  pollMs?: number;
}

export const drainOptionsFromEnv = (
  env: Record<string, string | undefined> = process.env,
): DrainOptions => ({
  minMs: Number(env.LAMBFORGE_DRAIN_MIN_MS) || 5_000,
  maxMs: Number(env.LAMBFORGE_DRAIN_MAX_MS) || 3_600_000,
  pollMs: 250,
});

/** Emits once: what was still busy when it answered (0, or >0 at maxMs). */
export function waitForIdle$(
  busy: () => number,
  { minMs, maxMs, pollMs = 250 }: DrainOptions,
): Observable<number> {
  const idle$ = interval(pollMs).pipe(
    skipUntil(timer(minMs)),
    filter(() => busy() === 0),
    map(() => 0),
  );
  const deadline$ = timer(Math.max(minMs, maxMs)).pipe(map(() => busy()));
  return race(idle$, deadline$).pipe(take(1));
}
