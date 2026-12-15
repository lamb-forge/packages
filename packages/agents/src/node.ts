import { createHmac, createPublicKey, KeyObject, timingSafeEqual, verify } from 'node:crypto';
import { defer, from, Observable, of, throwError } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';

import { LambforgeError } from './errors';
import { DEFAULT_URL } from './http';
import { WebhookEvent } from './types';

/**
 * Node only (`@lambforge/agents/node`): check the identity Lambforge sends
 * to your MCP server for `signed` agents - `Authorization: Bearer <JWT>`,
 * ES256, signed with a key published at <url>/agents/jwks.json.
 */

export interface AgentAssertion {
  /** your visitor's id (`anon:<device>` for anonymous visitors) */
  subject: string;
  projectId: string;
  agent: { id: string; name: string };
  conversationId: string;
  anonymous: boolean;
  /** the claims your server put on the session */
  claims: Record<string, unknown>;
  expiresAt: Date;
}

export interface VerifyOptions {
  /** your project's id - assertions for other projects are refused */
  projectId: string;
  /** your MCP server's URL as Lambforge calls it (checked when given) */
  audience?: string;
  /** default https://api.lambforge.com/agents/jwks.json */
  jwksUrl?: string;
  /** seconds of clock skew allowed, default 30 */
  clockTolerance?: number;
}

interface Jwk {
  kid?: string;
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  use?: string;
}

const JWKS_TTL_MS = 10 * 60_000;
const jwksCache = new Map<string, { at: number; keys: Jwk[] }>();

const b64json = (part: string) =>
  JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

function jwks$(url: string, fresh: boolean): Observable<Jwk[]> {
  const cached = jwksCache.get(url);
  if (!fresh && cached && Date.now() - cached.at < JWKS_TTL_MS) {
    return of(cached.keys);
  }
  return defer(() => from(fetch(url))).pipe(
    switchMap((res) => {
      if (res.status !== 200) {
        throw new LambforgeError(`JWKS answered ${res.status}`, 'network');
      }
      return from(res.json() as Promise<{ keys?: Jwk[] }>);
    }),
    map((body) => {
      const keys = (body.keys ?? []).filter((k) => !k.use || k.use === 'sig');
      jwksCache.set(url, { at: Date.now(), keys });
      return keys;
    }),
  );
}

const keyOf = (keys: Jwk[], kid?: string): KeyObject | null => {
  const jwk = kid ? keys.find((k) => k.kid === kid) : keys.length === 1 ? keys[0] : null;
  return jwk ? createPublicKey({ key: jwk as never, format: 'jwk' }) : null;
};

/** Verifies an assertion (with or without `Bearer `); errors `unauthorized`. */
export function verifyAgentAssertion(
  authorization: string,
  options: VerifyOptions,
): Observable<AgentAssertion> {
  const refuse = (why: string) =>
    throwError(() => new LambforgeError(`agent-assertion: ${why}`, 'unauthorized'));
  const token = String(authorization ?? '').replace(/^Bearer\s+/i, '').trim();
  const parts = token.split('.');
  if (parts.length !== 3) return refuse('not a JWT');
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = b64json(parts[0]);
    payload = b64json(parts[1]);
  } catch {
    return refuse('not a JWT');
  }
  if (header.alg !== 'ES256') return refuse('unexpected algorithm');
  const url = options.jwksUrl ?? `${DEFAULT_URL}/agents/jwks.json`;
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature = Buffer.from(parts[2], 'base64url');

  return jwks$(url, false).pipe(
    // a key we have not seen yet: the keys may have rotated - fetch once more
    switchMap((keys) =>
      keyOf(keys, header.kid)
        ? of(keys)
        : jwks$(url, true),
    ),
    switchMap((keys) => {
      const key = keyOf(keys, header.kid);
      if (!key) return refuse('unknown signing key');
      const ok = verify(
        'sha256',
        signed,
        { key, dsaEncoding: 'ieee-p1363' },
        signature,
      );
      if (!ok) return refuse('bad signature');
      const now = Math.floor(Date.now() / 1000);
      const skew = options.clockTolerance ?? 30;
      if (payload.iss !== 'lambforge') return refuse('wrong issuer');
      if (payload.typ !== 'agent-assertion') return refuse('not an agent assertion');
      if (typeof payload.exp !== 'number' || payload.exp + skew < now) {
        return refuse('expired');
      }
      if (typeof payload.nbf === 'number' && payload.nbf - skew > now) {
        return refuse('not valid yet');
      }
      if (payload.pid !== options.projectId) return refuse('another project');
      if (options.audience) {
        const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
        if (!aud.includes(options.audience)) return refuse('another audience');
      }
      const agent = (payload.agent ?? {}) as { id?: string; name?: string };
      return of<AgentAssertion>({
        subject: String(payload.sub ?? ''),
        projectId: String(payload.pid),
        agent: { id: String(agent.id ?? ''), name: String(agent.name ?? '') },
        conversationId: String(payload.conversation ?? ''),
        anonymous: payload.anonymous === true,
        claims: (payload.claims ?? {}) as Record<string, unknown>,
        expiresAt: new Date((payload.exp as number) * 1000),
      });
    }),
  );
}

// ------------------------------------------------------------- webhooks

/** The headers Lambforge signs a webhook POST with (plan 67 F). */
export const WEBHOOK_HEADERS = {
  id: 'lambforge-webhook-id',
  timestamp: 'lambforge-webhook-timestamp',
  signature: 'lambforge-webhook-signature',
} as const;

/** Node's `req.headers`, a fetch `Headers`, or a plain object. */
export type WebhookHeaders =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

export interface VerifyWebhookOptions {
  /** the RAW request body, exactly as received (not re-serialised JSON) */
  body: string | Buffer | Uint8Array;
  headers: WebhookHeaders;
  /** the webhook's secret (`whsec_...`, shown when it was created / rotated) */
  secret: string;
  /** refuse older (or future) timestamps, default 300 s; 0 = no check */
  toleranceSeconds?: number;
  /** for tests: the current unix time in seconds */
  now?: number;
}

const header = (headers: WebhookHeaders, name: string): string | undefined => {
  if (typeof (headers as { get?: unknown }).get === 'function') {
    return (headers as { get(n: string): string | null }).get(name) ?? undefined;
  }
  const record = headers as Record<string, string | string[] | undefined>;
  const key = Object.keys(record).find((k) => k.toLowerCase() === name);
  const value = key === undefined ? undefined : record[key];
  return Array.isArray(value) ? value[0] : value;
};

const webhookRefusal = (why: string) =>
  new LambforgeError(`webhook-invalid: ${why}`, 'webhook-invalid');

const hmacHex = (secret: string, timestamp: string, body: string) =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

/**
 * Check a webhook POST from Lambforge and return its event: HMAC-SHA256
 * (the secret) over `<timestamp>.<raw body>`, compared in constant time,
 * and a timestamp within `toleranceSeconds`. Throws a LambforgeError with
 * the code `webhook-invalid` (and a hint) when anything is off - answer
 * 400 then. Dedupe by `event.id`: a retry carries the same id.
 */
export function verifyWebhook(options: VerifyWebhookOptions): WebhookEvent {
  const { secret, toleranceSeconds = 300 } = options;
  if (!secret) throw webhookRefusal('no secret given');
  const body =
    typeof options.body === 'string'
      ? options.body
      : Buffer.from(options.body ?? '').toString('utf8');
  const timestamp = header(options.headers ?? {}, WEBHOOK_HEADERS.timestamp);
  const signature = header(options.headers ?? {}, WEBHOOK_HEADERS.signature);
  if (!timestamp || !/^\d+$/.test(timestamp)) throw webhookRefusal('missing timestamp header');
  if (!signature) throw webhookRefusal('missing signature header');
  if (toleranceSeconds > 0) {
    const now = options.now ?? Math.floor(Date.now() / 1000);
    if (Math.abs(now - Number(timestamp)) > toleranceSeconds) {
      throw webhookRefusal('timestamp outside the tolerance (a replay, or a wrong clock)');
    }
  }
  const expected = Buffer.from(hmacHex(secret, timestamp, body), 'hex');
  // `v1=<hex>`, possibly several (comma or space separated)
  const candidates = signature
    .split(/[\s,]+/)
    .map((part) => part.match(/^v1=([0-9a-f]+)$/i)?.[1])
    .filter((hex): hex is string => !!hex && hex.length === expected.length * 2);
  const ok = candidates.some((hex) => timingSafeEqual(Buffer.from(hex, 'hex'), expected));
  if (!ok) throw webhookRefusal('signature does not match');
  try {
    return JSON.parse(body) as WebhookEvent;
  } catch {
    throw webhookRefusal('the body is not JSON');
  }
}

/**
 * The headers Lambforge would send with `body` - for your own tests of a
 * webhook endpoint (pair it with `verifyWebhook`).
 */
export function signWebhook(options: {
  body: string;
  secret: string;
  /** unix seconds, default now */
  timestamp?: number;
  id?: string;
}): Record<string, string> {
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  return {
    'content-type': 'application/json',
    'user-agent': 'Lambforge-Webhooks/1',
    [WEBHOOK_HEADERS.id]: options.id ?? (JSON.parse(options.body)?.id ?? ''),
    [WEBHOOK_HEADERS.timestamp]: timestamp,
    [WEBHOOK_HEADERS.signature]: `v1=${hmacHex(options.secret, timestamp, options.body)}`,
  };
}

export * from './index';
