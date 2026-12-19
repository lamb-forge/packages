## 2026-12-19 - price-agreements: SDK 0.1.4 - BillDiscount exported from @lambforge/sdk/billing

**Feature:** price-agreements · **Type:** fix

- `import type { BillDiscount } from '@lambforge/sdk/billing'` works (0.1.3
  had it only on the main entry; reported by the Mathira project). A test
  now checks that `./billing` re-exports every billing type of `types.ts`.
- **Upgrade note (since 0.1.2):** `ProjectBill.usageAmount`, `subtotal`,
  `total` and `estimate` are required, and 0.1.3 added `discountAmount` and
  `discount`. A hand-built `ProjectBill` in tests or fake clients gets
  TS2739 - start from `emptyBill()` (`@lambforge/sdk/testing`) and override.
- **Test:** `npm test` in `packages/sdk`.
- **Debug:** TS2305 for a billing type = a version before 0.1.4.
- **Verification:** sdk 36/36, tsc clean, `dist/billing.d.ts` lists BillDiscount.
