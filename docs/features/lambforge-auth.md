# lambforge-auth (SDK slice)

Canonical: graphql-server `docs/features/lambforge-auth.md` (plan 88). The SDK part: `@lambforge/sdk/auth` (server token check, tenant-aware), `/auth-web` (Firebase web config + tenant), `/auth-helpers` + bin `lambforge-auth-helpers` (self-hosted /__/auth helper pages; Lambforge's static host types files by extension, so pages are `<name>/index.html` with absolute script paths), `/mcp-connections` (AI connections client, ID token as an argument). Tests: `packages/sdk/test/auth.test.ts`.
