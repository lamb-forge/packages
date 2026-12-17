# Security policy

## Reporting a vulnerability

Please report a way around `@lambforge/net-guard` - an address spelling,
a resolver answer or a redirect that reaches a private target, an error
message that leaks internal details - privately to
**security@lambforge.com**. Do not open a public issue for it.

Include the package version, the Node version, the input (URL, DNS
answers) and what was reached. We confirm the report, publish a fixed
version as soon as it is ready and credit you unless you ask us not to.

## Supported versions

| Version | Supported |
|---|---|
| latest `0.x` | yes - fixes ship as a new patch version |
| older `0.x` | no - update to the latest |

## Scope

The package decides whether a connection target is the public internet
and keeps the check and the connection on one DNS answer. Out of scope:
what an allowed public host does with the request (an open proxy), and
connections not made through the package (see "Limitations" in the
README).
