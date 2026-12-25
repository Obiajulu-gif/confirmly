import "server-only";
import { createHash } from "crypto";
import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { rateLimit, type RateLimitResult } from "@/lib/rate-limit";

/**
 * Rate limiter kept in the database, for places where guessing pays: passwords
 * and money. Vercel runs many instances, so the in-memory limiter alone lets an
 * attacker start again on each one. Fixed window: a burst across two windows
 * can reach twice the limit.
 */
export async function sharedRateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number }
): Promise<RateLimitResult> {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const id = createHash("sha256").update(key).digest("hex");
  try {
    const [row] = await prisma.$queryRaw<Array<{ count: number; resetAt: Date }>>`
      INSERT INTO "RateLimit" ("key", "count", "resetAt") VALUES (${id}, 1, ${resetAt})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN 1 ELSE "RateLimit"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN ${resetAt} ELSE "RateLimit"."resetAt" END
      RETURNING "count", "resetAt"`;
    const count = row?.count ?? 1;
    return {
      ok: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds:
        count <= limit
          ? 0
          : Math.max(1, Math.ceil(((row?.resetAt ?? resetAt).getTime() - now.getTime()) / 1000)),
    };
  } catch (err) {
    logger.error("shared rate limit unavailable; using this instance's own", {
      reason: err instanceof Error ? err.message : "unknown",
    });
    return rateLimit(key, { limit, windowMs });
  }
}

/** The caller's IP. Vercel overwrites this header, so visitors can't fake it. */
export async function clientIp(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || "unknown";
}

/** Daily clean-up of finished windows. */
export async function deleteExpiredRateLimits(): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
}
