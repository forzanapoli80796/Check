import test from "node:test";
import assert from "node:assert/strict";
import { encodeMhdItems, getMhdItems, mhdItemsSchema } from "./mhd-items";

const items = [
  { product: "Mozzarella", expiryDate: "2026-10-30", stock: "3 Packungen" },
  { product: "Mozzarella", expiryDate: "2026-10-29", stock: "2 kg" },
  { product: "Salami", expiryDate: "2026-11-01", stock: "0" },
];

test("preserves products, dates and units across storage and JSON backup round trips", () => {
  const fields = encodeMhdItems(items);
  assert.equal(fields.mhdExpiryDate, "2026-10-29");
  assert.equal(fields.mhdStockCount, null);
  assert.deepEqual(getMhdItems(JSON.parse(JSON.stringify(fields))), items);
  assert.deepEqual(getMhdItems(encodeMhdItems([items[2]])), [items[2]]);
});

test("removing a row does not change the association of remaining dates and products", () => {
  const remaining = items.filter((_, index) => index !== 1);
  assert.deepEqual(getMhdItems(encodeMhdItems(remaining)), [items[0], items[2]]);
});

test("rejects empty rows, whitespace-only values, invalid dates and empty lists", () => {
  for (const input of [
    [], [{ ...items[0], product: "   " }], [{ ...items[0], expiryDate: "" }],
    [{ ...items[0], stock: "  " }], [{ ...items[0], expiryDate: "2026-02-30" }],
    [{ ...items[0], expiryDate: "not-a-date" }], [...items, {}],
  ]) assert.equal(mhdItemsSchema.safeParse(input).success, false);
  assert.equal(mhdItemsSchema.safeParse([{ ...items[0], expiryDate: "2028-02-29" }]).success, true);
});

test("old single-product records and missing values remain readable", () => {
  assert.deepEqual(getMhdItems({
    mhdProductDetails: "Alte Produktangabe", mhdExpiryDate: "2026-10-28", mhdStockCount: "5",
  }), [{ product: "Alte Produktangabe", expiryDate: "2026-10-28", stock: "5" }]);
  assert.deepEqual(getMhdItems({}), []);
});
