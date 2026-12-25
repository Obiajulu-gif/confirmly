import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { checkIdentity, type IdentityType } from "@/lib/kora/identity";
import { logger } from "@/lib/logger";
import { activeGateway } from "@/lib/payments/gateway";

/** Each check costs money and a wrong guess could probe someone's BVN. */
export const MAX_IDENTITY_CHECKS_PER_DAY = 5;

export function identityRequired(): boolean {
  return env().KORA_IDENTITY_ENABLED && activeGateway() === "KORA";
}

export async function isIdentityVerified(userId: string): Promise<boolean> {
  const row = await prisma.identityCheck.findFirst({
    where: { userId, status: "VERIFIED" },
    select: { id: true },
  });
  return row !== null;
}

/** True when this owner still has to pass the check before going further. */
export async function needsIdentityCheck(userId: string): Promise<boolean> {
  return identityRequired() && !(await isIdentityVerified(userId));
}

/** Checks the owner's BVN or NIN. Returns a message for them, or null when it passed. */
export async function verifyOwnerIdentity(input: {
  userId: string;
  type: IdentityType;
  number: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
}): Promise<string | null> {
  if (await isIdentityVerified(input.userId)) return null;

  // Saved before the call, so parallel requests can't get past the daily limit.
  const row = await prisma.identityCheck.create({
    data: {
      userId: input.userId,
      idType: input.type,
      last4: input.number.slice(-4),
      firstName: input.firstName,
      lastName: input.lastName,
      consentAt: new Date(),
    },
  });
  const today = await prisma.identityCheck.count({
    where: { userId: input.userId, createdAt: { gt: new Date(Date.now() - 24 * 60 * 60_000) } },
  });
  if (today > MAX_IDENTITY_CHECKS_PER_DAY) {
    await prisma.identityCheck.delete({ where: { id: row.id } });
    return "You've tried too many times today. Try again tomorrow or contact us.";
  }

  const result = await checkIdentity(input).catch((err: unknown) => ({
    kind: "unavailable" as const,
    reason: err instanceof Error ? err.message : "unknown",
  }));
  if (result.kind === "unavailable") {
    logger.error("identity check unavailable", { userId: input.userId, reason: result.reason });
    await prisma.identityCheck.delete({ where: { id: row.id } });
    return "We can't check your details right now. Please try again in a few minutes.";
  }
  await prisma.identityCheck.update({
    where: { id: row.id },
    data: {
      status: result.kind === "match" ? "VERIFIED" : "NOT_MATCHED",
      providerReference: result.reference,
    },
  });
  // Never say which part was wrong: that would let someone guess a stranger's details.
  return result.kind === "match"
    ? null
    : `These details don't match your ${input.type}. Check them and try again.`;
}
