import { appFetch } from "@/lib/app-access";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Bike, Car, CheckCircle2, Clock, Loader2, MapPin, Phone, Printer, Store, User, UtensilsCrossed, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { EmployeeWorkflowState } from "@/lib/types";
import { cateringReceiptHtml, printCateringReceipt } from "./catering-usb-print";

export interface TerminalCateringEvent {
  id: string;
  date: string;
  time: string;
  store: string;
  fulfillmentType: "delivery" | "pickup";
  address: string;
  deliveries: { id: string; store?: string; vehicle: "Auto" | "E-Bike"; time: string; itemCount: number }[];
  order: string;
  notes: string;
  contactName: string;
  contactPhone: string;
  slotTimes: string[];
}

const TERMINAL_AREA_NAME = "Terminal";

/** Today's caterings for the selected store + shift. Only active inside the Terminal area. */
export function useTerminalCatering(state: EmployeeWorkflowState, active: boolean) {
  const store = state.selectedStore;
  const shift = state.selectedShift;
  const enabled = active && !!store && !!shift;
  const { data } = useQuery<{ date: string; events: TerminalCateringEvent[]; printMode?: "usb" | "cloud" }>({
    queryKey: ["/api/terminal/catering-today", store, shift],
    queryFn: async () => {
      const res = await appFetch(`/api/terminal/catering-today?store=${encodeURIComponent(store!)}&shift=${encodeURIComponent(shift!)}`);
      if (!res.ok) throw new Error("Catering-Infos konnten nicht geladen werden.");
      return res.json();
    },
    enabled,
    refetchInterval: 5 * 60 * 1000,
  });
  return enabled ? data?.events ?? [] : [];
}

/** How this store prints: "usb" = browser print dialog on the PC with the printer, "cloud" = printer pulls the job. */
export function useTerminalPrintMode(state: EmployeeWorkflowState): "usb" | "cloud" {
  const { data } = useQuery<{ printMode?: "usb" | "cloud" }>({
    queryKey: ["/api/terminal/catering-today", state.selectedStore, state.selectedShift],
    enabled: false,
  });
  return data?.printMode ?? "cloud";
}

export const isTerminalArea = (state: EmployeeWorkflowState) =>
  state.selectedAreaName === TERMINAL_AREA_NAME;

const shiftLabel = (state: EmployeeWorkflowState) => {
  if (state.selectedStore === "TS17") return state.selectedShift === "frühschicht" ? "START" : "ENDE";
  return state.selectedShift === "frühschicht" ? "Frühschicht" : "Spätschicht";
};

/** Short notice on the Digitales Whiteboard. */
export function TerminalCateringNotice({ events, state }: { events: TerminalCateringEvent[]; state: EmployeeWorkflowState }) {
  if (events.length === 0) return null;
  const times = Array.from(new Set(events.flatMap(e => e.slotTimes))).sort();
  return (
    <div className="rounded-lg border-2 border-orange-500 bg-orange-50 px-4 py-3" role="status" data-testid="notice-terminal-catering">
      <p className="font-bold text-orange-800 flex items-center gap-2">
        <UtensilsCrossed size={18} className="shrink-0" />
        Heute Catering – {state.selectedStore}, {shiftLabel(state)}
      </p>
      <p className="text-sm text-orange-900 mt-1">
        {events.length === 1 ? "1 Catering" : `${events.length} Caterings`} um {times.join(", ")} Uhr.
        Alle Details unter „Kategorie auswählen“ → <strong>Catering</strong>.
      </p>
    </div>
  );
}

/** Tile in "Kategorie auswählen". */
export function TerminalCateringTile({ events, onOpen }: { events: TerminalCateringEvent[]; onOpen: () => void }) {
  if (events.length === 0) return null;
  const times = Array.from(new Set(events.flatMap(e => e.slotTimes))).sort();
  return (
    <Button
      variant="outline"
      onClick={onOpen}
      className="selection-button w-full h-auto whitespace-normal flex-col items-stretch py-3 border-2 border-orange-500 bg-orange-500 text-white hover:bg-orange-600 hover:border-orange-600 hover:text-white"
      data-testid="button-subcategory-catering"
    >
      <div className="flex items-center gap-2 w-full">
        <UtensilsCrossed size={20} className="text-white" />
        <span className="font-medium text-left leading-snug flex-1">Catering</span>
        <span className="text-sm font-semibold">{times.join(", ")} Uhr</span>
      </div>
      <div className="flex justify-center w-full mt-1.5">
        <span className="text-xs font-bold text-orange-600 bg-white rounded-full px-3 py-0.5">
          HEUTE CATERING – BITTE LESEN
        </span>
      </div>
    </Button>
  );
}

function Row({ icon: Icon, label, children }: { icon: typeof Clock; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <Icon size={16} className="text-gray-500 mt-0.5 shrink-0" />
      <div><span className="text-gray-500">{label}: </span><span className="text-gray-900">{children}</span></div>
    </div>
  );
}

type PrintState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "waiting"; jobId: string; since: number }
  | { kind: "done" }
  | { kind: "error"; message: string };

/** Sends the order to the store's receipt printer (Star CloudPRNT) and follows the job until it is printed. */
function PrintButton({ event, state }: { event: TerminalCateringEvent; state: EmployeeWorkflowState }) {
  const [print, setPrint] = useState<PrintState>({ kind: "idle" });

  useEffect(() => {
    if (print.kind !== "waiting") return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await appFetch(`/api/terminal/catering-print/${encodeURIComponent(print.jobId)}`);
        const body = await res.json();
        if (cancelled) return;
        if (body.status === "done") setPrint({ kind: "done" });
        else if (body.status === "failed") setPrint({ kind: "error", message: body.message || "Der Drucker hat einen Fehler gemeldet." });
        else if (body.status === "expired") setPrint({ kind: "error", message: "Der Drucker hat den Auftrag nicht abgeholt." });
        else if (Date.now() - print.since > 45_000) {
          setPrint({ kind: "error", message: `Der Drucker in ${state.selectedStore} reagiert nicht. Ist er eingeschaltet und mit dem Internet verbunden? Der Auftrag wird noch bis zu 15 Minuten nachgedruckt, sobald er erreichbar ist.` });
        }
      } catch { /* keep polling */ }
    }, 2000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [print, state.selectedStore]);

  const printMode = useTerminalPrintMode(state);
  const send = async () => {
    if (printMode === "usb") {
      try {
        await printCateringReceipt(cateringReceiptHtml(event, state.selectedStore!, shiftLabel(state)));
        setPrint({ kind: "idle" });
      } catch {
        setPrint({ kind: "error", message: "Druckfenster konnte nicht geöffnet werden. Bitte erneut versuchen." });
      }
      return;
    }
    setPrint({ kind: "sending" });
    try {
      const res = await appFetch("/api/terminal/catering-print", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: event.id, store: state.selectedStore, shift: state.selectedShift }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return setPrint({ kind: "error", message: body.message || "Druckauftrag konnte nicht gesendet werden." });
      setPrint({ kind: "waiting", jobId: body.id, since: Date.now() });
    } catch {
      setPrint({ kind: "error", message: "Keine Verbindung. Bitte erneut versuchen." });
    }
  };

  const busy = print.kind === "sending" || print.kind === "waiting";
  return (
    <div className="pt-2 space-y-2">
      <Button onClick={send} disabled={busy} className="w-full bg-gray-900 hover:bg-gray-800 text-white" data-testid={`button-print-catering-${event.id}`}>
        {busy ? <Loader2 size={16} className="mr-2 animate-spin" /> : <Printer size={16} className="mr-2" />}
        {print.kind === "sending" ? "Wird gesendet…" : print.kind === "waiting" ? "Wird gedruckt…" : print.kind === "done" ? "Erneut drucken" : "Drucken"}
      </Button>
      {print.kind === "done" && (
        <p className="text-sm text-green-700 flex items-center gap-1.5" role="status"><CheckCircle2 size={16} />Auftrag wurde gedruckt.</p>
      )}
      {print.kind === "error" && (
        <p className="text-sm text-red-700 flex items-start gap-1.5" role="alert"><AlertCircle size={16} className="mt-0.5 shrink-0" />{print.message}</p>
      )}
    </div>
  );
}

/** Read-only details of today's caterings. */
export function TerminalCateringDetails({ events, state, onBack }: { events: TerminalCateringEvent[]; state: EmployeeWorkflowState; onBack: () => void }) {
  const dateLabel = events[0] ? new Date(`${events[0].date}T12:00:00`).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }) : "";
  return (
    <Card className="shadow-sm border border-gray-200">
      <CardContent className="pt-6 space-y-4">
        <div>
          <h2 className="text-xl font-medium flex items-center gap-2">
            <UtensilsCrossed className="text-orange-600" size={22} />
            Catering heute
          </h2>
          <p className="text-sm text-gray-600">{dateLabel} · {state.selectedStore} · {shiftLabel(state)}</p>
        </div>

        {events.map(event => {
          const pickup = event.fulfillmentType === "pickup";
          return (
            <div key={event.id} className="rounded-lg border-2 border-orange-300 bg-orange-50 p-4 space-y-2" data-testid={`catering-detail-${event.id}`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-lg font-bold text-gray-900">{event.time} Uhr</span>
                <span className={`text-xs font-bold rounded-full px-3 py-1 text-white ${pickup ? "bg-blue-600" : "bg-green-600"}`}>
                  {pickup ? "ABHOLUNG" : "LIEFERUNG"}
                </span>
              </div>
              <Row icon={Store} label="Filiale">{event.store}</Row>
              {!pickup && event.address && <Row icon={MapPin} label="Lieferadresse"><span className="whitespace-pre-line">{event.address}</span></Row>}
              <Row icon={User} label="Ansprechpartner">{event.contactName}</Row>
              <Row icon={Phone} label="Telefon"><a href={`tel:${event.contactPhone}`} className="text-blue-700 underline">{event.contactPhone}</a></Row>

              {!pickup && event.deliveries.length > 0 && (
                <div className="pt-1">
                  <p className="text-sm font-semibold text-gray-800 mb-1">Teillieferungen</p>
                  <ul className="space-y-1">
                    {[...event.deliveries].sort((a, b) => a.time.localeCompare(b.time)).map(d => (
                      <li key={d.id} className="text-sm flex items-center gap-2 flex-wrap">
                        <Clock size={14} className="text-gray-500" />
                        <span className="font-medium">{d.time} Uhr</span>
                        <span>· {d.store || event.store}</span>
                        <span className="inline-flex items-center gap-1">· {d.vehicle === "Auto" ? <Car size={14} /> : <Bike size={14} />}{d.vehicle}</span>
                        <span>· {d.itemCount} Stück</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-1">
                <p className="text-sm font-semibold text-gray-800">Bestellung</p>
                <p className="text-sm text-gray-900 whitespace-pre-line">{event.order}</p>
              </div>
              {event.notes && (
                <div>
                  <p className="text-sm font-semibold text-gray-800">Hinweise</p>
                  <p className="text-sm text-gray-900 whitespace-pre-line">{event.notes}</p>
                </div>
              )}
              <PrintButton event={event} state={state} />
            </div>
          );
        })}

        <Button variant="outline" onClick={onBack} className="w-full" data-testid="button-back-from-catering">
          <ArrowLeft size={16} className="mr-2" />
          Zurück zur Kategorieauswahl
        </Button>
      </CardContent>
    </Card>
  );
}
