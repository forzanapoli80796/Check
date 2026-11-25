import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db, pool } from "./db";
import { categories, checklists, mhdMailJobs } from "@shared/schema";
import { DatabaseStorage } from "./storage";
import { processMhdMailBatch } from "./mhd-mail-queue";

// Opt-in only; fixture is removed afterwards. No SMTP calls are made.
test("durable outbox: atomic enqueue, retries, parallel claim, crash recovery and permanent failure", { skip: process.env.TEST_MHD_QUEUE !== "1" }, async () => {
  const [category] = await db.select().from(categories).where(eq(categories.name, "MHD-Check"));
  assert.ok(category, "MHD category must exist in development");
  const storage = new DatabaseStorage();
  const checklist = await storage.createChecklist({
    categoryId: category.id, employeeName: "AUTOMATED QUEUE TEST", store: "TEST",
    shiftType: "test", completedTasks: [],
  });
  const id = checklist.id;
  const read = async () => (await db.select().from(mhdMailJobs).where(eq(mhdMailJobs.checklistId, id)))[0];
  const reset = async () => db.update(mhdMailJobs).set({
    status: "pending", attempts: 0, nextAttemptAt: new Date(0), lockedUntil: null, lockToken: null,
  }).where(eq(mhdMailJobs.checklistId, id));
  try {
    assert.equal((await read()).status, "pending");
    let sends = 0;
    const deliver = async () => { sends++; return { sent: false, error: "SMTP 451" }; };
    await processMhdMailBatch({ checklistId: id, deliver });
    assert.equal((await read()).status, "pending");
    assert.equal((await read()).attempts, 1);
    assert.ok((await read()).nextAttemptAt!.getTime() > Date.now());
    await processMhdMailBatch({ checklistId: id, deliver });
    assert.equal(sends, 1, "not retried before due time");
    await reset();
    sends = 0;
    const success = async () => { sends++; await new Promise(r => setTimeout(r, 75)); return { sent: true }; };
    await Promise.all([
      processMhdMailBatch({ checklistId: id, deliver: success }),
      processMhdMailBatch({ checklistId: id, deliver: success }),
    ]);
    assert.equal(sends, 1, "only one worker may claim the row");
    assert.equal((await read()).status, "sent");
    await processMhdMailBatch({ checklistId: id, deliver: success });
    assert.equal(sends, 1, "sent rows never auto-resend");
    await reset();
    await db.update(mhdMailJobs).set({ status: "sending", attempts: 1, lockedUntil: new Date(0), lockToken: "crashed" }).where(eq(mhdMailJobs.checklistId, id));
    await processMhdMailBatch({ checklistId: id, deliver: success });
    assert.equal((await read()).status, "sent", "expired lease recovered");
    await reset();
    await processMhdMailBatch({ checklistId: id, deliver: async () => ({ sent: false, permanent: true, error: "SMTP 550" }) });
    assert.equal((await read()).status, "failed");
    assert.equal((await read()).nextAttemptAt, null);
  } finally {
    await db.delete(checklists).where(eq(checklists.id, id));
    assert.equal(await read(), undefined);
    await pool.end();
  }
});
