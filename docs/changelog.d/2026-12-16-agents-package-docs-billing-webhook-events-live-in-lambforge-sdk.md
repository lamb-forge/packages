## 2026-12-16 - agents-package: docs: billing webhook events live in @lambforge/sdk

**Feature:** agents-package · **Type:** docs

- `packages/agents/README.md` Webhooks: a note that billing events and the catalogue are in `@lambforge/sdk` (`lf.webhooks`, `WebhookEventData`), and that the bill's "no limit" is `spendLimit: null` (`-1` only for plan / agent limits). Asked by Mathira (plan 68 integration).
- **Test:** docs only.
- **Debug:** -
- **Verification:** README renders; no code change.
