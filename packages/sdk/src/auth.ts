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

import { audienceOf, signInIssuerOf } from './constants';

export interface LambforgeAuthConfig {
  /** Your project's sign-in page (Project -> Auth -> Settings). */
  issuer: string;
  /** Only for Lambforge's own apps (issuer without `/p/...`): the app whose
      tokens are accepted. */
  clientId?: string;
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
  /** The app's own session on the sign-in page. Two apps opened from one
      sign-in share `authTime`; this tells them apart. */
  sessionId?: string;
}

export type AuthRefusal = 'invalid-token' | 'no-subject';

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
  // a project's issuer already names its one app
  return audienceOf(issuer) === issuer ? { issuer } : { issuer, clientId: given?.clientId };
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
  const audience = audienceOf(issuer, config.clientId);
  const jwks = createRemoteJWKSet(new URL(config.jwksUrl ?? `${issuer}/jwks.json`));
  return (token) =>
    defer(() => jwtVerify(token, jwks, { issuer, audience, typ: 'at+jwt', algorithms: ['RS256'] })).pipe(
      catchError((e: Error) =>
        throwError(() => new LambforgeAuthError(`Token refused: ${e?.message ?? 'invalid'}`, 'invalid-token')),
      ),
      map(({ payload }) => identityOf(payload)),
    );
}

const identityOf = (payload: JWTPayload): LambforgeIdentity => {
  if (!payload.sub) throw new LambforgeAuthError('Token without subject', 'no-subject');
  const amr = payload['amr'];
  const authTime = Number(payload['auth_time']);
  return {
    uid: payload.sub,
    email: payload['email'] as string | undefined,
    emailVerified: payload['email_verified'] === true,
    name: payload['name'] as string | undefined,
    picture: payload['picture'] as string | undefined,
    signInProvider: payload['idp'] as string | undefined,
    authTime: Number.isFinite(authTime) ? authTime : undefined,
    secondFactor: Array.isArray(amr) && amr.includes('mfa'),
    ...(typeof payload['sid'] === 'string' ? { sessionId: payload['sid'] } : {}),
  };
};
