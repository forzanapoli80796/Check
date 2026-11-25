import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { appSettings, categories, checklists, mhdMailJobs, tasks } from "@shared/schema";
import { sendMhdChecklistEmail } from "./email";
import { deliveryOutcome, MAX_ATTEMPTS } from "./mhd-mail-policy";

// Never use MemStorage for delivery: successful submission must be durable.
export async function mhdMailEnabled() {
  const [config] = await db.select().from(appSettings)
    .where(eq(appSettings.settingKey, "email_notifications_config"));
  return !config || JSON.parse(config.settingValue)?.mhdCheck?.enabled !== false;
}

export async function processMhdMailBatch(options: {
  deliver?: typeof sendMhdChecklistEmail;
  checklistId?: string;
} = {}) {
  if (!await mhdMailEnabled()) return;
  // A persistent lease and SKIP LOCKED prevent parallel autoscale instances
  // from sending the same job. A crash is recovered after five minutes.
  for (let i = 0; i < 10; i++) {
    const token = randomUUID();
    const claimed = await db.execute(sql`
      UPDATE mhd_mail_jobs SET status='sending', attempts=attempts+1,
        lock_token=${token}, locked_until=now()+interval '5 minutes', updated_at=now()
      WHERE checklist_id = (
        SELECT checklist_id FROM mhd_mail_jobs
        WHERE ((status IN ('pending','paused') AND (next_attempt_at IS NULL OR next_attempt_at <= now()))
           OR (status='sending' AND locked_until < now()))
          AND ${options.checklistId ? sql`checklist_id = ${options.checklistId}` : sql`TRUE`}
        ORDER BY updated_at FOR UPDATE SKIP LOCKED LIMIT 1
      ) RETURNING checklist_id, attempts`);
    const job = claimed.rows[0] as { checklist_id: string; attempts: number } | undefined;
    if (!job) break;
    let result;
    try {
      if (job.attempts > MAX_ATTEMPTS) {
        result = { sent: false, permanent: true, error: "Versand nach Server-Abbruch unbestätigt. Bitte vor erneutem Senden das Postfach prüfen." };
      } else {
        const [checklist] = await db.select().from(checklists).where(eq(checklists.id, job.checklist_id));
        if (!checklist) continue; // Deleting a checklist cascades its job.
        const [category] = await db.select().from(categories).where(eq(categories.id, checklist.categoryId));
        if (category?.name !== "MHD-Check") {
          result = { sent: false, permanent: true, error: "Die zugehörige MHD-Kategorie fehlt oder wurde umbenannt." };
        } else if (!await mhdMailEnabled()) {
          result = { sent: false, skipped: true };
        } else {
          const taskList = await db.select().from(tasks).where(eq(tasks.categoryId, checklist.categoryId));
          result = await (options.deliver || sendMhdChecklistEmail)({ checklist, category, tasks: taskList });
        }
      }
    } catch {
      result = { sent: false, error: "Versandvorbereitung fehlgeschlagen. Automatischer Wiederholungsversuch." };
    }
    await db.update(mhdMailJobs).set({
      ...deliveryOutcome(job.attempts, result),
      // Pausing must not consume a send attempt.
      attempts: result.skipped ? Math.max(0, job.attempts - 1) : job.attempts,
      lockedUntil: null, lockToken: null, updatedAt: new Date(),
    }).where(and(eq(mhdMailJobs.checklistId, job.checklist_id), eq(mhdMailJobs.lockToken, token)));
    if (result.skipped) break;
  }
}

let running = false;
let lastWake = 0;
export function wakeMhdMailWorker() {
  if (running || Date.now() - lastWake < 5000) return;
  running = true;
  lastWake = Date.now();
  void processMhdMailBatch()
    .catch(() => console.error("[MHD-Mail] Warteschlange nicht erreichbar; erneuter Versuch beim nächsten Lauf."))
    .finally(() => { running = false; });
}

export function startMhdMailWorker() {
  wakeMhdMailWorker();
  const timer = setInterval(wakeMhdMailWorker, 30_000);
  timer.unref();
  return () => clearInterval(timer);
}
