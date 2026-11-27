/**
 * Health checks. A lambda registers checks; the Lambforge runtime answers
 * Kubernetes' probes from them:
 *
 *   GET /__lambforge/ready  200 / 503 with every check - a failing pod is
 *                           taken out of its Service (no new requests)
 *   GET /__lambforge/live   503 only when a `liveness: true` check has failed
 *                           for longer than failAfter (default 60 s) -
 *                           Kubernetes restarts the container
 *
 * One registry per process, kept on `globalThis[Symbol.for('lambforge.health')]`:
 * the runtime image and every copy of this package bundled into a lambda use
 * the same one. Outside the runtime (local dev, tests) the registry still
 * works, it is just never asked.
 */
import { defer, forkJoin, from, Observable, of, TimeoutError } from 'rxjs';
import { catchError, map, timeout } from 'rxjs/operators';

export interface HealthCheck {
  name: string;
  /** throws / rejects / errors when unhealthy */
  check: () => unknown;
  /** also restart the container when it keeps failing (default false) */
  liveness?: boolean;
  /** ms, default 2000 */
  timeout?: number;
}

export interface CheckResult {
  name: string;
  ok: boolean;
  liveness: boolean;
  error: string | null;
  failingForMs: number;
}

export interface HealthAnswer {
  status: 200 | 503;
  body: { ok: boolean; checks: CheckResult[] };
}

interface CheckState extends HealthCheck {
  failingSince: number | null;
}

/** What a registry must offer - kept small, because a lambda's copy of this
    package may be newer or older than the runtime that created the registry. */
export interface HealthRegistryLike {
  register(check: HealthCheck): void;
  unregister(name: string): void;
}

export const HEALTH_REGISTRY = Symbol.for('lambforge.health');

const errorText = (e: unknown) =>
  String((e as Error)?.message ?? e ?? 'failed').slice(0, 300) || 'failed';

/** A check's result as an Observable: a Promise, an Observable or a plain
    value / throw. */
const runCheck$ = (check: () => unknown): Observable<unknown> =>
  defer(() => {
    const value = check();
    if (value instanceof Observable) return value;
    return from(Promise.resolve(value));
  });

export class HealthRegistry implements HealthRegistryLike {
  private readonly checks = new Map<string, CheckState>();

  register(check: HealthCheck) {
    if (!check?.name || typeof check.check !== 'function') {
      throw new Error('registerHealthCheck needs a name and a check function');
    }
    this.checks.set(check.name, { ...check, failingSince: null });
  }

  unregister(name: string) {
    this.checks.delete(name);
  }

  get size() {
    return this.checks.size;
  }

  /** Runs every check in parallel, each with its timeout. */
  run$(now: () => number = Date.now): Observable<CheckResult[]> {
    const all = [...this.checks.values()];
    if (!all.length) return of([]);
    return forkJoin(
      all.map((c) =>
        runCheck$(c.check).pipe(
          timeout(c.timeout ?? 2000),
          map(() => null as string | null),
          catchError((e) =>
            of(
              e instanceof TimeoutError
                ? `no answer within ${c.timeout ?? 2000} ms`
                : errorText(e),
            ),
          ),
          map((error) => {
            const t = now();
            const wasFailing = c.failingSince !== null;
            // one log line per change, so the lambda's logs say which check
            // failed and why (a Kubernetes probe event only has the status)
            if (error && !wasFailing) {
              console.warn(`[health] ${c.name} failing: ${error}`);
            } else if (!error && wasFailing) {
              console.log(`[health] ${c.name} recovered`);
            }
            c.failingSince = error ? (c.failingSince ?? t) : null;
            return {
              name: c.name,
              ok: !error,
              liveness: !!c.liveness,
              error,
              failingForMs: c.failingSince ? t - c.failingSince : 0,
            };
          }),
        ),
      ),
    );
  }
}

type Globals = Record<symbol, HealthRegistryLike | undefined>;

/** The registry of this process - the runtime's when there is one. */
export function healthRegistry(): HealthRegistryLike {
  const g = globalThis as unknown as Globals;
  return (g[HEALTH_REGISTRY] ??= new HealthRegistry());
}

/** Register (or replace, by name) a health check. */
export const registerHealthCheck = (check: HealthCheck) =>
  healthRegistry().register(check);

export const unregisterHealthCheck = (name: string) =>
  healthRegistry().unregister(name);

/** `LAMBFORGE_HEALTH_FAIL_AFTER_MS`, default 60 s. */
export const failAfterMs = (
  env: Record<string, string | undefined> = process.env,
) => Number(env.LAMBFORGE_HEALTH_FAIL_AFTER_MS) || 60_000;

/** Pure: the HTTP answer for /ready or /live from the results. */
export function healthAnswer(
  kind: 'ready' | 'live',
  results: CheckResult[],
  failAfter: number,
): HealthAnswer {
  const failing =
    kind === 'ready'
      ? results.filter((r) => !r.ok)
      : results.filter(
          (r) => !r.ok && r.liveness && r.failingForMs >= failAfter,
        );
  return {
    status: failing.length ? 503 : 200,
    body: { ok: !failing.length, checks: results },
  };
}

/** For a runtime: the answer to one probe (no registry / no checks = 200). */
export function probe$(
  kind: 'ready' | 'live',
  failAfter: number = failAfterMs(),
): Observable<HealthAnswer> {
  // duck-typed: the registry may come from another copy of this package
  const registry = healthRegistry() as Partial<HealthRegistry>;
  const results$ =
    typeof registry.run$ === 'function' ? registry.run$() : of([]);
  return results$.pipe(map((results) => healthAnswer(kind, results, failAfter)));
}
