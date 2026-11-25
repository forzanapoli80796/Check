import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { MhdItem } from "@shared/mhd-items";

export type MhdDraft = MhdItem & { key: string };
export const newMhdDraft = (): MhdDraft => ({
  key: crypto.randomUUID(), product: "", expiryDate: "", stock: "",
});

export function MhdItemsForm({ items, onChange, language, disabled }: {
  items: MhdDraft[];
  onChange: (items: MhdDraft[]) => void;
  language: string;
  disabled: boolean;
}) {
  const de = language === "de";
  const update = (key: string, field: keyof MhdItem, value: string) =>
    onChange(items.map(item => item.key === key ? { ...item, [field]: value } : item));

  return (
    <section className="space-y-4 mb-6 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
      <div>
        <h3 className="font-semibold">{de ? "Artikel und MHD erfassen" : "Record products and expiry dates"}</h3>
        <p className="text-sm text-gray-600 mt-1">
          {de ? "Melde jedes Produkt, das ein kurzes Mindesthaltbarkeitsdatum (MHD) hat und zeitnah verbraucht werden muss. Gib dabei das jeweilige MHD und die vorhandene Menge an."
            : "Enter each product with its expiry date and stock. Add separate rows for different expiry dates of the same product."}
        </p>
      </div>
      {items.map((item, index) => (
        <fieldset key={item.key} disabled={disabled} className="min-w-0 rounded-lg border bg-white p-4 space-y-3">
          <legend className="px-1 font-semibold">{de ? "Artikel" : "Product"} {index + 1}</legend>
          <div>
            <Label htmlFor={`product-${item.key}`}>{de ? "Produkt" : "Product"} *</Label>
            <Input id={`product-${item.key}`} value={item.product} maxLength={1000} required
              onChange={e => update(item.key, "product", e.target.value)}
              placeholder={de ? "z. B. Mozzarella" : "e.g. Mozzarella"} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <Label htmlFor={`expiry-${item.key}`}>{de ? "MHD-Datum" : "Expiry date"} *</Label>
              <Input id={`expiry-${item.key}`} type="date" value={item.expiryDate} required
                onChange={e => update(item.key, "expiryDate", e.target.value)} />
            </div>
            <div>
              <Label htmlFor={`stock-${item.key}`}>{de ? "Lagerbestand" : "Stock"} *</Label>
              <Input id={`stock-${item.key}`} value={item.stock} maxLength={200} required
                onChange={e => update(item.key, "stock", e.target.value)}
                placeholder={de ? "z. B. 3 Packungen oder 2 kg" : "e.g. 3 packs or 2 kg"} />
            </div>
          </div>
          <Button type="button" variant="ghost" size="sm" disabled={disabled || items.length === 1}
            aria-label={`${de ? "Artikel entfernen" : "Remove product"} ${index + 1}`}
            onClick={() => onChange(items.filter(row => row.key !== item.key))}>
            <Trash2 className="w-4 h-4 mr-2" />{de ? "Entfernen" : "Remove"}
          </Button>
        </fieldset>
      ))}
      <Button type="button" variant="outline" className="w-full" disabled={disabled || items.length >= 100}
        onClick={() => onChange([...items, newMhdDraft()])}>
        <Plus className="w-4 h-4 mr-2" />{de ? "Artikel hinzufügen" : "Add product"}
      </Button>
      <p className="text-xs text-gray-600">{de ? "* Alle Felder je Artikel sind Pflichtfelder." : "* All fields are required for each product."}</p>
    </section>
  );
}
