## 2026-12-16 - sdk-package: 0.1.1: nullable bill fields typed as nullable (unitPrice, quantity, plan, invoice period)

**Feature:** sdk-package · **Type:** fix

- `src/types.ts`: the types now match what graphql-server returns - `BillRow.unitPrice` / `quantity` / `unit`, `BillPlan.tierKey` / `name`, `ProjectInvoice.periodStart` / `periodEnd` / `status` are `| null`. 0.1.0 typed them as always present; Mathira declared `PlatformCostRow.unitPrice` non-null from that type and got "Cannot return null for non-nullable field PlatformCostRow.unitPrice" on rows without a single rate. `spendLimit` doc: null = no limit (never -1 in the bill).
- README Billing: which fields are null by design.
- Version 0.1.1 (CI publishes).
- **Test:** `npm test -w packages/sdk`; a consumer's `tsc` now flags unchecked use of these fields.
- **Debug:** a non-null error in a consumer schema on a bill field = the field is nullable here; map it nullable.
- **Verification:** sdk 35/35, tsc, build.
