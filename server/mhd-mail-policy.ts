// Six attempts total; persistent next-attempt times survive restarts.
export const RETRY_DELAYS_MS = [60_000, 300_000, 900_000, 3_600_000, 21_600_000];
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

export function deliveryOutcome(
  attempts: number,
  result: { sent: boolean; skipped?: boolean; permanent?: boolean; error?: string },
  now = new Date(),
) {
  if (result.sent) return { status: "sent", sentAt: now, nextAttemptAt: null, lastError: null };
  if (result.skipped) return { status: "paused", nextAttemptAt: null, lastError: null };
  const failed = result.permanent || attempts >= MAX_ATTEMPTS;
  return {
    status: failed ? "failed" : "pending",
    nextAttemptAt: failed ? null : new Date(now.getTime() + RETRY_DELAYS_MS[Math.max(0, attempts - 1)]),
    lastError: result.error || "E-Mail konnte nicht versendet werden.",
  };
}
