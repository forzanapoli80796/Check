import { z } from "zod";

export const mhdItemSchema = z.object({
  product: z.string().trim().min(1).max(1000),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Ungültiges MHD-Datum"),
  stock: z.string().trim().min(1).max(200),
});
export const mhdItemsSchema = z.array(mhdItemSchema).min(1).max(100);
export type MhdItem = z.infer<typeof mhdItemSchema>;

// Keep existing database columns and JSON backups compatible. The versioned
// envelope distinguishes multi-item submissions from older free-text values.
const PREFIX = "MHD_ITEMS_V1:";
type MhdFields = {
  mhdProductDetails?: string | null;
  mhdExpiryDate?: string | null;
  mhdStockCount?: string | null;
};

export function encodeMhdItems(input: MhdItem[]): MhdFields {
  const items = mhdItemsSchema.parse(input);
  return {
    mhdProductDetails: PREFIX + JSON.stringify(items),
    mhdExpiryDate: items.map(item => item.expiryDate).sort()[0],
    // Do not add quantities with potentially different units.
    mhdStockCount: items.length === 1 ? items[0].stock : null,
  };
}

export function getMhdItems(fields: MhdFields): MhdItem[] {
  if (fields.mhdProductDetails?.startsWith(PREFIX)) {
    try {
      const result = mhdItemsSchema.safeParse(JSON.parse(fields.mhdProductDetails.slice(PREFIX.length)));
      if (result.success) return result.data;
    } catch {
      // Preserve unrecognised historical text instead of silently dropping it.
    }
  }
  if (!fields.mhdProductDetails && !fields.mhdExpiryDate && !fields.mhdStockCount) return [];
  return [{
    product: fields.mhdProductDetails || "",
    expiryDate: fields.mhdExpiryDate || "",
    stock: fields.mhdStockCount || "",
  }];
}
