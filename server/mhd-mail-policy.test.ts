import { test } from "node:test";
import assert from "node:assert/strict";
import { deliveryOutcome, MAX_ATTEMPTS, RETRY_DELAYS_MS } from "./mhd-mail-policy";

test("temporary SMTP 451 errors retry with durable increasing due times", () => {
  const now = new Date("2026-11-02T10:00:00Z");
  RETRY_DELAYS_MS.forEach((delay, index) => {
    const state = deliveryOutcome(index + 1, { sent: false, error: "SMTP 451" }, now);
    assert.equal(state.status, "pending");
    assert.equal(state.nextAttemptAt?.getTime(), now.getTime() + delay);
  });
  assert.equal(deliveryOutcome(MAX_ATTEMPTS, { sent: false }).status, "failed");
});
test("permanent rejection stops retries; success clears failure and schedule", () => {
  assert.equal(deliveryOutcome(1, { sent: false, permanent: true }).status, "failed");
  const sent = deliveryOutcome(2, { sent: true });
  assert.equal(sent.status, "sent");
  assert.equal(sent.lastError, null);
  assert.equal(sent.nextAttemptAt, null);
});
test("disabled notifications pause rather than fail", () => {
  assert.equal(deliveryOutcome(1, { sent: false, skipped: true }).status, "paused");
});
