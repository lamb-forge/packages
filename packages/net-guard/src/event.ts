/**
 * A refused request to a private / internal address, as a plain event
 * object for a security log - no storage here: insert it where your
 * service keeps such events. It names the tool and the host, never the
 * URL's path, query, headers or body (they can carry secrets, and the host
 * is what an investigation needs).
 */

export interface SsrfEventInput {
  /** The service that refused (`sandbox`, `link-preview`...). */
  service: string;
  /** What was asked to make the request (`httpGet`, `webhook`...). */
  tool: string;
  /** The refused URL (only its host is kept) - or give `host`. */
  url?: string | URL;
  host?: string;
  userId?: string | null;
  projectId?: string | null;
  clientIp?: string | null;
  country?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  /** How the call came in (`mcp`, `api`...). */
  via?: string | null;
  at?: Date;
  /** Project ids that do not match are dropped (null). Default a 24-hex
      MongoDB ObjectId; ObjectIds are lower-cased. */
  projectIdPattern?: RegExp;
}

export interface SsrfEvent {
  kind: 'ssrf-blocked';
  service: string;
  /** `<tool> <host>` - never the path or query. */
  where: string;
  outcome: 'refused';
  userId: string | null;
  projectId: string | null;
  clientIp?: string;
  country?: string;
  userAgent?: string;
  requestId?: string;
  via?: string;
  at: Date;
}

const OBJECT_ID = /^[0-9a-f]{24}$/i;

const hostOf = (input: SsrfEventInput): string => {
  let host = input.host ?? '';
  if (!host && input.url) {
    try {
      host = (input.url instanceof URL ? input.url : new URL(String(input.url))).hostname;
    } catch {
      host = '?';
    }
  }
  return host.replace(/^\[|\]$/g, '').toLowerCase().slice(0, 80) || '?';
};

const short = (v: string | null | undefined, max: number) =>
  v === undefined || v === null || v === '' ? undefined : String(v).slice(0, max);

/** The `security_event`-shaped record of one refusal. */
export function ssrfEventOf(input: SsrfEventInput): SsrfEvent {
  const pattern = input.projectIdPattern ?? OBJECT_ID;
  const pid = input.projectId ? String(input.projectId) : '';
  const event: SsrfEvent = {
    kind: 'ssrf-blocked',
    service: String(input.service).slice(0, 60),
    where: `${String(input.tool).slice(0, 38)} ${hostOf(input)}`.slice(0, 120),
    outcome: 'refused',
    userId: input.userId ? String(input.userId).slice(0, 64) : null,
    projectId: pid && pattern.test(pid) ? (OBJECT_ID.test(pid) ? pid.toLowerCase() : pid) : null,
    clientIp: short(input.clientIp, 64),
    country: short(input.country, 8),
    userAgent: short(input.userAgent, 200),
    requestId: short(input.requestId, 100),
    via: short(input.via, 20),
    at: input.at ?? new Date(),
  };
  for (const k of Object.keys(event) as Array<keyof SsrfEvent>) {
    if (event[k] === undefined) delete event[k];
  }
  return event;
}

/** The user id in a JSON user header (`user_id`, `id` or `_id`), or null
    for a missing / broken header. */
export function userIdFromHeader(header?: string | null): string | null {
  if (!header) return null;
  try {
    const user = JSON.parse(header) as Record<string, unknown>;
    const id = user?.user_id ?? user?.id ?? user?._id ?? null;
    return id === null || id === undefined ? null : String(id).slice(0, 64);
  } catch {
    return null;
  }
}

/** The throttle key of an event: who (user, else client IP) + where. */
export const throttleKeyOf = (event: Pick<SsrfEvent, 'userId' | 'clientIp' | 'where'>): string =>
  `${event.userId ?? event.clientIp ?? '?'}|${event.where}`;

export interface Throttle {
  /** True = record it now (the first time for this key in the window). */
  shouldRecord(key: string, nowMs?: number): boolean;
  clear(): void;
}

/**
 * At most one event per key per `windowMs` (default 60 s): a loop over
 * 10 000 internal addresses is one line per host, not a flood. Remembers
 * up to `maxKeys` keys (then starts over), so memory stays bounded.
 */
export function createThrottle(windowMs = 60_000, maxKeys = 5_000): Throttle {
  const seen = new Map<string, number>();
  return {
    shouldRecord(key, nowMs = Date.now()) {
      const last = seen.get(key);
      if (last !== undefined && nowMs - last < windowMs) return false;
      if (seen.size >= maxKeys) seen.clear();
      seen.set(key, nowMs);
      return true;
    },
    clear: () => seen.clear(),
  };
}
