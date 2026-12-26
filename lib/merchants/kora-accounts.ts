import "server-only";
import type { Prisma } from "@prisma/client";
import { decryptString } from "@/lib/crypto";
import { prisma, type TxClient } from "@/lib/db";
import { recordAudit } from "@/lib/orders/audit";
import { validateSettlementAccount } from "@/lib/payments/gateway";
import { KORA_SPLIT_REF, koraSetupStatus } from "@/lib/merchants/kora-status";

/**
 * Kora payout-account setup, driven by a platform admin:
 * WAITING → (reference pasted) ADDED → (test payment received) READY.
 * PROBLEM can be set at any point before READY, with a reason for the merchant.
 *
 * Callers must have checked the platform-admin session already.
 */

export class KoraAccountError extends Error {}

/** Rare, must-finish admin work: outlast a hosted database waking from idle. */
const TX = { maxWait: 10_000, timeout: 30_000 };

/**
 * Each merchant's newest account that hasn't been replaced: the one being set
 * up, or the one in use when its status is READY.
 */
export async function latestPayoutAccounts(merchantIds?: string[]) {
  return prisma.merchantPaymentProfile.findMany({
    where: {
      subaccountStatus: { not: "REPLACED" },
      ...(merchantIds ? { merchantId: { in: merchantIds } } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    distinct: ["merchantId"],
    include: {
      merchant: {
        select: {
          name: true,
          email: true,
          storeCode: true,
          business: { select: { name: true } },
          memberships: {
            where: { role: "OWNER" },
            take: 1,
            select: { user: { select: { name: true } } },
          },
        },
      },
    },
  });
}

/** Loads a profile, refusing one the merchant has since replaced. */
async function loadCurrent(db: TxClient | typeof prisma, profileId: string) {
  const profile = await db.merchantPaymentProfile.findUnique({
    where: { id: profileId },
    include: { merchant: { select: { businessId: true } } },
  });
  if (!profile) throw new KoraAccountError("This account no longer exists.");
  const newest = await db.merchantPaymentProfile.findFirst({
    where: { merchantId: profile.merchantId, subaccountStatus: { not: "REPLACED" } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  if (newest?.id !== profile.id) {
    throw new KoraAccountError(
      "The merchant has since changed this account. Refresh the page."
    );
  }
  return profile;
}

async function audit(
  tx: TxClient,
  merchantId: string,
  event: string,
  adminEmail: string,
  metadata: Prisma.InputJsonObject
): Promise<void> {
  await recordAudit({
    tx,
    merchantId,
    event,
    actor: "SYSTEM",
    metadata: { ...metadata, by: "platform-admin", adminEmail },
  });
}

/** Full account number for copying into Kora. Every reveal is recorded. */
export async function revealAccountNumber(
  profileId: string,
  adminEmail: string
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const profile = await loadCurrent(tx, profileId);
    const accountNumber = decryptString(profile.accountNumberEnc);
    await audit(tx, profile.merchantId, "Payout account number viewed (admin)", adminEmail, {
      profileId,
      masked: profile.accountNumberMasked,
    });
    return accountNumber;
  }, TX);
}

/** Records the reference Kora's dashboard gave for this account. */
export async function saveKoraReference(
  profileId: string,
  reference: string,
  adminEmail: string
): Promise<void> {
  const ref = reference.trim();
  if (!KORA_SPLIT_REF.test(ref)) {
    throw new KoraAccountError("That doesn't look right. It should start with KPY-SPA-.");
  }

  // The bank may have been unreachable when the merchant saved the account.
  // Never go further without a name that came from the bank.
  const before = await loadCurrent(prisma, profileId);
  let resolvedName: string | null = null;
  if (!before.accountName) {
    const result = await validateSettlementAccount(
      decryptString(before.accountNumberEnc),
      before.bankCode
    );
    if (result.status !== "VALIDATED" || !result.accountName) {
      throw new KoraAccountError(
        "The bank hasn't confirmed this account's name. Try again later, or report a problem."
      );
    }
    resolvedName = result.accountName;
  }

  await prisma.$transaction(async (tx) => {
    const profile = await loadCurrent(tx, profileId);
    if (koraSetupStatus(profile) === "READY") {
      throw new KoraAccountError("This account is already ready.");
    }

    // A reference decides who gets paid, so it may only be shared by branches
    // of one business that really use the same bank account.
    const sameRef = await tx.merchantPaymentProfile.findMany({
      where: { koraSplitRef: ref, id: { not: profile.id } },
      include: { merchant: { select: { name: true, businessId: true } } },
    });
    const accountNumber = decryptString(profile.accountNumberEnc);
    for (const other of sameRef) {
      const sameOwner =
        other.merchantId === profile.merchantId ||
        (profile.merchant.businessId !== null &&
          other.merchant.businessId === profile.merchant.businessId);
      const sameAccount =
        (other.bankCode === profile.bankCode || other.bankName === profile.bankName) &&
        decryptString(other.accountNumberEnc) === accountNumber;
      if (!sameOwner || !sameAccount) {
        throw new KoraAccountError(
          `That reference already belongs to ${other.merchant.name}. Check you copied the right one.`
        );
      }
    }

    await tx.merchantPaymentProfile.update({
      where: { id: profile.id },
      data: {
        koraStatus: "ADDED",
        koraSplitRef: ref,
        koraProblem: null,
        ...(resolvedName
          ? {
              accountName: resolvedName,
              validationStatus: "VALIDATED" as const,
              lastValidatedAt: new Date(),
            }
          : {}),
      },
    });
    await audit(tx, profile.merchantId, "Payout reference saved (admin)", adminEmail, {
      profileId,
      reference: ref,
    });
  }, TX);
}

/**
 * The test payment reached the merchant: start using this account and retire
 * the previous one. `expectedRef` is the reference the admin was looking at, so
 * a change made by someone else in the meantime is never approved by accident.
 */
export async function markKoraReady(
  profileId: string,
  expectedRef: string,
  adminEmail: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const profile = await loadCurrent(tx, profileId);
    if (!profile.accountName) {
      throw new KoraAccountError("The bank hasn't confirmed this account's name yet.");
    }
    const updated = await tx.merchantPaymentProfile.updateMany({
      where: { id: profile.id, koraStatus: "ADDED", koraSplitRef: expectedRef },
      data: {
        koraStatus: "READY",
        koraProblem: null,
        koraReadyAt: new Date(),
        koraReadyBy: adminEmail,
        subaccountStatus: "ACTIVE",
        active: true,
      },
    });
    if (updated.count !== 1) {
      throw new KoraAccountError("This account changed while you were working. Refresh the page.");
    }
    await tx.merchantPaymentProfile.updateMany({
      where: { merchantId: profile.merchantId, id: { not: profile.id }, active: true },
      data: { active: false, subaccountStatus: "REPLACED" },
    });
    await audit(tx, profile.merchantId, "Payout account ready (admin)", adminEmail, {
      profileId,
      reference: expectedRef,
      masked: profile.accountNumberMasked,
    });
  }, TX);
}

/** Parks the setup with a reason the merchant can read and act on. */
export async function reportKoraProblem(
  profileId: string,
  reason: string,
  adminEmail: string
): Promise<void> {
  const text = reason.trim().slice(0, 200);
  if (text.length < 5) {
    throw new KoraAccountError("Tell the merchant what is wrong.");
  }
  await prisma.$transaction(async (tx) => {
    const profile = await loadCurrent(tx, profileId);
    if (koraSetupStatus(profile) === "READY") {
      throw new KoraAccountError("This account is already ready.");
    }
    await tx.merchantPaymentProfile.update({
      where: { id: profile.id },
      data: { koraStatus: "PROBLEM", koraProblem: text },
    });
    await audit(tx, profile.merchantId, "Payout account problem (admin)", adminEmail, {
      profileId,
      reason: text,
    });
  }, TX);
}
