/** Dependency-free constants (no jose, no @lambforge/agents), so the
    browser entries (sign-in, mcp-connections) stay small. */

export const LAMBFORGE_API_URL = 'https://api.lambforge.com';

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

/** Whom an access token of the issuer is for: the project's first app, or one
    app of Lambforge's accounts. A token of one app opens no other. */
export const audienceOf = (issuer: string, clientId?: string): string =>
  ACCOUNTS_ISSUER.test(issuer) ? `${issuer}/apps/${clientId}` : issuer;

/** A project's second, third... app says itself whom its tokens are for: one
    app of this issuer, nothing else. */
export function audienceIn(issuer: string, value: string): string {
  const audience = value.trim();
  const app = audience.startsWith(`${issuer}/apps/`) ? audience.slice(`${issuer}/apps/`.length) : '';
  if (!/^[a-z][a-z0-9_-]{1,60}$/.test(app)) {
    throw new Error("Lambforge sign-in: audience is not an app of this issuer - copy it from the app's settings");
  }
  return audience;
}
