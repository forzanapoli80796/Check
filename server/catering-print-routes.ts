import type { Express } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, lt } from "drizzle-orm";
import { db } from "./db";
import { cateringEvents, cateringPrinters, cateringPrintJobs } from "@shared/schema";
import { cateringSlotsForShift } from "@shared/catering-conflicts";
import { cateringReceiptEposXml, cateringReceiptStarPrnt, cateringReceiptText } from "./catering-receipt";

const STORES = ["JP23", "KP5", "TS17"] as const;
const SHIFTS = ["frühschicht", "spätschicht"] as const;
const STARPRNT = "application/vnd.star.starprnt";
const TEXT = "text/plain";
/** Pending jobs older than this are not printed any more (avoids surprise prints hours later). */
const JOB_MAX_AGE_MS = 15 * 60 * 1000;
/** A printer counts as online if it polled within this window (CloudPRNT polls every few seconds). */
const ONLINE_MS = 2 * 60 * 1000;

export function berlinToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Secret per-store key that goes into the printer's CloudPRNT URL. */
export function printerKey(store: string) {
  if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET fehlt.");
  return createHmac("sha256", process.env.SESSION_SECRET).update(`cloudprnt:${store}`).digest("hex").slice(0, 32);
}
const validKey = (store: string, key: string) => {
  const expected = Buffer.from(printerKey(store));
  const given = Buffer.from(key || "");
  return given.length === expected.length && timingSafeEqual(given, expected);
};
export const cloudPrntPath = (store: string) => `/api/cloudprnt/${store}/${printerKey(store)}`;
export const epsonPath = (store: string) => `/api/epson-sdp/${store}/${printerKey(store)}`;

/** Printer model per store. null = not yet known. */
export const PRINTER_MODELS: Record<string, { kind: "star" | "epson" | "usb"; label: string } | null> = {
  // USB at the store's Windows PC → printed from the browser's print dialog, no server queue.
  KP5: { kind: "usb", label: "EPSON TM-m30III (M267E) – per USB am Windows-PC" },
  JP23: null,
  TS17: null,
};

async function expireOldJobs(store: string) {
  await db.update(cateringPrintJobs).set({ status: "expired", finishedAt: new Date(), message: "Drucker hat den Auftrag nicht rechtzeitig abgeholt." })
    .where(and(eq(cateringPrintJobs.store, store), eq(cateringPrintJobs.status, "pending"), lt(cateringPrintJobs.createdAt, new Date(Date.now() - JOB_MAX_AGE_MS))));
}

const lastSeenWrite = new Map<string, number>();
async function touchPrinter(store: string, mac: string) {
  const now = Date.now();
  if (now - (lastSeenWrite.get(store) ?? 0) < 30_000) return;
  lastSeenWrite.set(store, now);
  await db.insert(cateringPrinters).values({ store, mac, lastSeenAt: new Date() })
    .onConflictDoUpdate({ target: cateringPrinters.store, set: { mac, lastSeenAt: new Date() } });
}

export function registerCateringPrintRoutes(app: Express) {
  // ---- Star CloudPRNT protocol: the store's printer polls this URL ----
  app.all("/api/cloudprnt/:store/:key", async (req, res) => {
    const store = req.params.store;
    if (!(STORES as readonly string[]).includes(store) || !validKey(store, req.params.key)) return res.status(404).end();
    res.setHeader("Cache-Control", "no-store");
    try {
      const mac = String(req.body?.printerMAC || req.query.mac || "");
      await touchPrinter(store, mac);

      if (req.method === "POST") {
        await expireOldJobs(store);
        const [job] = await db.select().from(cateringPrintJobs)
          .where(and(eq(cateringPrintJobs.store, store), eq(cateringPrintJobs.status, "pending")))
          .orderBy(asc(cateringPrintJobs.createdAt)).limit(1);
        return res.json(job ? { jobReady: true, mediaTypes: [STARPRNT, TEXT], jobToken: job.id } : { jobReady: false });
      }

      if (req.method === "GET") {
        const token = String(req.query.token || "");
        const [job] = token
          ? await db.select().from(cateringPrintJobs).where(and(eq(cateringPrintJobs.id, token), eq(cateringPrintJobs.store, store)))
          : await db.select().from(cateringPrintJobs).where(and(eq(cateringPrintJobs.store, store), eq(cateringPrintJobs.status, "pending")))
            .orderBy(asc(cateringPrintJobs.createdAt)).limit(1);
        if (!job || !["pending", "printing"].includes(job.status)) return res.status(404).end();
        const [event] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, job.eventId));
        if (!event) {
          await db.update(cateringPrintJobs).set({ status: "failed", finishedAt: new Date(), message: "Catering-Termin wurde gelöscht." }).where(eq(cateringPrintJobs.id, job.id));
          return res.status(404).end();
        }
        await db.update(cateringPrintJobs).set({ status: "printing", fetchedAt: new Date() }).where(eq(cateringPrintJobs.id, job.id));
        const type = String(req.query.type || STARPRNT);
        if (type === TEXT) return res.type(`${TEXT}; charset=us-ascii`).send(cateringReceiptText(event, store, job.shift));
        return res.type(STARPRNT).send(cateringReceiptStarPrnt(event, store, job.shift));
      }

      if (req.method === "DELETE") {
        const code = String(req.query.code || "200");
        const token = String(req.query.token || "");
        const [job] = token
          ? await db.select().from(cateringPrintJobs).where(and(eq(cateringPrintJobs.id, token), eq(cateringPrintJobs.store, store)))
          : await db.select().from(cateringPrintJobs).where(and(eq(cateringPrintJobs.store, store), eq(cateringPrintJobs.status, "printing")))
            .orderBy(asc(cateringPrintJobs.fetchedAt)).limit(1);
        if (job) {
          const ok = code.startsWith("2");
          await db.update(cateringPrintJobs).set({ status: ok ? "done" : "failed", finishedAt: new Date(), message: ok ? "" : `Drucker meldet: ${code}` })
            .where(eq(cateringPrintJobs.id, job.id));
        }
        return res.status(200).end();
      }
      res.status(405).end();
    } catch (error) {
      console.error("CloudPRNT error:", error);
      res.status(503).end();
    }
  });

  // ---- Epson Server Direct Print: the store's TM printer polls this URL ----
  app.post("/api/epson-sdp/:store/:key", async (req, res) => {
    const store = req.params.store;
    if (!(STORES as readonly string[]).includes(store) || !validKey(store, req.params.key)) return res.status(404).end();
    res.setHeader("Cache-Control", "no-store");
    try {
      const body = req.body ?? {};
      await touchPrinter(store, String(body.ID || body.Name || "epson"));
      const type = String(body.ConnectionType || "");

      if (type === "SetResponse") {
        const xml = String(body.ResponseFile || "");
        for (const block of xml.split(/<ePOSPrint>/i).slice(1)) {
          const id = /<printjobid>([^<]*)<\/printjobid>/i.exec(block)?.[1]?.trim();
          if (!id) continue;
          const ok = /success="true"/i.test(block);
          const code = /code="([^"]*)"/i.exec(block)?.[1] || "";
          await db.update(cateringPrintJobs).set({ status: ok ? "done" : "failed", finishedAt: new Date(), message: ok ? "" : `Drucker meldet: ${code || "Fehler"}` })
            .where(and(eq(cateringPrintJobs.id, id), eq(cateringPrintJobs.store, store)));
        }
        return res.status(200).end();
      }

      // GetRequest (default): hand out the oldest pending job, or an empty response if none.
      await expireOldJobs(store);
      const [job] = await db.select().from(cateringPrintJobs)
        .where(and(eq(cateringPrintJobs.store, store), eq(cateringPrintJobs.status, "pending")))
        .orderBy(asc(cateringPrintJobs.createdAt)).limit(1);
      if (!job) return res.status(200).type("text/xml").send("");
      const [event] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, job.eventId));
      if (!event) {
        await db.update(cateringPrintJobs).set({ status: "failed", finishedAt: new Date(), message: "Catering-Termin wurde gelöscht." }).where(eq(cateringPrintJobs.id, job.id));
        return res.status(200).type("text/xml").send("");
      }
      await db.update(cateringPrintJobs).set({ status: "printing", fetchedAt: new Date() }).where(eq(cateringPrintJobs.id, job.id));
      const xml = `<?xml version="1.0" encoding="utf-8"?>
<PrintRequestInfo Version="2.00">
<ePOSPrint>
<Parameter><devid>local_printer</devid><timeout>10000</timeout><printjobid>${job.id}</printjobid></Parameter>
<PrintData>${cateringReceiptEposXml(event, store, job.shift)}</PrintData>
</ePOSPrint>
</PrintRequestInfo>`;
      return res.status(200).type("text/xml; charset=utf-8").send(xml);
    } catch (error) {
      console.error("Epson SDP error:", error);
      res.status(503).end();
    }
  });

  // ---- Terminal: queue a print of today's catering for this store + shift ----
  app.post("/api/terminal/catering-print", async (req, res) => {
    const { eventId, store, shift } = req.body ?? {};
    if (typeof eventId !== "string" || !(STORES as readonly string[]).includes(store) || !(SHIFTS as readonly string[]).includes(shift)) {
      return res.status(400).json({ message: "Ungültige Druckanfrage." });
    }
    try {
      const [event] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, eventId));
      if (!event || event.date !== berlinToday() || cateringSlotsForShift(event, store, shift).length === 0) {
        return res.status(404).json({ message: "Dieser Catering-Auftrag ist für diese Filiale und Schicht heute nicht vorhanden." });
      }
      const [printer] = await db.select().from(cateringPrinters).where(eq(cateringPrinters.store, store));
      if (!printer) return res.status(409).json({ message: `Für ${store} ist noch kein Bondrucker eingerichtet.` });
      const [job] = await db.insert(cateringPrintJobs).values({ store, eventId, shift }).returning();
      res.status(201).json({ id: job.id, status: job.status, printerOnline: Date.now() - printer.lastSeenAt.getTime() < ONLINE_MS });
    } catch {
      res.status(503).json({ message: "Druckauftrag konnte nicht angelegt werden." });
    }
  });

  app.get("/api/terminal/catering-print/:id", async (req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      const [job] = await db.select({ id: cateringPrintJobs.id, store: cateringPrintJobs.store, status: cateringPrintJobs.status, message: cateringPrintJobs.message, createdAt: cateringPrintJobs.createdAt })
        .from(cateringPrintJobs).where(eq(cateringPrintJobs.id, req.params.id));
      if (!job) return res.status(404).json({ message: "Druckauftrag nicht gefunden." });
      if (job.status === "pending" && Date.now() - job.createdAt.getTime() > JOB_MAX_AGE_MS) {
        await expireOldJobs(job.store);
        job.status = "expired";
      }
      res.json({ id: job.id, status: job.status, message: job.message });
    } catch {
      res.status(503).json({ message: "Druckstatus konnte nicht geladen werden." });
    }
  });
}

/** Admin-only (mounted behind the catering admin guard): printer URLs and last contact per store. */
export function registerCateringPrinterAdminRoute(app: Express) {
  app.get("/api/catering-events/printers", async (_req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      const rows = await db.select().from(cateringPrinters);
      res.json(STORES.map(store => {
        const row = rows.find(r => r.store === store);
        const model = PRINTER_MODELS[store];
        return {
          store,
          kind: model?.kind ?? null,
          model: model?.label ?? null,
          path: !model || model.kind === "usb" ? null : model.kind === "epson" ? epsonPath(store) : cloudPrntPath(store),
          lastSeenAt: row?.lastSeenAt ?? null,
          online: !!row && Date.now() - row.lastSeenAt.getTime() < ONLINE_MS,
        };
      }));
    } catch {
      res.status(503).json({ message: "Druckerstatus konnte nicht geladen werden." });
    }
  });
}
