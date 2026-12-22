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
 * People who sign in on the project's page (`@lambforge/sdk/sign-in`, plan 89)
 * bring an access token of the project's own issuer instead: set `issuer`.
 *
 * No service account is needed: the public JWKS is enough.
 */
import { createRemoteJWKSet, decodeJwt, JWTPayload, jwtVerify } from 'jose';
import { defer, Observable, throwError } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { audienceOf, authSettingsOf, hostedIssuerOf, signInIssuerOf, FIREBASE_JWKS_URL, LAMBFORGE_ACCOUNTS_PROJECT, LambforgeAuthSettings } from './constants';

export { authSettingsOf, hostedIssuerOf, FIREBASE_JWKS_URL, LAMBFORGE_ACCOUNTS_PROJECT };
export type { LambforgeAuthSettings };

export interface LambforgeAuthConfig {
  /** Firebase project whose tokens are accepted (`aud` / `iss`); default
      the Lambforge accounts project. */
  projectId?: string;
  /** The tenant whose people are accepted; unset = people without a tenant
      (with `issuer` set: unset = no Firebase token at all). */
  tenantId?: string;
  /** The issuer of the project's sign-in page: accept its access tokens.
      With `tenantId` too, both kinds are accepted (while an app moves). */
  issuer?: string;
  /** Only for Lambforge's own apps (issuer without `/p/...`): the app whose
      tokens are accepted. */
  clientId?: string;
  /** Default: Google's securetoken JWKS, for the issuer `<issuer>/jwks.json`.
      Tests point it at their own keys. */
  jwksUrl?: string;
}

/** A verified person. */
export interface LambforgeIdentity {
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
  /** The tenant the person belongs to (null = none, or signed in on the
      project's page: the issuer already names the project). */
  tenantId: string | null;
  /** `firebase.sign_in_provider` (google.com, password, custom...). */
  signInProvider?: string;
  /** Seconds since epoch of the sign-in this token belongs to. */
  authTime?: number;
  /** A second factor was used for this sign-in. */
  secondFactor: boolean;
  /** The app's own session on the sign-in page (none with Firebase). Two apps
      opened from one sign-in share `authTime`; this tells them apart. */
  sessionId?: string;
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
 * Project -> Auth: `tenantId`, or `issuer` of the sign-in page, or both), or
 * `FIREBASE_PROJECT_ID` (default: the Lambforge
 * accounts project) + `FIREBASE_TENANT_ID`; `FIREBASE_JWKS_URL` for tests.
 */
export function authConfigFromEnv(
  env: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } })
    .process?.env ?? {},
): LambforgeAuthConfig {
  const json = env.LAMBFORGE_AUTH?.trim();
  const jwksUrl = env.FIREBASE_JWKS_URL?.trim();
  const page = json ? (JSON.parse(json) as PageSettings | null) : null;
  if (page?.issuer) {
    const tenant = page.tenantId?.trim();
    const issuer = signInIssuerOf(page.issuer, page.clientId);
    return {
      issuer,
      // a project's issuer already names its one app
      ...(audienceOf(issuer) !== issuer ? { clientId: page.clientId } : {}),
      ...(tenant ? { projectId: LAMBFORGE_ACCOUNTS_PROJECT, tenantId: tenant } : {}),
      ...(jwksUrl ? { jwksUrl } : {}),
    };
  }
  const tenantId = json ? authSettingsOf(json).tenantId.trim() : env.FIREBASE_TENANT_ID?.trim();
  return {
    projectId: env.FIREBASE_PROJECT_ID?.trim() || LAMBFORGE_ACCOUNTS_PROJECT,
    ...(tenantId ? { tenantId } : {}),
    ...(jwksUrl ? { jwksUrl } : {}),
  };
}

type PageSettings = Pick<LambforgeAuthConfig, 'issuer' | 'tenantId' | 'clientId'>;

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
  if (!config?.issuer) return firebaseVerifier(config);
  const issuer = signInIssuerOf(config.issuer, config.clientId);
  const page = pageVerifier(issuer, audienceOf(issuer, config.clientId), config.jwksUrl);
  // `issuer` alone never opens the door to Firebase tokens: an unset tenant
  // means every Lambforge account there
  const firebase = config.tenantId ? firebaseVerifier(config) : null;
  return (token: string) =>
    defer(() => (firebase && issuerClaim(token) !== issuer ? firebase(token) : page(token)));
}

/** Only to pick the check: the check itself verifies it. */
const issuerClaim = (token: string): string | undefined => {
  try {
    return decodeJwt(token).iss;
  } catch {
    return undefined;
  }
};

const refused = (e: Error) =>
  throwError(() => new LambforgeAuthError(`Token refused: ${e?.message ?? 'invalid'}`, 'invalid-token'));

function firebaseVerifier(config: LambforgeAuthConfig): (token: string) => Observable<LambforgeIdentity> {
  const projectId = config?.projectId || LAMBFORGE_ACCOUNTS_PROJECT;
  const jwks = createRemoteJWKSet(new URL(config?.jwksUrl ?? FIREBASE_JWKS_URL));
  return (token) =>
    defer(() =>
      jwtVerify(token, jwks, {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      }),
    ).pipe(
      catchError(refused),
      map(({ payload }) => identityOf(payload, config?.tenantId)),
    );
}

/** The access token of the project's sign-in page. The ID token is for the
    browser app only (`aud` = the client id) and is refused here. */
function pageVerifier(issuer: string, audience: string, jwksUrl?: string): (token: string) => Observable<LambforgeIdentity> {
  const jwks = createRemoteJWKSet(new URL(jwksUrl ?? `${issuer}/jwks.json`));
  return (token) =>
    defer(() => jwtVerify(token, jwks, { issuer, audience, typ: 'at+jwt', algorithms: ['RS256'] })).pipe(
      catchError(refused),
      map(({ payload }) => pageIdentityOf(payload)),
    );
}

const pageIdentityOf = (payload: JWTPayload): LambforgeIdentity => {
  if (!payload.sub) throw new LambforgeAuthError('Token without subject', 'no-subject');
  const amr = payload['amr'];
  const authTime = Number(payload['auth_time']);
  return {
    uid: payload.sub,
    email: payload['email'] as string | undefined,
    emailVerified: payload['email_verified'] === true,
    name: payload['name'] as string | undefined,
    picture: payload['picture'] as string | undefined,
    tenantId: null,
    signInProvider: payload['idp'] as string | undefined,
    authTime: Number.isFinite(authTime) ? authTime : undefined,
    secondFactor: Array.isArray(amr) && amr.includes('mfa'),
    ...(typeof payload['sid'] === 'string' ? { sessionId: payload['sid'] } : {}),
  };
};

/** One-off check (a verifier per call - prefer `createIdTokenVerifier`). */
export const verifyIdToken = (token: string, config: LambforgeAuthConfig): Observable<LambforgeIdentity> =>
  createIdTokenVerifier(config)(token);

// The server side of the project's people (API key, scope auth:users).
