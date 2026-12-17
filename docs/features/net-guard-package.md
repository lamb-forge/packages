# net-guard-package

**Status:** 0.0.1, 2026-12-17 · **Feature:** `net-guard-package`

`@lambforge/net-guard` - the one SSRF / private-address guard for every
Lambforge service that requests a URL somebody typed. Public, MIT, no
dependencies (Node >= 20 builtins). Generic, well-known defences only:
no Lambforge detection rules, thresholds or signatures live here (those
stay in the platform's private repositories).

Why: several services kept their own copy of "is this address public";
one shared, tested implementation replaces them. The strongest behaviour
of the copies is unified here.

## Pieces

| Piece | Where |
|---|---|
| Address rules: RFC 6890 IPv4 table, IPv6 group parser (mapped / compatible / NAT64 / 6to4 judged by the embedded IPv4, only `2000::/3` public minus `2001::/23`, `2001:db8::/32`, `3fff::/20`), `parseLegacyIPv4` (inet_aton spellings) | `packages/net-guard/src/address.ts` |
| URL rules: `urlRefusal` / `publicUrlProblem` / `hostRefusal`, options `allowHttp`, `ports`, `allowIpLiterals`, `allowedHosts`, `internalSuffixes`, `maxLength`, `allowPrivate` | `src/url.ts` |
| DNS: `createPublicOnlyLookup` / `publicOnlyLookup` (any private answer refuses), `resolvePublic` + `pinnedLookup` | `src/lookup.ts` |
| `publicOnlyAgents` (also refuse private IP literals in `createConnection` - Node skips `lookup` for literals), `publicOnlyAxios` | `src/agents.ts` |
| `guardedRequest` (deadline, decoded + capped body, redirects off or re-checked per hop) | `src/request.ts` |
| `createGuardedFetch` / `guardedFetch` (standard `Response`, streamed capped body, no redirects) | `src/fetch.ts` |
| Errors: `AddressRefused` (`EPRIVATE`, alias `PrivateTargetRefused`), `UrlRefused` (`EURL`), `RequestFailed` + `safeError` (no addresses in messages) | `src/errors.ts` |
| `ssrfEventOf` (the `security_event` `ssrf-blocked` shape), `createThrottle`, `throttleKeyOf`, `userIdFromHeader` - no storage | `src/event.ts` |

## Moving a service onto it

Swap the service's own guard for the package's functions of the same
role; per-service notes (function names, options, behaviour changes) are
kept in each service's private repository, not here.

## Config

None - every behaviour is an option of the call.

## How to test

`npm test -w packages/net-guard` (node:test via tsx): address tables and
spellings, URL rules per caller profile, lookup with fake DNS (rebinding,
one private answer among public ones, nip.io), `guardedRequest` /
`createGuardedFetch` / agents against a local server on 127.0.0.1 (let
through with `allowPrivate: (ip) => ip === '127.0.0.1'`; refusal tests
check the server got no request), events and throttle.

## How to debug

- A URL refused that should pass: `node -e "console.log(require('@lambforge/net-guard').urlRefusal('<url>', {...}))"` - the error class + message say which rule.
- `EPRIVATE` from a request to a public name: one of its DNS answers is private (`dig +short A/AAAA <host>`).
- `RequestFailed` hides the address; the original error is `e.cause` (server logs only).
