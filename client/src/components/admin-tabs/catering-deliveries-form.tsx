import type { CateringDelivery } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { STORES } from "@/lib/types";

export function CateringDeliveriesForm({ value, onChange, disabled, defaultStore }: {
  value: CateringDelivery[];
  defaultStore: "JP23" | "KP5" | "TS17";
  onChange: (rows: CateringDelivery[]) => void;
  disabled: boolean;
}) {
  const create = (): CateringDelivery => ({ id: crypto.randomUUID(), store: defaultStore, vehicle: "Auto", time: "", itemCount: 0 });
  const change = (id: string, patch: Partial<CateringDelivery>) =>
    onChange(value.map(row => row.id === id ? { ...row, ...patch } : row));
  return <section className="rounded-lg border border-[#dbe6e2] bg-[#f2f7f4] p-3 space-y-3">
    <label className="flex items-center gap-3 cursor-pointer">
      <input type="checkbox" className="!h-4 !min-h-4 w-4 accent-[#216a5d]" disabled={disabled}
        checked={value.length > 0} onChange={event => {
          if (event.target.checked) onChange([create(), create()]);
          else if (window.confirm("Lieferaufteilung entfernen? Die Lieferangaben werden beim Speichern gelöscht.")) onChange([]);
        }} />
      <span className="font-medium text-sm">Auf mehrere Lieferungen aufteilen</span>
    </label>
    {value.length > 0 && <>
      <p className="text-xs text-[#607673]">Alle Lieferungen gelten für das Datum und die Lieferadresse dieses Termins.</p>
      {value.map((row, index) => <div key={row.id} className="rounded-md border bg-white p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-semibold text-sm">Lieferung {index + 1}</h4>
          <Button type="button" variant="ghost" size="sm" disabled={disabled || value.length <= 2}
            aria-label={`Lieferung ${index + 1} entfernen`} onClick={() => onChange(value.filter(item => item.id !== row.id))}>Entfernen</Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`store-${row.id}`}>Liefernde Filiale</Label>
            <select id={`store-${row.id}`} required disabled={disabled} className="min-h-11 w-full rounded-md border border-input px-3 text-sm"
              value={row.store || defaultStore} onChange={event => change(row.id, { store: event.target.value as CateringDelivery["store"] })}>
              {STORES.map(store => <option key={store} value={store}>{store}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`vehicle-${row.id}`}>Auto / E-Bike</Label>
            <select id={`vehicle-${row.id}`} disabled={disabled} className="min-h-11 w-full rounded-md border border-input px-3 text-sm" value={row.vehicle}
              onChange={event => change(row.id, { vehicle: event.target.value as CateringDelivery["vehicle"] })}>
              <option>Auto</option><option>E-Bike</option>
            </select>
          </div>
          <div className="space-y-1.5"><Label htmlFor={`time-${row.id}`}>Uhrzeit</Label>
            <Input id={`time-${row.id}`} type="time" required disabled={disabled} value={row.time} onChange={event => change(row.id, { time: event.target.value })} />
          </div>
          <div className="space-y-1.5"><Label htmlFor={`count-${row.id}`}>Anzahl Artikel</Label>
            <Input id={`count-${row.id}`} type="number" min={1} max={1000000} step={1} required disabled={disabled} value={row.itemCount || ""} onChange={event => change(row.id, { itemCount: Number(event.target.value) })} />
          </div>
        </div>
      </div>)}
      <Button type="button" variant="outline" disabled={disabled || value.length >= 100} onClick={() => onChange([...value, create()])}>Weitere Lieferung hinzufügen</Button>
    </>}
  </section>;
}
