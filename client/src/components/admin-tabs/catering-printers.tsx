import { useQuery } from "@tanstack/react-query";
import { Copy, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type PrinterInfo = { store: string; kind: "star" | "epson" | "usb" | null; model: string | null; path: string | null; lastSeenAt: string | null; online: boolean };

/** Setup + status of the per-store receipt printers (Star CloudPRNT). */
export function CateringPrinters() {
  const { toast } = useToast();
  const printers = useQuery<PrinterInfo[]>({
    queryKey: ["/api/catering-events/printers"],
    queryFn: async () => (await apiRequest("GET", "/api/catering-events/printers")).json(),
    refetchInterval: 30_000,
    retry: false,
  });
  if (!printers.isSuccess) return null;

  const copy = async (url: string, store: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Kopiert", description: `Drucker-Adresse für ${store} in die Zwischenablage kopiert.` });
    } catch {
      toast({ title: "Kopieren nicht möglich", description: "Bitte die Adresse manuell markieren und kopieren.", variant: "destructive" });
    }
  };

  return (
    <details className="catering-panel px-4 py-3 sm:px-5" data-testid="panel-catering-printers">
      <summary className="cursor-pointer font-semibold flex items-center gap-2">
        <Printer className="h-4 w-4" aria-hidden="true" />Bondrucker
        <span className="text-xs font-normal text-[#607673]">
          {printers.data.filter(p => p.kind).length} von {printers.data.length} eingerichtet
        </span>
      </summary>
      <p className="mt-3 text-sm text-[#607673]">
        Die Adresse bitte aus der veröffentlichten App kopieren. Sie ist geheim – nicht weitergeben.
      </p>
      <ul className="mt-3 space-y-3">
        {printers.data.map(p => {
          const url = p.path ? `${window.location.origin}${p.path}` : "";
          return (
            <li key={p.store} className="rounded-lg border border-[#d8e6df] p-3" data-testid={`printer-${p.store}`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold">{p.store}</span>
                <span className={`text-xs font-semibold rounded-full px-2.5 py-0.5 ${p.kind === "usb" ? "bg-blue-100 text-blue-800" : p.online ? "bg-green-100 text-green-800" : p.lastSeenAt ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-700"}`}>
                  {p.kind === "usb" ? "USB · Druckfenster" : p.online ? "Verbunden" : p.lastSeenAt ? `Zuletzt verbunden: ${new Date(p.lastSeenAt).toLocaleString("de-DE")}` : "Noch nicht eingerichtet"}
                </span>
              </div>
              {p.kind === "usb" ? <>
                <p className="mt-1 text-xs text-[#607673]">{p.model}</p>
                <p className="mt-2 text-xs text-[#607673]">
                  Gedruckt wird über das Druckfenster des Windows-PCs, an dem der Drucker hängt. Dort muss der EPSON-Treiber (TM-m30III) installiert sein.
                  Im Druckfenster einmal den EPSON-Drucker auswählen – der Browser merkt sich die Auswahl.
                </p>
              </> : !p.path ? <p className="mt-2 text-sm text-[#607673]">Druckermodell wird nachgereicht.</p> : <>
                <p className="mt-1 text-xs text-[#607673]">{p.model}</p>
                <div className="mt-2 flex items-center gap-2">
                  <code className="flex-1 break-all rounded bg-[#f2f7f4] px-2 py-1 text-xs">{url}</code>
                  <Button type="button" variant="outline" size="sm" onClick={() => copy(url, p.store)} aria-label={`Adresse für ${p.store} kopieren`}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <p className="mt-2 text-xs text-[#607673]">
                  {p.kind === "epson"
                    ? <>Einrichtung: Im Browser die IP-Adresse des Druckers öffnen (Anmeldung mit Benutzer „epson“, Passwort = Seriennummer) → <strong>Server Direct Print</strong> aktivieren → Adresse oben als URL eintragen, Intervall 5 Sekunden → speichern.</>
                    : <>Einrichtung: Im Drucker unter <strong>CloudPRNT</strong> die Adresse oben eintragen und CloudPRNT aktivieren.</>}
                </p>
              </>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
