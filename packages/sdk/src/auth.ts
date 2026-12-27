/**
 * `@lambforge/sdk/auth`: Lambforge Auth on your server - who a request is
 * from. People sign in on your project's page (`@lambforge/sdk/sign-in`) and
 * the browser sends their access token; `createTokenVerifier` checks it with
 * the page's public keys. No secret is needed for that.
 *
 * Every project's page signs with the same Lambforge key, so the issuer
 * (`https://auth.lambforge.com/p/<project id>`) is what keeps projects apart.
 */
import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';
import { defer, Observable, throwError } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { audienceIn, audienceOf, signInIssuerOf } from './constants';

export interface LambforgeAuthConfig {
  /** Your project's sign-in page (Project -> Auth -> Settings). */
  issuer: string;
  /** Only for Lambforge's own apps (issuer without `/p/...`): the app whose
      tokens are accepted. */
  clientId?: string;
  /** Only for a second, third... app of your project: whom its tokens are for
      (`<issuer>/apps/<client id>`, in the app's settings). Your first app has
      none. */
  audience?: string;
  /** Default `<issuer>/jwks.json`. Tests point it at their own keys. */
  jwksUrl?: string;
}

/** A verified person. */
export interface LambforgeIdentity {
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  /** How they signed in (google.com, password...). */
  signInProvider?: string;
  /** Seconds since epoch of the sign-in this token belongs to. */
  authTime?: number;
  /** A second factor was used for this sign-in. */
  secondFactor: boolean;
  /** For how many seconds a second step counts for the app's administrators:
      a setting of the app on Lambforge (12 hours when nobody changed it). */
  confirmSeconds: number;
  /** Two steps, and still fresh until then (seconds since epoch): let somebody
      administer while this is ahead, else ask them to confirm it is them. */
  confirmedUntil?: number;
  /** The app's own session on the sign-in page. Two apps opened from one
      sign-in share `authTime`; this tells them apart. */
  sessionId?: string;
  /** An AI (Claude, ChatGPT...) calls for this person, through one of their
      connections: there is no session and no sign-in time. */
  connection?: AiConnection;
  /** Somebody of the app's staff signed in as this person: who (their uid). */
  actor?: string;
}

/** The AI connection a token was made for. */
export interface AiConnection {
  id: string;
  /** The MCP server it is for: the project and the lambda. */
  projectId: string;
  lambda: string;
  /** `READ`: refuse every change. */
  scope: 'READ' | 'WRITE';
}

/** `keys-unavailable`: the page's public keys could not be read, so nothing is
    known about the token - answer 503, not "sign in again". */
export type AuthRefusal = 'invalid-token' | 'no-subject' | 'keys-unavailable';

/** Why a token was refused: `code` to switch on. Never contains the token. */
export class LambforgeAuthError extends Error {
  constructor(
    message: string,
    readonly code: AuthRefusal,
  ) {
    super(message);
    this.name = 'LambforgeAuthError';
  }
}

/**
 * The config from the environment: `LAMBFORGE_AUTH`, the JSON of Project ->
 * Auth, e.g. `{"issuer":"https://auth.lambforge.com/p/<project id>"}`.
 */
export function authConfigFromEnv(
  env: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } })
    .process?.env ?? {},
): LambforgeAuthConfig {
  const json = env.LAMBFORGE_AUTH?.trim();
  if (!json) throw new Error('Lambforge Auth: LAMBFORGE_AUTH is missing - copy it from Project -> Auth');
  const given = JSON.parse(json) as Partial<LambforgeAuthConfig> | null;
  const issuer = signInIssuerOf(given?.issuer, given?.clientId);
  return audienceOf(issuer) === issuer
    ? { issuer, ...(given?.audience ? { audience: given.audience } : {}) }
    : { issuer, clientId: given?.clientId };
}

/**
 * A verifier for one config: keys are fetched once and cached by jose
 * (respecting the cache headers). Emits the person, or errors with a
 * `LambforgeAuthError`.
 *
 *   const verify = createTokenVerifier(authConfigFromEnv());
 *   verify(token).subscribe(person => ...);
 *
 * It takes the ACCESS token (`auth.token()` in the browser). The ID token is
 * for the browser app only and is refused here.
 */
export function createTokenVerifier(config: LambforgeAuthConfig): (token: string) => Observable<LambforgeIdentity> {
  const issuer = signInIssuerOf(config?.issuer, config?.clientId);
  const audience = config.audience ? audienceIn(issuer, config.audience) : audienceOf(issuer, config.clientId);
  const jwks = createRemoteJWKSet(new URL(config.jwksUrl ?? `${issuer}/jwks.json`));
  return (token) =>
    defer(() => jwtVerify(token, jwks, { issuer, audience, typ: 'at+jwt', algorithms: ['RS256'] })).pipe(
      catchError((e: Error) =>
        throwError(() =>
          aboutToken(e)
            ? new LambforgeAuthError(`Token refused: ${e?.message ?? 'invalid'}`, 'invalid-token')
            : new LambforgeAuthError(`Keys not read: ${e?.message ?? 'no answer'}`, 'keys-unavailable'),
        ),
      ),
      map(({ payload }) => identityOf(payload)),
    );
}

/** What jose says about reading the keys, not about the token. */
const KEY_ERRORS = ['ERR_JOSE_GENERIC', 'ERR_JWKS_TIMEOUT', 'ERR_JWKS_INVALID'];

const aboutToken = (e: Error & { code?: string }) => !!e?.code?.startsWith('ERR_J') && !KEY_ERRORS.includes(e.code);

/** Anything but a plain WRITE may only read. */
const connectionOf = (claim: unknown): AiConnection | undefined => {
  if (!claim || typeof claim !== 'object') return undefined;
  const c = claim as Record<string, unknown>;
  return {
    id: String(c['cid'] ?? ''),
    projectId: String(c['pid'] ?? ''),
    lambda: String(c['lambda'] ?? ''),
    scope: c['scope'] === 'WRITE' ? 'WRITE' : 'READ',
  };
};

/** A page that does not say yet. */
const CONFIRM_SECONDS = 12 * 3600;

const identityOf = (payload: JWTPayload): LambforgeIdentity => {
  if (!payload.sub) throw new LambforgeAuthError('Token without subject', 'no-subject');
  const amr = payload['amr'];
  const authTime = Number(payload['auth_time']);
  const secondFactor = Array.isArray(amr) && amr.includes('mfa');
  const confirmSeconds = Number(payload['confirm_max_age']) || CONFIRM_SECONDS;
  const connection = connectionOf(payload['lf_mcp']);
  const actor = (payload['act'] as { sub?: unknown } | undefined)?.sub;
  return {
    uid: payload.sub,
    email: payload['email'] as string | undefined,
    emailVerified: payload['email_verified'] === true,
    name: payload['name'] as string | undefined,
    picture: payload['picture'] as string | undefined,
    signInProvider: payload['idp'] as string | undefined,
    authTime: Number.isFinite(authTime) ? authTime : undefined,
    secondFactor,
    confirmSeconds,
    ...(secondFactor && authTime > 0 && !connection ? { confirmedUntil: authTime + confirmSeconds } : {}),
    ...(typeof payload['sid'] === 'string' ? { sessionId: payload['sid'] } : {}),
    ...(connection ? { connection } : {}),
    ...(typeof actor === 'string' && actor ? { actor } : {}),
  };
};
