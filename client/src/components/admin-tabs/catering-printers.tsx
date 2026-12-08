import { useQuery } from "@tanstack/react-query";
import { Copy, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type PrinterInfo = { store: string; path: string; lastSeenAt: string | null; online: boolean };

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
          {printers.data.filter(p => p.online).length} von {printers.data.length} verbunden
        </span>
      </summary>
      <p className="mt-3 text-sm text-[#607673]">
        Im Drucker (Star mC-Print3) unter <strong>CloudPRNT</strong> die Server-Adresse der jeweiligen Filiale eintragen und CloudPRNT aktivieren.
        Die Adresse bitte aus der veröffentlichten App kopieren. Sie ist geheim – nicht weitergeben.
      </p>
      <ul className="mt-3 space-y-3">
        {printers.data.map(p => {
          const url = `${window.location.origin}${p.path}`;
          return (
            <li key={p.store} className="rounded-lg border border-[#d8e6df] p-3" data-testid={`printer-${p.store}`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-semibold">{p.store}</span>
                <span className={`text-xs font-semibold rounded-full px-2.5 py-0.5 ${p.online ? "bg-green-100 text-green-800" : p.lastSeenAt ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-700"}`}>
                  {p.online ? "Verbunden" : p.lastSeenAt ? `Zuletzt verbunden: ${new Date(p.lastSeenAt).toLocaleString("de-DE")}` : "Noch nicht eingerichtet"}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <code className="flex-1 break-all rounded bg-[#f2f7f4] px-2 py-1 text-xs">{url}</code>
                <Button type="button" variant="outline" size="sm" onClick={() => copy(url, p.store)} aria-label={`Adresse für ${p.store} kopieren`}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
