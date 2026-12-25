import "server-only";
import { env, appUrl } from "@/lib/env";
import { logger } from "@/lib/logger";

/**
 * Durable queue (Upstash QStash). The webhook acknowledges Meta fast, then the
 * heavy work (NVIDIA parsing + several WhatsApp sends) runs in a separate
 * worker invocation that QStash drives with retries and a dead-letter queue —
 * so a serverless container recycling can no longer drop in-flight work (the
 * failure mode of Next.js `after()`).
 *
 * Opt-in: with QSTASH_TOKEN unset, enqueue() returns false and the caller
 * falls back to defer()/after() — current behaviour, no infra required.
 */

/**
 * Publishes `rawBody` to the worker at `path`. Returns true when QStash
 * accepted it; false when the queue is not configured or the publish failed,
 * so the caller can fall back to inline processing.
 */
export async function enqueueToWorker(
  path: string,
  rawBody: string
): Promise<boolean> {
  const token = env().QSTASH_TOKEN;
  if (!token) return false;

  const origin = appUrl();
  if (!origin || /localhost|127\.0\.0\.1/.test(origin)) return false; // QStash can't reach local

  const destination = `${origin}${path}`;
  // QStash is regional; QSTASH_URL names the project's host (e.g.
  // qstash-eu-central-1.upstash.io). Fall back to the legacy global host.
  const qstashBase = env().QSTASH_URL || "https://qstash.upstash.io";
  try {
    // QStash takes the destination raw in the path (it must keep its http(s)://
    // scheme); percent-encoding it yields "invalid scheme" 400s.
    const res = await fetch(
      `${qstashBase}/v2/publish/${destination}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          // QStash retries a non-2xx up to this many times before dead-lettering.
          "Upstash-Retries": "3",
        },
        body: rawBody,
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      logger.warn("qstash publish failed; falling back to inline", {
        status: res.status,
        body: body.slice(0, 300),
      });
      return false;
    }
    return true;
  } catch (err) {
    logger.warn("qstash publish error; falling back to inline", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return false;
  }
}
