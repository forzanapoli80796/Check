import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { registerCateringRoutes, setCateringAdminCookie } from "./catering-routes";
import { db, pool } from "./db";
import { cateringEvents } from "@shared/schema";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";

test("catering admin CRUD, persistence and input validation", async () => {
  const app = express();
  app.use(express.json());
  // Isolated test server only; never registered in the application.
  app.get("/test-session", (_req, res) => { setCateringAdminCookie(res); res.end(); });
  registerCateringRoutes(app);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;
  let id: string | undefined;
  try {
    assert.equal((await fetch(`${base}/api/catering-events`)).status, 401);
    const session = await fetch(`${base}/test-session`);
    const cookie = session.headers.get("set-cookie")!.split(";")[0];
    const headers = { cookie, "Content-Type": "application/json" };
    const body = { date: "2030-12-31", time: "23:15", store: "KP5", address: "Testadresse",
      order: "Testbestellung\nZweite Zeile", notes: "", contactName: "Testkontakt", contactPhone: "+49 000 000", invoiced: false };
    assert.equal((await fetch(`${base}/api/catering-events`, { method: "POST", headers, body: JSON.stringify({ ...body, date: "2030-02-30" }) })).status, 400);
    assert.equal((await fetch(`${base}/api/catering-events`, { method: "POST", headers, body: JSON.stringify({ ...body, store: "INVALID" }) })).status, 400);
    const created = await fetch(`${base}/api/catering-events`, { method: "POST", headers, body: JSON.stringify(body) });
    assert.equal(created.status, 201);
    const row = await created.json();
    id = row.id;
    assert.equal(row.invoiced, false);
    assert.equal(row.fulfillmentType, "delivery");
    assert.equal(row.invoiceNumber, "");
    assert.equal(row.email, "");
    assert.equal(row.billingAddress, "");
    assert.equal(row.paid, false);
    assert.deepEqual(row.deliveries, []);
    const deliveries = [
      { id: randomUUID(), store: "JP23", vehicle: "Auto", time: "12:00", itemCount: 20 },
      { id: randomUUID(), store: "KP5", vehicle: "E-Bike", time: "12:30", itemCount: 10 },
      { id: randomUUID(), vehicle: "Auto", time: "13:00", itemCount: 15 },
    ];
    const setDeliveries = (rows: unknown[]) => fetch(`${base}/api/catering-events/${id}`, {
      method: "PUT", headers, body: JSON.stringify({ ...body, deliveries: rows }),
    });
    assert.equal((await setDeliveries(deliveries)).status, 200);
    const [split] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, id!));
    assert.deepEqual(split.deliveries, deliveries);
    const changed = [deliveries[0], { ...deliveries[2], time: "14:00", itemCount: 25 }];
    assert.equal((await setDeliveries(changed)).status, 200);
    const afterRemoval = await (await fetch(`${base}/api/catering-events`, { headers })).json();
    assert.deepEqual(afterRemoval.find((r: { id: string }) => r.id === id).deliveries, changed);
    for (const bad of [
      [deliveries[0]],
      [{ ...deliveries[0], vehicle: "Bus" }, deliveries[1]],
      [{ ...deliveries[0], store: "INVALID" }, deliveries[1]],
      [{ ...deliveries[0], time: "25:00" }, deliveries[1]],
      [{ ...deliveries[0], itemCount: 0 }, deliveries[1]],
      [{ ...deliveries[0], itemCount: 1.5 }, deliveries[1]],
      [deliveries[0], deliveries[0]],
    ]) assert.equal((await setDeliveries(bad)).status, 400);
    assert.equal((await setDeliveries([])).status, 200);
    const [unsplit] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, id!));
    assert.deepEqual(unsplit.deliveries, []);
    assert.equal((await fetch(`${base}/api/catering-events/${id}`, { method: "PUT", headers, body: JSON.stringify({ ...body, email: "invalid-email" }) })).status, 400);
    assert.equal((await fetch(`${base}/api/catering-events/${id}`, { method: "PUT", headers, body: JSON.stringify({ ...body, paid: "yes" }) })).status, 400);
    const list = await (await fetch(`${base}/api/catering-events`, { headers })).json();
    assert.ok(list.some((r: { id: string }) => r.id === id));
    const updated = await fetch(`${base}/api/catering-events/${id}`, { method: "PUT", headers,
      body: JSON.stringify({ ...body, date: "2031-01-01", time: "08:00", invoiced: true, invoiceNumber: " RE-2031-001 ", invoiceAmountCents: 24550, store: "TS17", email: "catering@example.com", billingAddress: "Testfirma\nTeststraße 1\n12345 Teststadt", paid: true }) });
    assert.equal(updated.status, 200);
    const [persisted] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, id!));
    assert.equal(persisted.date, "2031-01-01");
    assert.equal(persisted.invoiced, true);
    assert.equal(persisted.invoiceNumber, "RE-2031-001");
    const tooLong = await fetch(`${base}/api/catering-events/${id}`, { method: "PUT", headers, body: JSON.stringify({ ...body, invoiceNumber: "X".repeat(101) }) });
    assert.equal(tooLong.status, 400);
    const numberList = await (await fetch(`${base}/api/catering-events`, { headers })).json();
    assert.equal(numberList.find((r: { id: string }) => r.id === id).invoiceNumber, "RE-2031-001");
    assert.equal(persisted.store, "TS17");
    assert.equal(persisted.email, "catering@example.com");
    assert.equal(persisted.billingAddress, "Testfirma\nTeststraße 1\n12345 Teststadt");
    assert.equal(persisted.paid, true);
    const cleared = await fetch(`${base}/api/catering-events/${id}`, { method: "PUT", headers,
      body: JSON.stringify({ ...body, email: "", billingAddress: "", paid: false }) });
    assert.equal(cleared.status, 200);
    const reread = await (await fetch(`${base}/api/catering-events`, { headers })).json();
    const reset = reread.find((r: { id: string }) => r.id === id);
    assert.equal(reset.paid, false);
    assert.equal(reset.email, "");
    assert.equal(reset.invoiceNumber, "");
    assert.equal(reset.billingAddress, "");
    const updateType = (data: object) => fetch(`${base}/api/catering-events/${id}`, {
      method: "PUT", headers, body: JSON.stringify({ ...body, ...data }),
    });
    assert.equal((await updateType({ fulfillmentType: "invalid" })).status, 400);
    assert.equal((await updateType({ fulfillmentType: "delivery", address: "" })).status, 400);
    assert.equal((await updateType({ fulfillmentType: "pickup", address: "" })).status, 200);
    const pickupList = await (await fetch(`${base}/api/catering-events`, { headers })).json();
    assert.equal(pickupList.find((r: { id: string }) => r.id === id).fulfillmentType, "pickup");
    const [pickup] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, id!));
    assert.equal(pickup.fulfillmentType, "pickup");
    assert.equal(pickup.address, "");
    assert.equal((await updateType({ fulfillmentType: "delivery" })).status, 200);
    const [delivery] = await db.select().from(cateringEvents).where(eq(cateringEvents.id, id!));
    assert.equal(delivery.fulfillmentType, "delivery");
    assert.equal((await fetch(`${base}/api/catering-events/${id}`, { method: "DELETE" })).status, 401);
    assert.equal((await fetch(`${base}/api/catering-events/${id}`, { method: "DELETE", headers })).status, 204);
    assert.equal((await fetch(`${base}/api/catering-events/${id}`, { method: "DELETE", headers })).status, 404);
  } finally {
    if (id) await db.delete(cateringEvents).where(eq(cateringEvents.id, id));
    server.close();
    await pool.end();
  }
});
