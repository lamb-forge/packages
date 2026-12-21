/**
 * `@lambforge/sdk/auth`: Lambforge Auth on your server - check the ID token
 * of a person of your project (Lambforge plan 88).
 *
 * Lambforge Auth keeps a project's people as a TENANT of the Lambforge
 * accounts Firebase project. Their ID tokens are signed by Google's
 * `securetoken` keys like any Firebase token, with the same `iss` / `aud`
 * as the accounts project's own people - only `firebase.tenant` tells them
 * apart. So a check must always look at the tenant:
 *
 * - `tenantId` set: only that tenant's people;
 * - `tenantId` unset: only people WITHOUT a tenant (every app's tenant is
 *   refused).
 *
 * No service account is needed: the public JWKS is enough.
 */
import { createRemoteJWKSet, JWTPayload, jwtVerify } from 'jose';
import { defer, Observable, throwError } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { authSettingsOf, FIREBASE_JWKS_URL, LAMBFORGE_ACCOUNTS_PROJECT, LambforgeAuthSettings } from './constants';

export { authSettingsOf, FIREBASE_JWKS_URL, LAMBFORGE_ACCOUNTS_PROJECT };
export type { LambforgeAuthSettings };

export interface LambforgeAuthConfig {
  /** Firebase project whose tokens are accepted (`aud` / `iss`); default
      the Lambforge accounts project. */
  projectId?: string;
  /** The tenant whose people are accepted; unset = people without a tenant. */
  tenantId?: string;
  /** Default: Google's securetoken JWKS. Tests point it at their own keys. */
  jwksUrl?: string;
}

/** A verified person. */
export interface LambforgeIdentity {
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  /** The tenant the person belongs to (null = none). */
  tenantId: string | null;
  /** `firebase.sign_in_provider` (google.com, password, custom...). */
  signInProvider?: string;
  /** Seconds since epoch of the sign-in this token belongs to. */
  authTime?: number;
  /** A second factor was used for this sign-in. */
  secondFactor: boolean;
}

export type AuthRefusal = 'invalid-token' | 'no-subject' | 'other-tenant';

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

/** The tenant of a token's `firebase` claim, or null. */
export const tenantOf = (firebase: unknown): string | null => {
  const tenant = (firebase as { tenant?: unknown } | null | undefined)?.tenant;
  return typeof tenant === 'string' && tenant ? tenant : null;
};

/** The token's tenant is the expected one (both none counts). */
export const tenantAllowed = (firebase: unknown, expected?: string | null): boolean =>
  tenantOf(firebase) === (expected || null);

/**
 * The config from the environment: `LAMBFORGE_AUTH` (the settings JSON of
 * Project -> Auth), or `FIREBASE_PROJECT_ID` (default: the Lambforge
 * accounts project) + `FIREBASE_TENANT_ID`; `FIREBASE_JWKS_URL` for tests.
 */
export function authConfigFromEnv(
  env: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } })
    .process?.env ?? {},
): LambforgeAuthConfig {
  const json = env.LAMBFORGE_AUTH?.trim();
  const tenantId = json ? authSettingsOf(json).tenantId.trim() : env.FIREBASE_TENANT_ID?.trim();
  const jwksUrl = env.FIREBASE_JWKS_URL?.trim();
  return {
    projectId: env.FIREBASE_PROJECT_ID?.trim() || LAMBFORGE_ACCOUNTS_PROJECT,
    ...(tenantId ? { tenantId } : {}),
    ...(jwksUrl ? { jwksUrl } : {}),
  };
}

/** The identity in a verified payload, or the refusal. */
export function identityOf(payload: JWTPayload, tenantId?: string | null): LambforgeIdentity {
  if (!payload.sub) {
    throw new LambforgeAuthError('Firebase token without subject', 'no-subject');
  }
  const firebase = payload['firebase'] as
    | { tenant?: string; sign_in_provider?: string; sign_in_second_factor?: string }
    | undefined;
  if (!tenantAllowed(firebase, tenantId)) {
    throw new LambforgeAuthError('Firebase token of another tenant', 'other-tenant');
  }
  const authTime = Number(payload['auth_time']);
  return {
    uid: payload.sub,
    email: payload['email'] as string | undefined,
    emailVerified: payload['email_verified'] === true,
    name: payload['name'] as string | undefined,
    picture: payload['picture'] as string | undefined,
    tenantId: tenantOf(firebase),
    signInProvider: firebase?.sign_in_provider,
    authTime: Number.isFinite(authTime) ? authTime : undefined,
    secondFactor: !!firebase?.sign_in_second_factor,
  };
}

/**
 * A verifier for one config: keys are fetched once and cached by jose
 * (respecting the cache headers). Emits the identity, or errors with a
 * `LambforgeAuthError`.
 *
 *   const verify = createIdTokenVerifier(authConfigFromEnv());
 *   verify(token).subscribe(person => ...);
 */
export function createIdTokenVerifier(
  config: LambforgeAuthConfig,
): (token: string) => Observable<LambforgeIdentity> {
  const projectId = config?.projectId || LAMBFORGE_ACCOUNTS_PROJECT;
  const jwks = createRemoteJWKSet(new URL(config.jwksUrl ?? FIREBASE_JWKS_URL));
  return (token: string) =>
    defer(() =>
      jwtVerify(token, jwks, {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      }),
    ).pipe(
      catchError((e: Error) =>
        throwError(() => new LambforgeAuthError(`Firebase token refused: ${e?.message ?? 'invalid'}`, 'invalid-token')),
      ),
      map(({ payload }) => identityOf(payload, config.tenantId)),
    );
}

/** One-off check (a verifier per call - prefer `createIdTokenVerifier`). */
export const verifyIdToken = (token: string, config: LambforgeAuthConfig): Observable<LambforgeIdentity> =>
  createIdTokenVerifier(config)(token);

// The server side of the project's people (API key, scope auth:users).
export { AuthUsersApi } from './auth-users';
export type { AuthCustomToken, AuthStatus, AuthUser, AuthUserPage, NewAuthUser } from './auth-users';
