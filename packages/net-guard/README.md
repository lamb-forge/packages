# @lambforge/net-guard

Stop server-side request forgery (SSRF) in Node: when your server fetches
a URL that a user typed (webhooks, link previews, scrapers, OpenID
discovery, "import from URL", MCP servers, AI tool calls), make sure the
request goes to the **public internet only** - never to `localhost`, the
cluster network, another tenant's service or the cloud metadata service
at `169.254.169.254`.

No dependencies. Node >= 20 builtins only (`net`, `dns`, `http`, `https`,
`zlib`). MIT.

```sh
npm install @lambforge/net-guard
```

## What it refuses

- **Private and reserved addresses**, IPv4 and IPv6: loopback, RFC 1918,
  link-local (cloud metadata), CGNAT `100.64/10`, `0.0.0.0/8`, TEST-NETs,
  benchmarking, multicast, `240/4`, IPv6 ULA `fc00::/7`, link-local,
  site-local, multicast, `::`, `::1`, documentation, Teredo / ORCHID
  (`2001::/23`), `3fff::/20`. For IPv6 only global unicast `2000::/3` is
  public.
- **Every spelling of those addresses.** IPv6 is parsed into its eight
  groups, so `::ffff:169.254.169.254`, `::ffff:a9fe:a9fe`,
  `0:0:0:0:0:ffff:a9fe:a9fe`, IPv4-compatible `::a9fe:a9fe`, NAT64
  `64:ff9b::a9fe:a9fe` and 6to4 `2002:a9fe:a9fe::` are all judged by the
  IPv4 address they carry. Legacy IPv4 forms (`2130706433`, `0177.0.0.1`,
  `0x7f.1`, `127.1`) are refused through `new URL()` (which writes them as
  dotted quads) and through `hostRefusal` / `parseLegacyIPv4` for hosts
  that never were a URL.
- **Internal names**: names without a dot and `localhost`, `*.local`,
  `*.internal` (`metadata.google.internal`), `*.svc`, `*.cluster.local`,
  `*.lan`, `*.home`, `*.home.arpa`, `*.corp`, ... trailing dots and upper
  case included.
- **Names that resolve to a private address** (`127.0.0.1.nip.io`, your
  own DNS record) - when **any** of the answers is private, not only the
  first.
- **DNS rebinding**: the check and the connection are the same DNS
  lookup, so a name cannot answer public to the check and private to the
  connection.
- **Redirects** are not followed unless you ask; followed ones are checked
  hop by hop.
- **URLs with credentials** (`http://a@127.0.0.1/`), schemes other than
  http(s), and optionally plain http, other ports, IP literals, hosts
  outside an allow-list.

Every refusal is an `AddressRefused` (`code: 'EPRIVATE'`, a private /
internal target) or a `UrlRefused` (`code: 'EURL'`, the URL's shape).
Their messages, and those of `RequestFailed` for network failures, are
short and never name the address a host resolved to or the port that
refused - safe to show to the user who typed the URL.

## Check a URL

```ts
import { publicUrlProblem, urlRefusal } from '@lambforge/net-guard';

publicUrlProblem('http://[::ffff:a9fe:a9fe]/latest/meta-data'); // 'a private or internal address'
publicUrlProblem('https://api.example.com/graphql');            // null

// webhooks: https on a named host, port 443
publicUrlProblem(url, { allowHttp: false, ports: [443], allowIpLiterals: false });

const refusal = urlRefusal(url); // AddressRefused | UrlRefused | null
if (refusal?.code === 'EPRIVATE') recordAttempt();
```

Options (`PublicUrlOptions`, also accepted by every function below):

| Option | Default | |
|---|---|---|
| `allowHttp` | `true` | plain `http:` besides `https:` |
| `ports` | any | allowed ports, e.g. `[443]` or `[80, 443]` |
| `allowIpLiterals` | `true` | `false`: ask for a host name |
| `allowedHosts` | any | `['api.example.com', '*.trusted.dev']` |
| `internalSuffixes` | - | more name suffixes to refuse |
| `maxLength` | 8192 | longest URL |
| `allowPrivate` | `false` | `true` (dev / tests only) or `(ip) => boolean` for chosen addresses |

A URL check alone is not enough: a public-looking name can resolve to a
private address. Make the request through one of the guarded ways below.

## Make the request

### `guardedRequest` - a capped `fetch` replacement

```ts
import { guardedRequest, isAddressRefused } from '@lambforge/net-guard';

const res = await guardedRequest(userUrl, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(payload),
  timeoutMs: 10_000,   // whole request (default 30 s)
  maxBytes: 1 << 20,   // body kept, decoded (default 5 MiB) -> res.cut
  maxRedirects: 0,     // default: a 3xx comes back as it is
  allowHttp: false,    // + any PublicUrlOptions
});
res.status; res.headers.get('content-type'); res.body; res.cut;
```

gzip / deflate / br answers are decoded (the cap applies to the decoded
body, so a decompression bomb is cut too). With `maxRedirects` > 0 every
hop is checked again; 303 (and 301 / 302 after POST) becomes a GET, and
`authorization` / `cookie` are dropped when the origin changes.

### `createGuardedFetch` - for libraries that take a `fetch`

```ts
import { createGuardedFetch } from '@lambforge/net-guard';

const fetch = createGuardedFetch({ allowHttp: false, maxBytes: 4 << 20 });
const transport = new StreamableHTTPClientTransport(new URL(url), { fetch });
```

Same signature as `fetch`, returns a standard `Response` with a streamed
body (server-sent events work). Redirects are never followed (a 3xx comes
back as it is; `redirect: 'error'` rejects); a body over `maxBytes` errors
the stream. The global `fetch` cannot be guarded without a dependency: it
resolves names on its own, after any check of yours.

### axios

```ts
import axios from 'axios';
import { publicOnlyAxios, publicUrlProblem } from '@lambforge/net-guard';

const problem = publicUrlProblem(url);
if (problem) throw new Error(problem);
await axios.post(url, body, { ...publicOnlyAxios({ maxBytes: 5 << 20 }), timeout: 10_000 });
// = { httpAgent, httpsAgent, maxRedirects: 0, maxContentLength, maxBodyLength, proxy: false }
```

### Any http client: agents or the lookup

```ts
import https from 'node:https';
import { publicOnlyAgents, publicOnlyLookup } from '@lambforge/net-guard';

const { httpAgent, httpsAgent } = publicOnlyAgents({ agentOptions: { keepAlive: true } });
https.get(url, { agent: httpsAgent }, onResponse);

// or only the lookup (net.connect, tls.connect, http.request ...):
https.request(url, { lookup: publicOnlyLookup, agent: false });
```

The agents also refuse private **IP literals** - Node never calls `lookup`
for a literal, so with the bare `publicOnlyLookup` check the URL first
(`urlRefusal`).

To connect to exactly the address you checked (e.g. resolve once, retry
several times): `const a = await resolvePublic(host)` then
`{ lookup: pinnedLookup(a) }`.

## Record the attempt

The package stores nothing; it shapes the event so every service writes
the same record. The event names the tool and the host - never the path,
query, headers or body.

```ts
import { createThrottle, isAddressRefused, ssrfEventOf, throttleKeyOf } from '@lambforge/net-guard';

const throttle = createThrottle(60_000); // one event per caller + host a minute

try {
  await guardedRequest(url);
} catch (e) {
  if (isAddressRefused(e)) {
    const event = ssrfEventOf({
      service: 'link-preview',
      tool: 'preview',
      url,
      userId, projectId, clientIp, country, userAgent, requestId, via: 'api',
    });
    // { kind: 'ssrf-blocked', service, where: 'preview 169.254.169.254', outcome: 'refused', userId, ... at }
    if (throttle.shouldRecord(throttleKeyOf(event))) {
      db.collection('security_event').insertOne(event).catch(() => {});
    }
  }
  throw e;
}
```

`projectId` is kept only when it matches `projectIdPattern` (default a
24-hex MongoDB ObjectId).

## Lower-level helpers

`isPrivateAddress(ip)` / `isPublicAddress(ip)` (anything that is not a
valid IP is private - fail closed), `isPrivateIPv4`, `isPrivateIPv6`,
`ipv6Groups`, `embeddedIPv4`, `isIpLiteral`, `parseLegacyIPv4`,
`hostRefusal(host)`, `hostMatches(host, pattern)`, `normalizeHost`,
`safeError(e)`, `redirectHop`, `PRIVATE_IPV4_RANGES`,
`INTERNAL_HOST_SUFFIXES`.

## Limitations

- It guards **where the connection goes**, not what the other side does:
  an allowed public host that proxies or redirects inward on its own
  (an open proxy, a URL-fetching service, your own public gateway that
  forwards to internal services) is outside its reach. Keep internal
  services off public addresses and keep allow-lists tight.
- Only connections made through this package are guarded. Another HTTP
  client, a library that ignores the `agent` / `lookup` / `fetch` you pass,
  or `HTTP_PROXY` / `NODE_USE_ENV_PROXY` settings bypass it (`guardedRequest`
  and `createGuardedFetch` never use a proxy; `publicOnlyAxios` sets
  `proxy: false`).
- The public / private decision is about addresses. A public address of
  your own infrastructure (a node's public IP, a load balancer) is public
  to this package - block those at the network (egress policy, firewall)
  or with `allowedHosts`.
- Network egress policies (Kubernetes NetworkPolicy, cloud firewalls,
  IMDSv2-style metadata tokens) are still worth having: this is one layer.

## Security

Report vulnerabilities to **security@lambforge.com** - see
[SECURITY.md](SECURITY.md).
