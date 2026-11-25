import { test } from "node:test";
import assert from "node:assert/strict";
import { cateringConflicts, cateringStores } from "./catering-conflicts";

test("warns for same store and day, including both one-hour boundaries", () => {
  const candidate = { date: "2026-11-22", store: "KP5", time: "12:00" };
  const events = ["10:59", "11:00", "11:59", "12:00", "12:01", "13:00", "13:01"]
    .map(time => ({ ...candidate, id: time, time }));
  assert.deepEqual(cateringConflicts(candidate, events).map(event => event.time),
    ["11:00", "11:59", "12:00", "12:01", "13:00"]);
  assert.equal(cateringConflicts(candidate, [
    { ...candidate, store: "TS17" },
    { ...candidate, date: "2026-11-23" },
  ]).length, 0);
});

test("editing excludes itself but not other appointments; no cross-day warning", () => {
  const candidate = { id: "self", date: "2026-11-22", store: "JP23", time: "00:15" };
  assert.deepEqual(cateringConflicts(candidate, [
    candidate,
    { ...candidate, id: "other" },
    { ...candidate, id: "previous", date: "2026-11-21", time: "23:45" },
  ]).map(event => event.id), ["other"]);
});

test("split deliveries participate by store and delivery time, with legacy fallback", () => {
  const split = { id: "split", date: "2026-11-22", store: "JP23", time: "12:00",
    fulfillmentType: "delivery", deliveries: [{ store: "KP5", time: "15:00" }, { time: "16:00" }] };
  assert.deepEqual(cateringStores(split), ["JP23", "KP5"]);
  const other = { id: "other", date: split.date, store: "KP5", time: "16:00" };
  assert.equal(cateringConflicts(split, [other]).length, 1);
  assert.equal(cateringConflicts(other, [split]).length, 1);
  assert.equal(cateringConflicts(split, [{ ...other, time: "16:01" }]).length, 0);
  assert.equal(cateringConflicts(split, [{ ...other, store: "TS17" }]).length, 0);
  assert.equal(cateringConflicts(split, [split]).length, 0);
  assert.deepEqual(cateringStores({ ...split, fulfillmentType: "pickup" }), ["JP23"]);
});
