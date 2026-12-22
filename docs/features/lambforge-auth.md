# lambforge-auth (SDK slice)

Canonical: graphql-server `docs/features/lambforge-auth.md` (plan 88). The SDK part: `@lambforge/sdk/auth` (server token check, tenant-aware), `/auth-web` (Firebase web config + tenant), `/auth-helpers` + bin `lambforge-auth-helpers` (self-hosted /__/auth helper pages; Lambforge's static host types files by extension, so pages are `<name>/index.html` with absolute script paths), `/mcp-connections` (AI connections client, ID token as an argument). Tests: `packages/sdk/test/auth.test.ts`.

Since 0.1.12: `/sign-in` (browser, no Firebase) for the project's page on auth.lambforge.com (graphql-server plan 89, `docs/features/hosted-sign-in.md`), and `/auth` checks its access tokens (`issuer`). All projects share one signing key, so the issuer check is what keeps them apart (`hostedIssuerOf`). Tests: `packages/sdk/test/sign-in.test.ts`.

Lambforge's own apps (graphql-server plan 92) use the host's root as issuer and their name as `clientId`: many apps, one issuer, so `aud` (`<issuer>/apps/<app>`) keeps them apart and the root without an app's name is refused (`signInIssuerOf`, `audienceOf`).
