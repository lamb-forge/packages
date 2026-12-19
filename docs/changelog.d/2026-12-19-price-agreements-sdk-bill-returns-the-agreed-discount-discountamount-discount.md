## 2026-12-19 - price-agreements: SDK bill returns the agreed discount (discountAmount, discount)

**Feature:** price-agreements · **Type:** feat

- `@lambforge/sdk` `billing.bill()` returns the agreed discount:
  `discountAmount` and `discount` (`BillDiscount`).
- **Test:** `npm test` in `packages/sdk`.
- **Debug:** "Cannot query field discountAmount" = graphql-server without
  plan 81 deployed - deploy the server before releasing the SDK.
- **Verification:** sdk 35/35, tsc clean.
