# price-agreements (packages slice)

**Canonical doc:** `graphql-server/docs/features/price-agreements.md` ·
**Plan:** graphql-server `docs/plans/81-price-agreements-and-promotions.md` · **Since:** 2026-12-19

- `packages/sdk`: the `BILL` selection (`documents.ts`) asks for
  `discountAmount` and `discount { percent scope label fromMonth toMonth }`;
  `ProjectBill.discountAmount`, `ProjectBill.discount: BillDiscount | null`
  (`types.ts`); `testing.ts` fixture; README bill fields.
