## 2026-12-16 - sdk-package: 0.1.2: bill subtotal, total, usageAmount, estimate; amounts are exact cents

**Feature:** sdk-package · **Type:** feat

- `billing.current()` now also returns `usageAmount`, `subtotal`, `total` (what the invoice charges) and `estimate` (true while the month is open) - they were on the server, the sdk did not ask for them. `emptyBill()` fills them.
- README / types: every bill amount is exact cents that add up (graphql-server `billInCents`, 2026-12-16) - rows -> section, metered sections -> `monthToDate`, day sections -> day total. Clients show them as they are; `unitPrice` keeps its precision.
- Version 0.1.2 (CI publishes).
- **Test:** `npm test -w packages/sdk`.
- **Debug:** parts that do not add up in a client = the client re-rounds or re-sums; compare with the raw `projectBill`.
- **Verification:** sdk tests pass, sdk build OK.
