## 2026-12-17 - net-guard-package: @lambforge/net-guard 0.0.1: one SSRF / private-address guard for every Lambforge service

**Feature:** net-guard-package · **Type:** feat

- New public package `packages/net-guard` (MIT, no dependencies, Node >= 20
  builtins): one shared implementation of the "is this address public"
  guard the Lambforge services each kept a copy of. Strongest rules of the
  copies: RFC 6890 IPv4
  table, IPv6 group parser (mapped / compatible / NAT64 / 6to4 judged by the
  embedded IPv4, only `2000::/3` public), legacy IPv4 spellings, internal
  name suffixes, any-private-answer DNS refusal, no rebinding.
- API: `isPrivateAddress` / `isPublicAddress` / `ipv6Groups` /
  `embeddedIPv4` / `parseLegacyIPv4`, `urlRefusal` / `publicUrlProblem` /
  `hostRefusal` (options `allowHttp`, `ports`, `allowIpLiterals`,
  `allowedHosts`, `internalSuffixes`, `maxLength`, `allowPrivate`),
  `publicOnlyLookup` / `createPublicOnlyLookup` / `resolvePublic` /
  `pinnedLookup`, `publicOnlyAgents` (also refuse private IP literals) /
  `publicOnlyAxios`, `guardedRequest`, `createGuardedFetch`, errors
  `AddressRefused` (`EPRIVATE`, alias `PrivateTargetRefused`) / `UrlRefused`
  / `RequestFailed` + `safeError` (no addresses in messages), and
  `ssrfEventOf` / `createThrottle` / `throttleKeyOf` / `userIdFromHeader`
  (event shape only, no storage).
- README (usage, limitations), SECURITY.md (security@lambforge.com).
- **Test:** `npm test -w packages/net-guard` - 243 node:test cases: the
  earlier copies' spec cases, one per address-spelling bypass, fake-DNS
  lookups, guardedRequest / guardedFetch / agents against a local server.
- **Debug:** `urlRefusal(url, options)` names the rule; `EPRIVATE` on a
  public name = one DNS answer is private; `RequestFailed.cause` has the raw
  error.
- **Verification:** `npm run build` + `npm test` at the root pass; lint
  (`tsc --noEmit`) clean; smoke test of `dist` against example.com and
  169.254.169.254.
