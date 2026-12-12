import { useMemo, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Pencil, Trash2, MapPin, Phone, User, Check, AlertCircle, FileCheck2, FileClock, BadgeEuro } from "lucide-react";
import { cateringEventInputSchema, type CateringEvent } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { STORES } from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import { useCateringEvents, isCateringUnauthorized, type CateringInput } from "./use-catering-events";
import { localDateKey, parseLocalDate, monthDays } from "./catering-calendar-dates";
import "./catering-calendar.css";
import { CateringDeliveriesForm } from "./catering-deliveries-form";
import { cateringConflicts, cateringStores, cateringSlots } from "@shared/catering-conflicts";
import { apiRequest } from "@/lib/queryClient";
import { CateringPrinters } from "./catering-printers";

const longDate = (key: string) => parseLocalDate(key).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const monthLabel = (date: Date) => date.toLocaleDateString("de-DE", { month: "long", year: "numeric" });
const fulfillmentLabel = (type: string) => type === "pickup" ? "ABHOLUNG" : "LIEFERUNG";
/** 24550 → "245,50 €" */
export const formatEuro = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
/** "245,50" / "245.50" / "1.245,5" / "" → cents, null for empty, undefined for invalid. */
function parseEuroInput(text: string): number | null | undefined {
  const cleaned = text.replace(/€|\s/g, "");
  if (!cleaned) return null;
  // German format: dots are thousands separators, comma is the decimal separator.
  const normalized = cleaned.includes(",") ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return undefined;
  return Math.round(parseFloat(normalized) * 100);
}
const amountText = (cents: number | null | undefined) => cents == null ? "" : (cents / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const blankForm = (date: string): CateringInput => ({
  date, time: "", store: "JP23", fulfillmentType: "delivery", address: "", order: "", notes: "", contactName: "", contactPhone: "", invoiced: false, invoiceNumber: "", invoiceAmountCents: null, email: "", billingAddress: "", paid: false, deliveries: [], fromLandingPage: false,
});

function ApiError({ error, retry }: { error: unknown; retry?: () => void }) {
  const unauthorized = isCateringUnauthorized(error);
  return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
    <p className="flex items-center gap-2 font-medium"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />{unauthorized ? "Deine Sitzung ist abgelaufen." : "Die Anfrage konnte nicht abgeschlossen werden."}</p>
    <p className="mt-1">{unauthorized ? "Bitte melde dich erneut an. Ungespeicherte Eingaben werden dabei nicht übernommen." : "Bitte prüfe deine Verbindung und versuche es erneut."}</p>
    {unauthorized ? <Link className="mt-2 inline-flex font-semibold underline" href="/admin-login">Erneut anmelden</Link> :
      retry ? <Button variant="outline" size="sm" className="mt-3" onClick={retry}>Erneut versuchen</Button> : null}
  </div>;
}

export default function CateringCalendar() {
  const { events, save, remove } = useCateringEvents();
  const { toast } = useToast();
  const today = localDateKey(new Date());
  const [selectedDate, setSelectedDate] = useState(today);
  const [month, setMonth] = useState(() => parseLocalDate(today));
  const [storeFilter, setStoreFilter] = useState("all");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string>();
  const [form, setForm] = useState<CateringInput>(() => blankForm(today));
  const [amountInput, setAmountInput] = useState("");
  const [formError, setFormError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CateringEvent | null>(null);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const busy = checkingConflicts || save.isPending || remove.isPending;
  const filtered = useMemo(() => (events.data ?? []).filter(event => storeFilter === "all" || cateringStores(event).includes(storeFilter)).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)), [events.data, storeFilter]);
  const byDate = useMemo(() => {
    const result = new Map<string, CateringEvent[]>();
    filtered.forEach(event => result.set(event.date, [...(result.get(event.date) ?? []), event]));
    return result;
  }, [filtered]);
  const selectedEvents = byDate.get(selectedDate) ?? [];
  const days = monthDays(month);
  const monthKey = localDateKey(month).slice(0, 7);
  const monthCount = filtered.filter(event => event.date.startsWith(monthKey)).length;

  function selectDay(key: string) {
    setSelectedDate(key);
    setMonth(parseLocalDate(key));
  }
  function moveMonth(direction: number) {
    const target = new Date(month.getFullYear(), month.getMonth() + direction, 1, 12);
    setMonth(target);
    setSelectedDate(localDateKey(target));
  }
  function openEditor(event?: CateringEvent, date = selectedDate) {
    save.reset();
    setFormError("");
    setEditingId(event?.id);
    setForm(event ? {
      date: event.date, time: event.time, store: event.store as CateringInput["store"], address: event.address,
      fulfillmentType: event.fulfillmentType ?? "delivery",
      order: event.order, notes: event.notes, contactName: event.contactName,
      contactPhone: event.contactPhone, invoiced: event.invoiced,
      invoiceNumber: event.invoiceNumber || "", invoiceAmountCents: event.invoiceAmountCents ?? null,
      email: event.email || "", billingAddress: event.billingAddress || "", paid: event.paid ?? false,
      deliveries: event.deliveries ?? [], fromLandingPage: event.fromLandingPage ?? false,
    } : { ...blankForm(date), store: storeFilter === "all" ? "JP23" : storeFilter as CateringInput["store"] });
    setAmountInput(amountText(event?.invoiceAmountCents));
    setEditorOpen(true);
  }
  function update<K extends keyof CateringInput>(key: K, value: CateringInput[K]) {
    setForm(previous => ({ ...previous, [key]: value }));
    setFormError("");
    if (save.isError) save.reset();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const invoiceAmountCents = form.invoiced ? parseEuroInput(amountInput) : null;
    if (invoiceAmountCents === undefined) {
      setFormError("Bitte den Rechnungsbetrag als Zahl eingeben, z. B. 245,50.");
      return;
    }
    if (form.invoiced && !form.invoiceNumber.trim()) {
      setFormError("Bitte die Rechnungsnummer eingeben.");
      return;
    }
    if (form.invoiced && invoiceAmountCents === null) {
      setFormError("Bitte den Rechnungsbetrag eingeben, z. B. 245,50.");
      return;
    }
    const parsed = cateringEventInputSchema.safeParse({
      ...form, invoiceAmountCents, address: form.address.trim(), order: form.order.trim(), contactName: form.contactName.trim(),
      deliveries: form.deliveries.map(delivery => ({ ...delivery, store: delivery.store || form.store })),
      contactPhone: form.contactPhone.trim(), notes: form.notes.trim(),
    });
    if (!parsed.success) {
      setFormError("Bitte prüfe die Pflichtfelder, das Datum, die Uhrzeit und die erlaubten Textlängen.");
      return;
    }
    setCheckingConflicts(true);
    try {
      // Read current appointments, not the potentially stale/filtered calendar cache.
      const currentEvents: CateringEvent[] = await (await apiRequest("GET", "/api/catering-events")).json();
      const conflicts = cateringConflicts({ ...parsed.data, id: editingId }, currentEvents);
      if (conflicts.length && !window.confirm(
        `Achtung: Am ${longDate(parsed.data.date)} liegen bereits Catering-Termine in einer beteiligten Filiale innerhalb einer Stunde vor oder nach einer geplanten Uhrzeit vor:\n\n` +
        conflicts.map(item => `${cateringSlots(item).map(slot => `${slot.store} ${slot.time} Uhr`).join(", ")} · ${fulfillmentLabel(item.fulfillmentType)}`).join("\n") +
        "\n\nIst das in Ordnung? Mit „OK“ trotzdem speichern oder mit „Abbrechen“ die Eingabe ändern."
      )) return;
      await save.mutateAsync({ id: editingId, data: parsed.data });
      selectDay(parsed.data.date);
      if (storeFilter !== "all" && !cateringStores(parsed.data).includes(storeFilter)) setStoreFilter(parsed.data.store);
      setEditorOpen(false);
      toast({ title: editingId ? "Termin aktualisiert" : "Termin angelegt", description: `${parsed.data.store} · ${longDate(parsed.data.date)} · ${parsed.data.time} Uhr` });
    } catch {
      setFormError("Terminprüfung oder Speicherung fehlgeschlagen. Bitte erneut versuchen. Deine Eingaben bleiben erhalten.");
    } finally {
      setCheckingConflicts(false);
    }
  }
  async function confirmDelete() {
    if (!deleteTarget || busy) return;
    try {
      await remove.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      toast({ title: "Termin gelöscht", description: "Der Catering-Termin wurde aus dem Kalender entfernt." });
    } catch { /* Confirmation remains open so the action can be retried. */ }
  }

  return <section className="catering-calendar space-y-5" aria-labelledby="catering-title">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="mb-1 text-xs font-semibold uppercase tracking-[.16em] text-[#607673]">JP23 / KP5 / TS17</p>
        <h2 id="catering-title" className="catering-heading text-2xl font-bold sm:text-3xl">Catering Kalender</h2>
        <p className="mt-1 text-sm text-[#607673]">Alle Aufträge. Ein gemeinsamer Plan.</p>
      </div>
      <Button className="catering-primary gap-2" onClick={() => openEditor()} disabled={busy || !events.isSuccess}><Plus className="h-4 w-4" aria-hidden="true" />Neuer Termin</Button>
    </header>

    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-1 rounded-lg bg-[#f2f7f4] p-1" role="group" aria-label="Termine nach Filiale filtern">
        {["all", ...STORES].map(store => <button key={store} type="button" aria-pressed={storeFilter === store} onClick={() => setStoreFilter(store)}
          className={`rounded-md px-3 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#216a5d] ${storeFilter === store ? "bg-[#216a5d] text-[#f8fcfa]" : "text-[#607673] hover:bg-[#e1efe8]"}`}>
          {store === "all" ? "Alle Filialen" : store}
        </button>)}
      </div>
      <p className="text-xs text-[#607673]" aria-live="polite">{events.isSuccess ? `${monthCount} ${monthCount === 1 ? "Termin" : "Termine"} im Monat` : "Catering-Planung"}</p>
    </div>

    <CateringPrinters />

    {events.isError && <ApiError error={events.error} retry={() => { void events.refetch(); }} />}
    {events.isLoading ? <div className="catering-panel p-5" role="status" aria-label="Catering-Termine werden geladen">
      <div className="mb-6 h-7 w-40 animate-pulse rounded bg-[#e1ebe5]" />
      <div className="grid grid-cols-7 gap-2">{Array.from({ length: 35 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded bg-[#edf3ef] sm:h-24" />)}</div>
      <span className="sr-only">Catering-Termine werden geladen.</span>
    </div> : <div className="catering-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f2f7f4] px-3 py-3 sm:px-5">
        <h3 className="text-lg font-semibold capitalize" aria-live="polite">{monthLabel(month)}</h3>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => selectDay(today)}>Heute</Button>
          <Button variant="ghost" size="icon" aria-label="Vorheriger Monat" onClick={() => moveMonth(-1)}><ChevronLeft className="h-5 w-5" /></Button>
          <Button variant="ghost" size="icon" aria-label="Nächster Monat" onClick={() => moveMonth(1)}><ChevronRight className="h-5 w-5" /></Button>
        </div>
      </div>
      <div className="grid grid-cols-7 bg-[#fafcfb]">
        {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map(day => <div key={day} className="py-3 text-center text-xs font-semibold text-[#607673]">{day}</div>)}
      </div>
      <div className="grid grid-cols-7" role="group" aria-label={`Tage im ${monthLabel(month)}`}>
        {days.map(day => {
          const key = localDateKey(day);
          const entries = byDate.get(key) ?? [];
          return <button type="button" key={key} className="catering-day" aria-pressed={selectedDate === key}
            data-outside={day.getMonth() !== month.getMonth()} aria-current={key === today ? "date" : undefined}
            aria-label={`${longDate(key)}, ${events.isError ? "Termine nicht verfügbar" : `${entries.length} ${entries.length === 1 ? "Termin" : "Termine"}. ${entries.map(entry => `${entry.time} Uhr ${cateringStores(entry).join(", ")}${entry.fromLandingPage ? ", über Landingpage, 10 % Rabatt" : ""}: ${entry.invoiced ? `Rechnung gestellt${entry.invoiceNumber ? `, Rechnungsnummer ${entry.invoiceNumber}` : ""}${entry.invoiceAmountCents != null ? `, Betrag ${formatEuro(entry.invoiceAmountCents)}` : ""}` : "Rechnung noch nicht gestellt"}${entry.paid ? ", Rechnung bezahlt" : ""}`).join(". ")}`}`}
            disabled={busy || !events.isSuccess}
            onClick={() => {
              selectDay(key);
              if (!(events.data ?? []).some(event => event.date === key)) openEditor(undefined, key);
            }}>
            <span className="catering-day-number" data-today={key === today}>{day.getDate()}</span>
            <span className="mt-1 block space-y-1">
              {entries.map((entry, index) => <span key={entry.id} className="block">
                {index > 0 && <span aria-hidden="true" data-testid={`calendar-divider-${entry.id}`} className="mb-1.5 mt-0.5 block h-1 rounded-full bg-gray-800" />}
                <span data-store={entry.store} className="catering-store block w-full !px-0.5 !py-0.5 text-left !text-[10px]">{entry.time} {cateringStores(entry).join(" / ")}</span>
                <span className="catering-fulfillment catering-fulfillment-compact" data-type={entry.fulfillmentType}>{fulfillmentLabel(entry.fulfillmentType)}</span>
                {entry.fromLandingPage && <span title="Anfrage über Landingpage – 10 % Rabatt" data-testid={`calendar-lp-${entry.id}`}
                  className="mt-0.5 block rounded bg-fuchsia-600 px-0.5 py-0.5 text-center text-[10px] font-bold text-white sm:text-left">-10%</span>}
                <span title={entry.invoiced ? "Rechnung gestellt" : "Rechnung noch nicht gestellt"}
                  className={`mt-0.5 flex items-center justify-center gap-1 rounded px-0.5 py-1 text-[10px] font-semibold sm:justify-start ${entry.invoiced ? "bg-green-100 text-green-900" : "bg-amber-100 text-amber-900"}`}>
                  {entry.invoiced ? <FileCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <FileClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  <span className="sr-only sm:not-sr-only">{entry.invoiced ? "Rechnung gestellt" : "Noch nicht gestellt"}</span>
                </span>
                {entry.paid && <span title="Rechnung bezahlt" data-testid={`calendar-paid-${entry.id}`}
                  className="mt-0.5 flex items-center justify-center gap-1 rounded bg-blue-100 px-0.5 py-1 text-[10px] font-semibold text-blue-900 sm:justify-start">
                  <BadgeEuro className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="sr-only sm:not-sr-only">Bezahlt</span>
                </span>}
                {entry.invoiced && entry.invoiceNumber && <span title={`Rechnungsnummer ${entry.invoiceNumber}`} data-testid={`calendar-invoice-number-${entry.id}`}
                  className="mt-0.5 block truncate rounded bg-green-50 px-0.5 py-0.5 text-left text-[10px] font-semibold text-green-900">Nr. {entry.invoiceNumber}</span>}
                {entry.invoiced && entry.invoiceAmountCents != null && <span title={`Rechnungsbetrag ${formatEuro(entry.invoiceAmountCents)}`} data-testid={`calendar-invoice-amount-${entry.id}`}
                  className="mt-0.5 block truncate rounded bg-green-50 px-0.5 py-0.5 text-left text-[10px] font-semibold text-green-900">{formatEuro(entry.invoiceAmountCents)}</span>}
              </span>)}
            </span>
          </button>;
        })}
      </div>
      <div className="flex flex-wrap gap-3 border-t border-[#dbe6e2] bg-[#f2f7f4] px-4 py-3">
        <span className="inline-flex items-center gap-1 text-xs text-green-900"><FileCheck2 className="h-4 w-4" aria-hidden="true" />Rechnung gestellt</span>
        <span className="inline-flex items-center gap-1 text-xs text-amber-900"><FileClock className="h-4 w-4" aria-hidden="true" />Rechnung noch nicht gestellt</span>
        <span className="inline-flex items-center gap-1 text-xs text-blue-900"><BadgeEuro className="h-4 w-4" aria-hidden="true" />Rechnung bezahlt</span>
        <span className="inline-flex items-center gap-1 text-xs"><span className="rounded bg-fuchsia-600 px-1 text-[10px] font-bold text-white">-10%</span>Über Landingpage, 10 % Rabatt</span>
        {STORES.map(store => <span key={store} className="catering-store" data-store={store}>{store}</span>)}
        <span className="self-center text-xs text-[#607673]">Leeren Tag anklicken, um einen Termin einzutragen. Bei belegten Tagen weitere Termine über „+ Neuer Termin“ anlegen.</span>
      </div>
    </div>}

    {events.isSuccess && <section className="space-y-3" aria-label="Termine am ausgewählten Tag">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dbe6e2] pb-3">
        <div><p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[#607673]">Tagesübersicht</p>
          <h3 className="font-semibold">{longDate(selectedDate)}</h3></div>
        <span className="rounded-full bg-[#edf3ef] px-3 py-1 text-xs font-semibold">{selectedEvents.length} {selectedEvents.length === 1 ? "Termin" : "Termine"}</span>
      </div>
      {selectedEvents.length === 0 ? <div className="rounded-xl border border-dashed border-[#c8d9ce] bg-[#f5f8f5] px-5 py-8 text-center">
        <CalendarDays className="mx-auto mb-3 h-7 w-7 text-[#759387]" aria-hidden="true" />
        <p className="font-semibold">Platz für den nächsten Auftrag.</p>
        <p className="mt-1 text-sm text-[#607673]">{storeFilter === "all" ? "Für diesen Tag sind noch keine Catering-Termine geplant." : `Für ${storeFilter} ist an diesem Tag noch kein Termin geplant.`}</p>
        <Button variant="outline" className="mt-4 gap-2 border-[#c8d9ce]" onClick={() => openEditor()} disabled={busy}><Plus className="h-4 w-4" />Termin für diesen Tag anlegen</Button>
      </div> : selectedEvents.map(event => <article key={event.id} className="catering-panel bg-[#fafcfb] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3"><span className="font-mono text-xl font-semibold tracking-tight">{event.time}<span className="ml-1 text-xs font-normal text-[#607673]">Uhr</span></span>
            {cateringStores(event).map(store => <span key={store} className="catering-store" data-store={store}>{store}</span>)}
            <span className="catering-fulfillment" data-type={event.fulfillmentType}>{fulfillmentLabel(event.fulfillmentType)}</span>
            {event.fromLandingPage && <span className="rounded-full bg-fuchsia-600 px-2.5 py-0.5 text-xs font-bold text-white" data-testid={`badge-lp-${event.id}`}>Landingpage · 10 % Rabatt</span>}
            <span className={`inline-flex items-center gap-1 text-xs ${event.invoiced ? "text-[#216a5d]" : "text-[#805925]"}`}>{event.invoiced && <Check className="h-3 w-3" />}{event.invoiced ? `In Rechnung gestellt${event.invoiceNumber ? ` · Nr. ${event.invoiceNumber}` : ""}${event.invoiceAmountCents != null ? ` · ${formatEuro(event.invoiceAmountCents)}` : ""}` : "Noch nicht in Rechnung gestellt"}</span>
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" className="gap-1.5" aria-label={`Termin ${event.time} Uhr ${event.store} bearbeiten`} onClick={() => openEditor(event)} disabled={busy}><Pencil className="h-3.5 w-3.5" />Bearbeiten</Button>
            <Button variant="ghost" size="icon" className="text-red-700" aria-label={`Termin ${event.time} Uhr ${event.store} löschen`} disabled={busy} onClick={() => { remove.reset(); setDeleteTarget(event); }}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </div>
        <div className="mt-4 grid gap-5 md:grid-cols-[1.4fr_1fr]">
          <div className="min-w-0"><h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-[#607673]">Bestellung</h4><p className="catering-detail text-sm leading-relaxed">{event.order}</p>
            {event.notes && <div className="mt-4 rounded-lg bg-[#edf3ef] p-3"><h4 className="mb-1 text-xs font-semibold text-[#607673]">Notizen</h4><p className="catering-detail text-sm">{event.notes}</p></div>}
          </div>
          <dl className="min-w-0 space-y-3 text-sm">
            {event.invoiced && <div><dt className="mb-1 text-xs text-[#607673]">Rechnungsnummer</dt><dd className="catering-detail">{event.invoiceNumber || "Nicht angegeben"}</dd></div>}
            {event.invoiced && <div><dt className="mb-1 text-xs text-[#607673]">Rechnungsbetrag</dt><dd className="catering-detail" data-testid={`detail-invoice-amount-${event.id}`}>{event.invoiceAmountCents != null ? formatEuro(event.invoiceAmountCents) : "Nicht angegeben"}</dd></div>}
            <div><dt className="mb-1 text-xs text-[#607673]">E-Mail-Adresse</dt><dd className="catering-detail">{event.email || "Nicht angegeben"}</dd></div>
            <div><dt className="mb-1 text-xs text-[#607673]">Rechnungsadresse</dt><dd className="catering-detail">{event.billingAddress || "Nicht angegeben"}</dd></div>
            <div><dt className="mb-1 text-xs text-[#607673]">Bereits bezahlt</dt><dd className={event.paid ? "font-medium text-[#216a5d]" : "text-[#805925]"}>{event.paid ? "Ja" : "Nein"}</dd></div>
            {event.fulfillmentType === "pickup" ? <div><dt className="mb-1 text-xs text-[#607673]">Abholung in der Filiale</dt><dd>{event.store} · {event.time} Uhr</dd></div> :
              <div><dt className="mb-1 flex items-center gap-2 text-xs text-[#607673]"><MapPin className="h-3.5 w-3.5" />Lieferadresse</dt><dd className="catering-detail">{event.address}</dd></div>}
            {event.fulfillmentType !== "pickup" && !!event.deliveries?.length && <div><dt className="mb-1 text-xs text-[#607673]">Lieferaufteilung</dt><dd className="space-y-2">
              {event.deliveries.map((delivery, index) => <div key={delivery.id} className="rounded border p-2">
                <span className="font-medium">Lieferung {index + 1} · {delivery.store || event.store}</span>: {delivery.vehicle} · {delivery.time} Uhr · {delivery.itemCount} Artikel
              </div>)}
            </dd></div>}
            <div><dt className="mb-1 flex items-center gap-2 text-xs text-[#607673]"><User className="h-3.5 w-3.5" />Kontaktperson</dt><dd className="catering-detail">{event.contactName}</dd></div>
            <div><dt className="mb-1 flex items-center gap-2 text-xs text-[#607673]"><Phone className="h-3.5 w-3.5" />Telefon</dt><dd className="catering-detail">{event.contactPhone}</dd></div>
          </dl>
        </div>
      </article>)}
    </section>}

    <Dialog open={editorOpen} onOpenChange={open => { if (!busy) setEditorOpen(open); }}>
      <DialogContent className="catering-dialog max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-xl" onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onInteractOutside={event => event.preventDefault()}>
        <DialogHeader><DialogTitle>{editingId ? "Catering-Termin bearbeiten" : "Neuer Catering-Termin"}</DialogTitle><DialogDescription>E-Mail-Adresse, Rechnungsadresse, Rechnungsnummer und Notizen sind optional. Die übrigen Textfelder sind Pflichtfelder.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <fieldset disabled={busy} className="space-y-4">
            <legend className="sr-only">Termindaten</legend>
            <div className={`space-y-1.5 rounded-lg border-2 p-3 ${form.fromLandingPage ? "border-fuchsia-600 bg-fuchsia-50" : "border-[#dbe6e2]"}`}>
              <Label htmlFor="catering-source" className="font-semibold">Anfrage über Landingpage (LP)?</Label>
              <select id="catering-source" required className="flex min-h-11 w-full rounded-md border border-input bg-white px-3 text-sm font-semibold" value={form.fromLandingPage ? "yes" : "no"} onChange={event => update("fromLandingPage", event.target.value === "yes")}>
                <option value="no">Nein – kein Rabatt</option>
                <option value="yes">Ja – 10 % Rabatt</option>
              </select>
              {form.fromLandingPage && <p className="text-sm font-bold text-fuchsia-700">Dieser Auftrag bekommt 10% Rabatt (Mittagskracher ausgeschlossen)</p>}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="catering-date">Datum</Label><Input id="catering-date" type="date" min="1900-01-01" max="9999-12-31" required value={form.date} onChange={event => update("date", event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="catering-time">Uhrzeit</Label><Input id="catering-time" type="time" required value={form.time} onChange={event => update("time", event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="catering-store">Filiale</Label><select id="catering-store" required className="flex min-h-11 w-full rounded-md border border-input px-3 text-sm" value={form.store} onChange={event => update("store", event.target.value as CateringInput["store"])}>{STORES.map(store => <option key={store} value={store}>{store}</option>)}</select></div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="catering-fulfillment">Lieferung oder Abholung</Label>
              <select id="catering-fulfillment" required className="flex min-h-11 w-full rounded-md border border-input px-3 text-sm font-semibold" value={form.fulfillmentType} onChange={event => update("fulfillmentType", event.target.value as CateringInput["fulfillmentType"])}>
                <option value="delivery">LIEFERUNG</option>
                <option value="pickup">ABHOLUNG</option>
              </select>
            </div>
            {form.fulfillmentType === "delivery" ? <>
              <div className="space-y-1.5"><Label htmlFor="catering-address">Lieferadresse</Label><Textarea id="catering-address" required maxLength={2000} rows={2} placeholder="Straße, Hausnummer, PLZ und Ort" value={form.address} onChange={event => update("address", event.target.value)} /></div>
              <CateringDeliveriesForm value={form.deliveries} onChange={rows => update("deliveries", rows)} disabled={busy} defaultStore={form.store} />
            </> : <p className="rounded-lg bg-violet-50 p-3 text-sm text-violet-900">Abholung in der Filiale {form.store} zur angegebenen Uhrzeit. Eine Lieferadresse ist nicht erforderlich.</p>}
            <div className="space-y-1.5">
              <Label htmlFor="catering-billing-address">Rechnungsadresse (optional)</Label>
              <Textarea id="catering-billing-address" maxLength={2000} rows={3} placeholder="Firma / Name, Straße, Hausnummer, PLZ und Ort" value={form.billingAddress} onChange={event => update("billingAddress", event.target.value)} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="catering-contact">Kontaktperson</Label><Input id="catering-contact" required maxLength={200} autoComplete="name" value={form.contactName} onChange={event => update("contactName", event.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="catering-phone">Telefon Kontaktperson</Label><Input id="catering-phone" required type="tel" maxLength={80} autoComplete="tel" placeholder="Telefonnummer oder Durchwahl" value={form.contactPhone} onChange={event => update("contactPhone", event.target.value)} /></div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="catering-email">E-Mail Kontaktperson (optional)</Label>
              <Input id="catering-email" type="email" maxLength={254} autoComplete="email" value={form.email} onChange={event => update("email", event.target.value)} />
            </div>
            <div className="space-y-1.5"><Label htmlFor="catering-order">Bestellung</Label><Textarea id="catering-order" required maxLength={10000} rows={4} placeholder="Speisen, Mengen und besondere Wünsche" value={form.order} onChange={event => update("order", event.target.value)} /></div>
            <div className="space-y-1.5"><Label htmlFor="catering-notes">Notizen <span className="font-normal text-[#607673]">(optional)</span></Label><Textarea id="catering-notes" maxLength={10000} rows={2} placeholder="Interne Hinweise zur Vorbereitung oder Lieferung" value={form.notes} onChange={event => update("notes", event.target.value)} /></div>
          </fieldset>
          <fieldset disabled={busy} className="space-y-4 rounded-lg border border-[#dbe6e2] bg-[#f2f7f4] p-4">
            <legend className="px-2 font-semibold">RECHNUNG</legend>
            {form.fromLandingPage && <p className="rounded-md bg-fuchsia-600 px-3 py-2 text-sm font-bold text-white" data-testid="invoice-lp-discount">
              Landingpage – bei der Rechnung 10% Rabatt abziehen (Mittagskracher ausgeschlossen).
            </p>}
            <div className="space-y-1.5">
              <Label htmlFor="catering-invoiced">Rechnung bereits gestellt</Label>
              <select id="catering-invoiced" className="flex min-h-11 w-full rounded-md border border-input px-3 text-sm" value={form.invoiced ? "yes" : "no"} onChange={event => update("invoiced", event.target.value === "yes")}>
                <option value="no">Nein</option>
                <option value="yes">Ja</option>
              </select>
            </div>
            {form.invoiced && <div className="space-y-1.5">
              <Label htmlFor="catering-invoice-number">Rechnungsnummer</Label>
              <Input id="catering-invoice-number" required maxLength={100} placeholder="z. B. RE-2026-001" value={form.invoiceNumber} onChange={event => update("invoiceNumber", event.target.value)} />
            </div>}
            {form.invoiced && <div className="space-y-1.5">
              <Label htmlFor="catering-invoice-amount">Rechnungsbetrag in €</Label>
              <Input id="catering-invoice-amount" required inputMode="decimal" maxLength={20} placeholder="z. B. 245,50" value={amountInput}
                onChange={event => { setAmountInput(event.target.value); setFormError(""); if (save.isError) save.reset(); }} data-testid="input-invoice-amount" />
            </div>}
            <div className="space-y-1.5">
              <Label htmlFor="catering-paid">Rechnung bereits bezahlt</Label>
              <select id="catering-paid" className="flex min-h-11 w-full rounded-md border border-input px-3 text-sm" value={form.paid ? "yes" : "no"} onChange={event => update("paid", event.target.value === "yes")}>
                <option value="no">Nein</option>
                <option value="yes">Ja</option>
              </select>
            </div>
          </fieldset>
          {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
          {save.isError && <ApiError error={save.error} />}
          <div className="flex flex-col-reverse gap-2 border-t border-[#dbe6e2] pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setEditorOpen(false)}>Abbrechen</Button>
            <Button type="submit" disabled={busy} className="bg-[#216a5d] text-[#f8fcfa] hover:bg-[#185347]">{save.isPending ? "Wird gespeichert …" : checkingConflicts ? "Termine werden geprüft …" : editingId ? "Änderungen speichern" : "Termin anlegen"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
    <AlertDialog open={!!deleteTarget} onOpenChange={open => { if (!busy && !open) setDeleteTarget(null); }}>
      <AlertDialogContent className="max-h-[90dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-xl">
        <AlertDialogHeader><AlertDialogTitle>Catering-Termin löschen?</AlertDialogTitle><AlertDialogDescription>
          {deleteTarget && `${deleteTarget.store} · ${longDate(deleteTarget.date)} · ${deleteTarget.time} Uhr.`} Dieser Termin wird unwiderruflich gelöscht.
        </AlertDialogDescription></AlertDialogHeader>
        {remove.isError && <ApiError error={remove.error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Abbrechen</AlertDialogCancel>
          <Button variant="destructive" disabled={busy} onClick={confirmDelete}>{remove.isPending ? "Wird gelöscht …" : "Termin endgültig löschen"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
