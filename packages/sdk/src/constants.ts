/** Dependency-free constants (no jose, no @lambforge/agents), so the
    browser entries (auth-web, mcp-connections) stay small. */

/** Lambforge's accounts project: every Lambforge Auth tenant lives here. */
export const LAMBFORGE_ACCOUNTS_PROJECT = 'graphql-server-9e3db';

/** Google's public keys for Firebase ID tokens. */
export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export const LAMBFORGE_API_URL = 'https://api.lambforge.com';

/** The accounts project's public web settings (ship in every browser app). */
export const LAMBFORGE_WEB_API_KEY = 'AIzaSyBIVE_Fj_cWeqM3_UcY0waucHfdj4ENf3U';
export const LAMBFORGE_WEB_APP_ID = '1:962894804196:web:ced2957e403596c1a728f1';
/** Where Google sign-in returns when the app has no host of its own. */
export const LAMBFORGE_AUTH_DOMAIN = 'lambforge.com';

/**
 * Everything an app needs - the JSON Project -> Auth shows:
 *   { "tenantId": "myapp-x7k2q", "authDomain": "myapp.lambforge.app" }
 */
export interface LambforgeAuthSettings {
  /** The project's tenant (Project -> Auth). */
  tenantId: string;
  /** The host Google sign-in returns to (default lambforge.com). */
  authDomain?: string;
  /** How Google sign-in opens (default popup). */
  signIn?: 'popup' | 'redirect';
}

/** Settings from an object or its JSON text (e.g. env LAMBFORGE_AUTH). */
export function authSettingsOf(input: LambforgeAuthSettings | string | null | undefined): LambforgeAuthSettings {
  const value = typeof input === 'string' ? (JSON.parse(input) as LambforgeAuthSettings) : input;
  if (!value || typeof value.tenantId !== 'string' || !value.tenantId.trim()) {
    throw new Error('Lambforge Auth: tenantId is missing - copy the settings from Project -> Auth');
  }
  return value;
}

/**
 * The issuer of a project's sign-in page (plan 89), checked: https, or http on
 * localhost, and exactly `<host>/p/<project id>`. The project id is what keeps
 * projects apart: every issuer signs with the same Lambforge key.
 */
export function hostedIssuerOf(value: unknown): string {
  const issuer = String(value ?? '').trim().replace(/\/+$/, '');
  if (!/^(https:\/\/[a-z0-9.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)\/p\/[a-f0-9]{24}$/.test(issuer)) {
    throw new Error('Lambforge sign-in: issuer is missing or wrong - copy it from Project -> Auth -> Settings');
  }
  return issuer;
}

/** Lambforge's own accounts, for Lambforge's own apps (Lambforge plan 92):
    the root of the host, no `/p/<project id>`. */
const ACCOUNTS_ISSUER = /^(https:\/\/[a-z0-9.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

/**
 * The issuer a client signs in with. At the root live many apps, told apart
 * only by the client id - so there it must be an app's name, and a project's
 * `lfacl_...` next to it means that `/p/<project id>` was lost on the way.
 */
export function signInIssuerOf(value: unknown, clientId: unknown): string {
  const issuer = String(value ?? '').trim().replace(/\/+$/, '');
  return ACCOUNTS_ISSUER.test(issuer) && /^[a-z][a-z0-9-]{1,30}$/.test(String(clientId ?? ''))
    ? issuer
    : hostedIssuerOf(issuer);
}

/** Whom an access token of the issuer is for: a project has one app, the
    accounts have many and a token of one opens no other. */
export const audienceOf = (issuer: string, clientId?: string): string =>
  ACCOUNTS_ISSUER.test(issuer) ? `${issuer}/apps/${clientId}` : issuer;
