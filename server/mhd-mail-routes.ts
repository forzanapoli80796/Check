import type { Express } from "express";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { categories, checklists, mhdMailJobs } from "@shared/schema";
import { getStorage } from "./storage";
import { mhdMailEnabled, wakeMhdMailWorker } from "./mhd-mail-queue";

export function registerMhdMailRoutes(app: Express) {
  // Resume overdue work when an autoscaled instance receives traffic.
  app.use("/api", (_req, _res, next) => { wakeMhdMailWorker(); next(); });

  app.get("/api/mhd-mail/status", async (req, res) => {
    try {
      const checklistId = typeof req.query.checklistId === "string" ? req.query.checklistId : undefined;
      const rows = await db.select({
        checklistId: checklists.id, store: checklists.store, submittedAt: checklists.submittedAt,
        status: mhdMailJobs.status, attempts: mhdMailJobs.attempts,
        nextAttemptAt: mhdMailJobs.nextAttemptAt, sentAt: mhdMailJobs.sentAt,
        lastError: mhdMailJobs.lastError,
      }).from(checklists)
        .innerJoin(categories, eq(categories.id, checklists.categoryId))
        .leftJoin(mhdMailJobs, eq(mhdMailJobs.checklistId, checklists.id))
        .where(and(eq(categories.name, "MHD-Check"), checklistId ? eq(checklists.id, checklistId) : undefined))
        // Outstanding failures remain visible even if there are many newer rows.
        .orderBy(sql`CASE WHEN ${mhdMailJobs.status} = 'failed' THEN 0 WHEN ${mhdMailJobs.status} IN ('pending','sending','paused') THEN 1 ELSE 2 END`, desc(checklists.submittedAt))
        .limit(checklistId ? 1 : 100);
      res.json({ enabled: await mhdMailEnabled(), jobs: rows });
    } catch {
      res.status(503).json({ message: "MHD-Versandstatus derzeit nicht verfügbar." });
    }
  });

  // Existing admin login is browser-local; verify the admin code server-side
  // for this side-effecting endpoint rather than trusting a browser flag.
  const failedAuth = new Map<string, { count: number; until: number }>();
  app.post("/api/mhd-mail/:id/retry", async (req, res) => {
    try {
      const ip = req.ip || "unknown";
      const now = Date.now();
      failedAuth.forEach((item, key) => { if (item.until < now) failedAuth.delete(key); });
      const failures = failedAuth.get(ip);
      if (failures && failures.count >= 5) return res.status(429).json({ message: "Zu viele falsche Admin-Codes. Bitte in 15 Minuten erneut versuchen." });
      const storage = await getStorage();
      const config = await storage.getAppSetting("admin_password");
      if (typeof req.body?.code !== "string" || req.body.code !== (config?.settingValue || "0001")) {
        failedAuth.set(ip, { count: (failures?.count || 0) + 1, until: failures?.until || now + 900_000 });
        return res.status(401).json({ message: "Admin-Code ist nicht korrekt." });
      }
      failedAuth.delete(ip);
      if (!await mhdMailEnabled()) return res.status(409).json({ message: "Bitte zuerst MHD-E-Mails in den E-Mail-Benachrichtigungen aktivieren." });
      const outcome = await db.transaction(async (tx) => {
        // Lock parent too: two requests for a legacy row with no job cannot race.
        const [checklist] = await tx.select().from(checklists).where(eq(checklists.id, req.params.id)).for("update");
        if (!checklist) return "missing";
        const [category] = await tx.select().from(categories).where(eq(categories.id, checklist.categoryId));
        if (category?.name !== "MHD-Check") return "missing";
        const [job] = await tx.select().from(mhdMailJobs).where(eq(mhdMailJobs.checklistId, checklist.id)).for("update");
        if (job?.status === "sent" || job?.status === "sending" || job?.status === "pending") return "busy";
        await tx.insert(mhdMailJobs).values({ checklistId: checklist.id })
          .onConflictDoUpdate({ target: mhdMailJobs.checklistId, set: {
            status: "pending", attempts: 0, nextAttemptAt: new Date(),
            lockedUntil: null, lockToken: null, lastError: null, sentAt: null, updatedAt: new Date(),
          } });
        return "queued";
      });
      if (outcome === "missing") return res.status(404).json({ message: "MHD-Liste nicht gefunden." });
      if (outcome === "busy") return res.status(409).json({ message: "Die E-Mail wurde bereits versendet oder ist schon in der Warteschlange." });
      wakeMhdMailWorker();
      res.json({ status: "queued" });
    } catch {
      res.status(503).json({ message: "Versand konnte nicht eingeplant werden. Bitte später erneut versuchen." });
    }
  });
}
