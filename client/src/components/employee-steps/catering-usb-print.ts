import type { TerminalCateringEvent } from "./terminal-catering";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Two 80 mm receipts in one print job (EPSON TM-m30III via Windows driver, browser print dialog):
 * 1. Fahrerbon – address, time, contact, phone (only for deliveries)
 * 2. Küchenbon – everything the kitchen needs (time, deliveries, order, notes)
 * Each receipt is its own page, so the driver cuts between them.
 */
export function cateringReceiptHtml(event: TerminalCateringEvent, store: string, shiftLabel: string): string {
  const pickup = event.fulfillmentType === "pickup";
  const date = new Date(`${event.date}T12:00:00`).toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  const printed = new Date().toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const deliveries = [...event.deliveries].sort((a, b) => a.time.localeCompare(b.time));
  const footer = `<hr><p class="c">Gedruckt: ${esc(printed)}</p>`;
  const head = (title: string) => `<p class="c xl">${title}</p>
<p class="c l">CATERING · ${pickup ? "ABHOLUNG" : "LIEFERUNG"}</p>
<p class="c">${esc(date)}</p>
<p class="c">${esc(`${store} · ${shiftLabel}`)}</p><hr>`;

  const driver = pickup ? "" : `<section class="bon">${head("FAHRERBON")}
<p class="l">Uhrzeit: ${esc(event.time)} Uhr</p>
${deliveries.length > 0 ? `<p class="b">Teillieferungen:</p>${deliveries.map(d =>
    `<p class="${(d.store || event.store) === store ? "b" : ""}">${esc(`${d.time} Uhr · ${d.store || event.store} · ${d.vehicle} · ${d.itemCount} Stück`)}</p>`).join("")}` : ""}
<hr><p class="b">Lieferadresse:</p><p class="m">${esc(event.address)}</p>
<hr><p class="b">Ansprechpartner:</p><p class="m">${esc(event.contactName)}</p>
<p class="b">Telefon:</p><p class="m">${esc(event.contactPhone)}</p>
${footer}</section>`;

  const kitchen = `<section class="bon">${head("KÜCHENBON")}
<p class="l">${pickup ? "Abholung" : "Lieferung"}: ${esc(event.time)} Uhr</p>
<p class="b">Filiale: ${esc(event.store)}</p>
${!pickup && deliveries.length > 0 ? `<hr><p class="b">TEILLIEFERUNGEN</p>${deliveries.map(d =>
    `<p class="${(d.store || event.store) === store ? "b" : ""}">${esc(`${d.time} Uhr · ${d.store || event.store} · ${d.vehicle} · ${d.itemCount} Stück`)}</p>`).join("")}` : ""}
<hr><p class="b">BESTELLUNG</p><p class="m">${esc(event.order)}</p>
${event.notes ? `<hr><p class="b">HINWEISE</p><p>${esc(event.notes)}</p>` : ""}
${footer}</section>`;

  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Catering ${esc(event.time)}</title><style>
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font: 12px/1.35 Arial, Helvetica, sans-serif; color: #000; }
.bon { width: 72mm; margin: 0 auto; padding: 2mm 0 6mm; break-after: page; page-break-after: always; }
.bon:last-child { break-after: auto; page-break-after: auto; }
p { margin: 0; white-space: pre-wrap; word-wrap: break-word; }
.c { text-align: center; } .b { font-weight: bold; } .xl { font-size: 22px; font-weight: bold; } .l { font-size: 16px; font-weight: bold; } .m { font-size: 14px; }
hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
</style></head><body>
${driver}
${kitchen}
</body></html>`;
}

/** Opens the browser print dialog for the receipt (hidden iframe, no popup). */
export function printCateringReceipt(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    if (!win) { frame.remove(); return reject(new Error("Druckfenster konnte nicht geöffnet werden.")); }
    const cleanup = () => setTimeout(() => frame.remove(), 1000);
    win.addEventListener("afterprint", cleanup);
    win.document.open();
    win.document.write(html);
    win.document.close();
    setTimeout(() => {
      try { win.focus(); win.print(); resolve(); } catch (e) { reject(e); }
      setTimeout(() => frame.remove(), 60_000);
    }, 250);
  });
}
