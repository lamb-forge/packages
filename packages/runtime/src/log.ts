/**
 * Logs on Lambforge. Every line a lambda prints goes to the project's Logs
 * page. A line that is one JSON object is split into fields there: `_msg`
 * (or `msg` / `message`) is the text, `level` the level, every other key a
 * field you can filter on (`orderId = 123`).
 *
 *   log.info('order paid', { orderId, amount })
 *   log.error('payment failed', { orderId, err })
 *   const orders = log.child({ module: 'orders' })
 *
 * Request ids: when the environment has "Request id on log lines" on, the
 * runtime runs every request in a request context (LAMBFORGE_LOG_REQUEST_ID).
 * `log` lines AND plain `console.log` lines printed while that request is
 * handled carry its `requestId` - one click on the Logs page shows that one
 * request from start to end. Lines outside a request (start-up, timers,
 * queue consumers) stay as they are. The id comes from the caller's
 * `x-request-id` header when it sends a sane one, else a new UUID, and is
 * sent back in the `x-request-id` response header.
 *
 * One context per process on `globalThis[Symbol.for('lambforge.request')]`,
 * shared by the runtime and every bundled copy of this package.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { format } from 'node:util';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface RequestContext {
  requestId: string;
}

export const REQUEST_CONTEXT = Symbol.for('lambforge.request');
const CONSOLE_PATCHED = Symbol.for('lambforge.console');

type Globals = Record<symbol, unknown>;
const g = globalThis as unknown as Globals;

/** The request context of this process: created by the runtime when
    request ids are on; `create` makes it here (tests, own servers). */
export function requestStorage(
  create = false,
): AsyncLocalStorage<RequestContext> | undefined {
  if (!g[REQUEST_CONTEXT] && create) {
    g[REQUEST_CONTEXT] = new AsyncLocalStorage<RequestContext>();
  }
  return g[REQUEST_CONTEXT] as AsyncLocalStorage<RequestContext> | undefined;
}

/** The id of the request being handled now, or undefined. */
export function currentRequestId(): string | undefined {
  return requestStorage()?.getStore()?.requestId;
}

/** Run `fn` as part of the request `requestId` (an own server, a queue
    message you want to follow): its lines carry the id. */
export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return requestStorage(true)!.run({ requestId }, fn);
}

const SANE_ID = /^[\w.:-]{1,128}$/;

/** A caller's `x-request-id` when it is sane, else a new id. */
export function requestIdFrom(header: unknown): string {
  const value = Array.isArray(header) ? header[0] : header;
  return typeof value === 'string' && SANE_ID.test(value)
    ? value
    : randomUUID();
}

/** An Error as fields (JSON.stringify would give `{}`). */
const plain = (value: unknown): unknown =>
  value instanceof Error
    ? { name: value.name, message: value.message, stack: value.stack }
    : value;

/** One JSON line: the fields, then the text, level and request id (these
    three always win over a field of the same name). */
export function logLine(
  level: LogLevel,
  message: string,
  fields: Record<string, unknown> = {},
  requestId = currentRequestId(),
): string {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) body[key] = plain(value);
  body._msg = message;
  body.level = level;
  if (requestId) body.requestId = requestId;
  try {
    return JSON.stringify(body);
  } catch {
    // circular field: keep the line, drop the fields
    return JSON.stringify({ _msg: message, level, requestId });
  }
}

/** One handled HTTP request (environment "Line for every request",
    LAMBFORGE_LOG_REQUESTS=true). */
export interface RequestSummary {
  method: string;
  path: string;
  status: number;
  /** from the request arriving until the response was finished */
  ms: number;
  /** GraphQL operationName, when the body names one */
  operation?: string | null;
  requestId?: string;
}

/** Health and lifecycle paths a runtime answers itself: never a line. */
export const QUIET_PATHS: ReadonlySet<string> = new Set([
  '/healthz',
  '/health',
  '/__drain',
  '/__lambforge/ready',
  '/__lambforge/live',
  '/specialize',
  '/v2/specialize',
]);

/** GraphQL operations that are the platform's own chatter, not traffic:
    the federation gateway polls every subgraph's schema every 30 s. */
export const QUIET_OPERATIONS: ReadonlySet<string> = new Set([
  '__ApolloGetServiceDefinition__',
]);

/** Whether a runtime writes one line per request (the environment's
    "Line for every request"). */
export const requestLinesOn = (): boolean =>
  process.env.LAMBFORGE_LOG_REQUESTS === 'true';

/** The one line of a handled request:
    `{"_msg":"POST /graphql GetTasks 200 84 ms","level":"info","kind":"request",...}`.
    5xx = error, 4xx = warn, else info. Null for QUIET_PATHS. */
export function requestLine(r: RequestSummary): string | null {
  if (QUIET_PATHS.has(r.path)) return null;
  if (r.operation && QUIET_OPERATIONS.has(r.operation)) return null;
  const ms = Math.max(0, Math.round(r.ms));
  const level: LogLevel =
    r.status >= 500 ? 'error' : r.status >= 400 ? 'warn' : 'info';
  const operation = r.operation ? ` ${r.operation}` : '';
  return logLine(
    level,
    `${r.method.toUpperCase()} ${r.path}${operation} ${r.status} ${ms} ms`,
    {
      kind: 'request',
      method: r.method.toUpperCase(),
      path: r.path,
      status: r.status,
      ms,
      ...(r.operation ? { operation: r.operation } : {}),
    },
    r.requestId ?? currentRequestId(),
  );
}

/** Print a request's line (stdout, or stderr for warn / error). */
export function writeRequestLine(r: RequestSummary): void {
  const line = requestLine(r);
  if (!line) return;
  const status = r.status;
  (status >= 400 ? process.stderr : process.stdout).write(`${line}\n`);
}

/** GraphQL operationName of a parsed body (object, or a batch: the first). */
export function operationNameOf(body: unknown): string | null {
  const one = Array.isArray(body) ? body[0] : body;
  if (!one || typeof one !== 'object') return null;
  const { operationName, query } = one as {
    operationName?: unknown;
    query?: unknown;
  };
  // no operationName in the body: the first named operation of the query
  const name =
    typeof operationName === 'string' && operationName
      ? operationName
      : typeof query === 'string'
        ? /^\s*(?:#[^\n]*\n\s*)*(?:query|mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)/.exec(
            query,
          )?.[1]
        : undefined;
  return typeof name === 'string' && /^[_A-Za-z][_0-9A-Za-z]{0,127}$/.test(name)
    ? name
    : null;
}

const write = (level: LogLevel, line: string) =>
  (level === 'error' || level === 'warn'
    ? process.stderr
    : process.stdout
  ).write(`${line}\n`);

export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
  /** A logger that adds `fields` to every line. */
  child(fields: Record<string, unknown>): Logger;
}

const logger = (bound: Record<string, unknown>): Logger => {
  const at =
    (level: LogLevel) =>
    (message: string, fields?: Record<string, unknown>) =>
      write(level, logLine(level, String(message), { ...bound, ...fields }));
  return {
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    child: (fields) => logger({ ...bound, ...fields }),
  };
};

/** Structured log lines (one JSON object each). */
export const log: Logger = logger({});

const CONSOLE_LEVELS: Array<[keyof Console, LogLevel]> = [
  ['log', 'info'],
  ['info', 'info'],
  ['debug', 'debug'],
  ['warn', 'warn'],
  ['error', 'error'],
];

/** Node's own warnings (`(node:7) [DEP0005] DeprecationWarning: ...`,
    `(node:7) [MONGOOSE] Warning: ...`) are printed with console.error but
    are not errors: they would inflate the Logs page's error counts. */
const NODE_WARNING = /\(node:\d+\) (?:\[[\w-]+\] )?\w*Warning:/;

/** The level of a console line: an error-level Node warning is `warn`. */
export const consoleLevel = (level: LogLevel, text: string): LogLevel =>
  level === 'error' && NODE_WARNING.test(text) ? 'warn' : level;

/**
 * Plain `console.*` inside a request prints a JSON line with the request
 * id; outside a request it prints as before. Called by the runtime when
 * request ids are on; idempotent.
 */
export function patchConsole(target: Console = console): void {
  const marks = target as unknown as Globals;
  if (marks[CONSOLE_PATCHED]) return;
  marks[CONSOLE_PATCHED] = true;
  for (const [method, level] of CONSOLE_LEVELS) {
    const original = (target[method] as (...args: unknown[]) => void).bind(
      target,
    );
    (target as unknown as Record<string, unknown>)[method] = (
      ...args: unknown[]
    ) => {
      const requestId = currentRequestId();
      if (!requestId) return original(...args);
      const text = format(...args);
      const at = consoleLevel(level, text);
      write(at, logLine(at, text, {}, requestId));
    };
  }
}
