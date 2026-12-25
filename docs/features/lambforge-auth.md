# lambforge-auth (SDK slice)

Canonical: graphql-server `docs/features/lambforge-auth.md` and `hosted-sign-in.md`. One way to sign in, no Firebase (since 0.2.0):

- `/sign-in` (browser): OpenID Connect, code + PKCE, against the project's page on auth.lambforge.com.
  A sign-in on its way (state, nonce, verifier, `returnTo`) is in localStorage under its `state`, for an hour, taken once:
  Android opens the return address in the window of the installed app, which has another sessionStorage than the tab.
- `/auth` (server): `createTokenVerifier` checks the page's access token. All projects share one signing key, so the issuer check (`hostedIssuerOf`) is what keeps them apart.
- `/mcp-connections`: the AI connections client; the person's token goes as an argument.
- `lf.auth` (`auth-users.ts`): the project's people with an API key.

Lambforge's own apps (graphql-server plan 92) use the host's root as issuer and their name as `clientId`: many apps, one issuer, so `aud` (`<issuer>/apps/<app>`) keeps them apart and the root without an app's name is refused (`signInIssuerOf`, `audienceOf`).

A project may have several apps (graphql-server plan 97). The first one's tokens are for the issuer itself, as always; every further one has `audience` = `<issuer>/apps/<client id>` in its settings (`audienceIn` takes only an app of the same issuer).

Tests: `packages/sdk/test/{sign-in,auth-users,mcp-connections}.test.ts`.
