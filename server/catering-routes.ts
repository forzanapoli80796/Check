import type { Express, Request, Response, NextFunction } from "express";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { db } from "./db";
import { cateringEvents, cateringEventInputSchema } from "@shared/schema";
import { cateringSlotsForShift } from "@shared/catering-conflicts";
import { berlinToday, registerCateringPrintRoutes, registerCateringPrinterAdminRoute, PRINTER_MODELS } from "./catering-print-routes";


const COOKIE = "catering_admin";
function signature(payload: string) {
  if (!process.env.SESSION_SECRET) throw new Error("SESSION_SECRET fehlt.");
  return createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest("hex");
}
export function setCateringAdminCookie(res: Response) {
  const payload = `${Date.now() + 8 * 60 * 60 * 1000}.${randomUUID()}`;
  res.cookie(COOKIE, `${payload}.${signature(payload)}`, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000, path: "/api/catering-events",
  });
}
export function requireCateringAdmin(req: Request, res: Response, next: NextFunction) {
  try {
    const raw = req.headers.cookie?.split(";").map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const [expires, nonce, sig] = decodeURIComponent(raw || "").split(".");
    if (!/^\d+$/.test(expires || "") || Number(expires) <= Date.now() || !nonce || !/^[a-f0-9]{64}$/.test(sig || "")) {
      return res.status(401).json({ message: "Bitte erneut als Admin anmelden." });
    }
    if (!timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(signature(`${expires}.${nonce}`), "hex"))) {
      return res.status(401).json({ message: "Bitte erneut als Admin anmelden." });
    }
    next();
  } catch {
    res.status(401).json({ message: "Bitte erneut als Admin anmelden." });
  }
}

export function registerCateringRoutes(app: Express) {
  // Terminal staff: only today's caterings for their store + shift, only the fields needed to prepare them
  // (no e-mail, billing or invoice data). Separate path so the admin-only guard below stays untouched.
  app.get("/api/terminal/catering-today", async (req, res) => {
    const store = String(req.query.store || "");
    const shift = String(req.query.shift || "");
    if (!["JP23", "KP5", "TS17"].includes(store) || !["frühschicht", "spätschicht"].includes(shift)) {
      return res.status(400).json({ message: "Store und Schicht erforderlich." });
    }
    try {
      res.setHeader("Cache-Control", "no-store");
      const today = berlinToday();
      const rows = await db.select().from(cateringEvents).where(eq(cateringEvents.date, today)).orderBy(asc(cateringEvents.time));
      const result = rows
        .map(row => ({ row, slots: cateringSlotsForShift(row, store, shift as "frühschicht" | "spätschicht") }))
        .filter(({ slots }) => slots.length > 0)
        .map(({ row, slots }) => ({
          id: row.id,
          date: row.date,
          time: row.time,
          store: row.store,
          fulfillmentType: row.fulfillmentType,
          address: row.address,
          deliveries: row.deliveries,
          order: row.order,
          notes: row.notes,
          contactName: row.contactName,
          contactPhone: row.contactPhone,
          slotTimes: slots.map(slot => slot.time).sort(),
        }));
      res.json({ date: today, events: result, printMode: PRINTER_MODELS[store]?.kind === "usb" ? "usb" : "cloud" });
    } catch {
      res.status(503).json({ message: "Catering-Infos konnten nicht geladen werden." });
    }
  });

  registerCateringPrintRoutes(app);

  app.use("/api/catering-events", requireCateringAdmin);
  registerCateringPrinterAdminRoute(app);
  app.get("/api/catering-events", async (_req, res) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.json(await db.select().from(cateringEvents).orderBy(asc(cateringEvents.date), asc(cateringEvents.time)));
    } catch {
      res.status(503).json({ message: "Catering-Termine konnten nicht geladen werden." });
    }
  });
  app.post("/api/catering-events", async (req, res) => {
    const parsed = cateringEventInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Bitte alle Pflichtfelder korrekt ausfüllen.", errors: parsed.error.flatten() });
    try {
      const [row] = await db.insert(cateringEvents).values(parsed.data).returning();
      res.status(201).json(row);
    } catch {
      res.status(503).json({ message: "Catering-Termin konnte nicht gespeichert werden." });
    }
  });
  app.put("/api/catering-events/:id", async (req, res) => {
    const parsed = cateringEventInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Bitte alle Pflichtfelder korrekt ausfüllen.", errors: parsed.error.flatten() });
    try {
      const [row] = await db.update(cateringEvents).set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(cateringEvents.id, req.params.id)).returning();
      if (!row) return res.status(404).json({ message: "Catering-Termin existiert nicht mehr." });
      res.json(row);
    } catch {
      res.status(503).json({ message: "Catering-Termin konnte nicht aktualisiert werden." });
    }
  });
  app.delete("/api/catering-events/:id", async (req, res) => {
    try {
      const rows = await db.delete(cateringEvents).where(eq(cateringEvents.id, req.params.id)).returning({ id: cateringEvents.id });
      if (!rows.length) return res.status(404).json({ message: "Catering-Termin existiert nicht mehr." });
      res.status(204).end();
    } catch {
      res.status(503).json({ message: "Catering-Termin konnte nicht gelöscht werden." });
    }
  });
}
