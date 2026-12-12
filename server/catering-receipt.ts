import type { CateringEvent } from "@shared/schema";

/** 80 mm paper, font A → 48 characters per line (Star mC-Print3). */
const WIDTH = 48;

type Line = { text: string; bold?: boolean; big?: boolean; center?: boolean };

function wrap(text: string, width = WIDTH): string[] {
  const out: string[] = [];
  for (const paragraph of text.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let rest = word;
      while (rest.length > width) {
        if (line) { out.push(line); line = ""; }
        out.push(rest.slice(0, width));
        rest = rest.slice(width);
      }
      if (!line) line = rest;
      else if (line.length + 1 + rest.length <= width) line += ` ${rest}`;
      else { out.push(line); line = rest; }
    }
    out.push(line);
  }
  return out;
}

const shiftLabel = (store: string, shift: string) =>
  store === "TS17" ? (shift === "frühschicht" ? "START" : "ENDE") : (shift === "frühschicht" ? "Frühschicht" : "Spätschicht");

function receiptLines(event: CateringEvent, store: string, shift: string, printedAt: Date): Line[] {
  const pickup = event.fulfillmentType === "pickup";
  const date = new Date(`${event.date}T12:00:00Z`).toLocaleDateString("de-DE", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  const rule: Line = { text: "-".repeat(WIDTH) };
  const lines: Line[] = [
    { text: "CATERING", big: true, center: true },
    { text: pickup ? "ABHOLUNG" : "LIEFERUNG", bold: true, center: true },
    { text: date, center: true },
    { text: `Für ${store} · ${shiftLabel(store, shift)}`, center: true },
    rule,
    { text: `Uhrzeit: ${event.time} Uhr`, big: true },
    { text: `Filiale: ${event.store}`, bold: true },
  ];
  if (!pickup && event.address) lines.push({ text: "Lieferadresse:", bold: true }, ...wrap(event.address).map(text => ({ text })));
  lines.push(...wrap(`Ansprechpartner: ${event.contactName}`).map(text => ({ text })));
  lines.push({ text: `Telefon: ${event.contactPhone}` });

  if (!pickup && event.deliveries.length > 0) {
    lines.push(rule, { text: "TEILLIEFERUNGEN", bold: true });
    for (const d of [...event.deliveries].sort((a, b) => a.time.localeCompare(b.time))) {
      lines.push({ text: `${d.time} Uhr · ${d.store || event.store} · ${d.vehicle} · ${d.itemCount} Stück`, bold: (d.store || event.store) === store });
    }
  }

  lines.push(rule, { text: "BESTELLUNG", bold: true }, ...wrap(event.order).map(text => ({ text })));
  if (event.notes) lines.push(rule, { text: "HINWEISE", bold: true }, ...wrap(event.notes).map(text => ({ text })));

  const stamp = printedAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  lines.push(rule, { text: `Gedruckt: ${stamp}`, center: true }, { text: "" }, { text: "" });
  return lines;
}

/** Windows-1252 encoding for the printer; unknown characters become "?". */
const CP1252_EXTRA: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97,
};
function cp1252(text: string): number[] {
  return Array.from(text).map(ch => {
    const code = ch.codePointAt(0)!;
    if (code < 0x80 || (code >= 0xa0 && code <= 0xff)) return code;
    return CP1252_EXTRA[ch] ?? 0x3f;
  });
}

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;

/** StarPRNT command bytes (application/vnd.star.starprnt). */
export function cateringReceiptStarPrnt(event: CateringEvent, store: string, shift: string, printedAt = new Date()): Buffer {
  const bytes: number[] = [ESC, 0x40, ESC, GS, 0x74, 32]; // init, code page 1252
  for (const line of receiptLines(event, store, shift, printedAt)) {
    bytes.push(ESC, GS, 0x61, line.center ? 1 : 0);
    bytes.push(ESC, 0x69, line.big ? 1 : 0, line.big ? 1 : 0);
    bytes.push(ESC, line.bold || line.big ? 0x45 : 0x46);
    bytes.push(...cp1252(line.text), LF);
  }
  bytes.push(ESC, 0x46, ESC, 0x69, 0, 0, ESC, 0x64, 3); // reset, feed + partial cut
  return Buffer.from(bytes);
}

/** Plain-text fallback (ASCII only, umlauts transliterated). */
export function cateringReceiptText(event: CateringEvent, store: string, shift: string, printedAt = new Date()): string {
  const ascii = (s: string) => s.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe")
    .replace(/Ü/g, "Ue").replace(/ß/g, "ss").replace(/[·•]/g, "-").replace(/[–—]/g, "-").replace(/[„“”]/g, "\"").replace(/[‚‘’]/g, "'")
    .replace(/€/g, "EUR").replace(/[^\x20-\x7e\n]/g, "?");
  return receiptLines(event, store, shift, printedAt).map(line => {
    const text = ascii(line.text);
    return line.center ? text.padStart(Math.floor((WIDTH + text.length) / 2)) : text;
  }).join("\n") + "\n";
}

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Epson ePOS-Print XML document (for TM printers, e.g. TM-m30III / M267E). */
export function cateringReceiptEposXml(event: CateringEvent, store: string, shift: string, printedAt = new Date()): string {
  const parts: string[] = ['<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">', '<text lang="en"/>'];
  for (const line of receiptLines(event, store, shift, printedAt)) {
    const size = line.big ? 2 : 1;
    parts.push(`<text align="${line.center ? "center" : "left"}" width="${size}" height="${size}" em="${line.bold || line.big ? "true" : "false"}">${xmlEscape(line.text)}&#10;</text>`);
  }
  parts.push('<text width="1" height="1" em="false" align="left"/>', '<feed line="2"/>', '<cut type="feed"/>', "</epos-print>");
  return parts.join("");
}
