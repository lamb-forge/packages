/**
 * `@lambforge/sdk/auth-web`: Lambforge Auth in the browser (Lambforge plan
 * 88). No Firebase import here: pass the result to your own Firebase
 * (`initializeApp(config.firebase)`, then `applyTenant(getAuth(app), config)`).
 *
 * The values are public by design - they ship in every web bundle.
 */
import { LAMBFORGE_ACCOUNTS_PROJECT } from './constants';

export { LAMBFORGE_ACCOUNTS_PROJECT };

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
}

export type SignInMode = 'popup' | 'redirect';

export interface LambforgeWebAuthConfig {
  firebase: FirebaseWebConfig;
  /** The project's tenant (Project -> Auth); null = the accounts project's own people. */
  tenantId: string | null;
  /**
   * How Google sign-in opens. `redirect` needs `authDomain` = your own host
   * with the helper files under /__/auth/ (`lambforge-auth-helpers`).
   */
  signIn: SignInMode;
}

/**
 * The config from build settings: `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`,
 * `FIREBASE_PROJECT_ID` (default: the Lambforge accounts project),
 * `FIREBASE_APP_ID`, `FIREBASE_TENANT_ID`, `FIREBASE_SIGN_IN`
 * (popup | redirect). Bundlers inline `process.env.X` only when written
 * out, so pass them: `webAuthConfig({ FIREBASE_API_KEY: process.env.FIREBASE_API_KEY, ... })`.
 */
export function webAuthConfig(env: Record<string, string | undefined>): LambforgeWebAuthConfig {
  const projectId = env.FIREBASE_PROJECT_ID?.trim() || LAMBFORGE_ACCOUNTS_PROJECT;
  const apiKey = env.FIREBASE_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new Error('Lambforge Auth: FIREBASE_API_KEY is missing (Project -> Auth shows it)');
  }
  const appId = env.FIREBASE_APP_ID?.trim();
  return {
    firebase: {
      apiKey,
      authDomain: env.FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
      projectId,
      ...(appId ? { appId } : {}),
    },
    tenantId: env.FIREBASE_TENANT_ID?.trim() || null,
    signIn: env.FIREBASE_SIGN_IN === 'redirect' ? 'redirect' : 'popup',
  };
}

/** Anything with Firebase Auth's `tenantId` (an `Auth` instance). */
export interface TenantAware {
  tenantId: string | null;
}

/** Point a Firebase `Auth` at the project's tenant. Returns the same auth. */
export function applyTenant<A extends TenantAware>(auth: A, config: Pick<LambforgeWebAuthConfig, 'tenantId'>): A {
  auth.tenantId = config.tenantId || null;
  return auth;
}
