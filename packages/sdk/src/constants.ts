/** Dependency-free constants (no jose, no @lambforge/agents), so the
    browser entries (auth-web, mcp-connections) stay small. */

/** Lambforge's accounts project: every Lambforge Auth tenant lives here. */
export const LAMBFORGE_ACCOUNTS_PROJECT = 'graphql-server-9e3db';

/** Google's public keys for Firebase ID tokens. */
export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export const LAMBFORGE_API_URL = 'https://api.lambforge.com';
