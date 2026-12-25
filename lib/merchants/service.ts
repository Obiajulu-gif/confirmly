import "server-only";
import { prisma } from "@/lib/db";
import { encryptString, maskAccountNumber } from "@/lib/crypto";
import { recordAudit } from "@/lib/orders/audit";
import { validateSettlementAccount as resolveAccountWithProvider } from "@/lib/payments/gateway";

/** Business registration + settlement-account lifecycle. */

export class MerchantServiceError extends Error {}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .slice(0, 40);
}

export function deriveStoreCode(slug: string): string {
  return slug.replace(/-/g, "").toUpperCase().slice(0, 16);
}

export interface CreateBusinessInput {
  name: string;
  slug?: string;
  category?: string;
  description?: string;
  supportEmail?: string;
  phoneNumber?: string;
  address?: string;
  /** Where the store is on the map, when known. */
  location?: { latitude: number; longitude: number };
  stateRegion?: string;
  country?: string;
}

export async function createBusinessForUser(
  userId: string,
  input: CreateBusinessInput
) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const baseSlug = slugify(input.slug?.trim() || input.name);
  if (baseSlug.length < 3) {
    throw new MerchantServiceError(
      "Business name is too short to build a store link from."
    );
  }

  // Find a free slug/storeCode pair (slug-2, slug-3, … on collision).
  let slug = baseSlug;
  let storeCode = deriveStoreCode(baseSlug);
  for (let i = 2; i <= 20; i++) {
    const clash = await prisma.merchant.findFirst({
      where: { OR: [{ slug }, { storeCode }] },
      select: { id: true },
    });
    if (!clash) break;
    slug = `${baseSlug}-${i}`;
    storeCode = deriveStoreCode(slug);
  }

  const merchant = await prisma.merchant.create({
    data: {
      name: input.name.trim().slice(0, 100),
      slug,
      storeCode,
      email: user.email,
      category: input.category?.trim() || null,
      description: input.description?.trim().slice(0, 500) || null,
      supportEmail: input.supportEmail?.trim() || user.email,
      phoneNumber: input.phoneNumber?.trim() || null,
      address: input.address?.trim() || null,
      storeLatitude: input.location?.latitude ?? null,
      storeLongitude: input.location?.longitude ?? null,
      stateRegion: input.stateRegion?.trim() || null,
      country: input.country?.trim() || "Nigeria",
      currency: "NGN",
    },
  });
  await prisma.merchantMembership.create({
    data: { userId, merchantId: merchant.id, role: "OWNER" },
  });
  await recordAudit({
    merchantId: merchant.id,
    event: "Business registered",
    actor: "MERCHANT",
    metadata: { slug, storeCode },
  });
  return merchant;
}

// --- Settlement account -----------------------------------------------------

export interface SettlementValidation {
  status: "VALIDATED" | "INVALID_ACCOUNT" | "FEATURE_UNAVAILABLE" | "PROVIDER_ERROR";
  accountName?: string;
  message?: string;
}

/** Step A: resolve the account name with Kora (nothing stored yet). */
export async function validateSettlementAccount(
  accountNumber: string,
  bankCode: string
): Promise<SettlementValidation> {
  const result = await resolveAccountWithProvider(accountNumber, bankCode);
  if (result.status === "VALIDATED") {
    return { status: "VALIDATED", accountName: result.accountName };
  }
  return { status: result.status, message: result.message };
}

export interface SaveSettlementResult {
  profileId: string;
  accountName: string | null;
  message: string;
}

/**
 * Step B: after the merchant confirms the resolved name, store the account
 * (number encrypted, masked for display). It then waits for a platform admin to
 * add it in Kora's dashboard (lib/merchants/kora-accounts.ts). The account in
 * use stays active until then, so changing banks never interrupts a shop.
 */
export async function saveSettlementAccount(input: {
  merchantId: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  actorEmail: string;
}): Promise<SaveSettlementResult> {
  const { merchantId } = input;
  const accountNumber = input.accountNumber.replace(/\D/g, "");
  if (!/^\d{10}$/.test(accountNumber)) {
    throw new MerchantServiceError("Account number must be 10 digits.");
  }

  // The admin relies on this name to approve the account, so ask the bank
  // again here: the name in the submitted form could have been edited.
  const check = await validateSettlementAccount(accountNumber, input.bankCode);
  if (check.status === "INVALID_ACCOUNT") {
    throw new MerchantServiceError(check.message ?? "Account could not be resolved.");
  }
  const accountName =
    check.status === "VALIDATED" ? (check.accountName ?? null) : null;

  const profile = await prisma.$transaction(async (tx) => {
    // Retire earlier accounts that never went live; keep the one in use.
    await tx.merchantPaymentProfile.updateMany({
      where: { merchantId, active: false, subaccountStatus: { not: "REPLACED" } },
      data: { subaccountStatus: "REPLACED" },
    });
    return tx.merchantPaymentProfile.create({
      data: {
        merchantId,
        bankCode: input.bankCode,
        bankName: input.bankName.slice(0, 100),
        accountNumberEnc: encryptString(accountNumber),
        accountNumberMasked: maskAccountNumber(accountNumber),
        accountName,
        validationStatus: accountName ? "VALIDATED" : "PENDING_VALIDATION",
        lastValidatedAt: accountName ? new Date() : null,
        subaccountStatus: "NOT_CREATED",
        splitPercentage: 100,
        koraStatus: "WAITING",
        active: false,
      },
    });
  }, { maxWait: 10_000, timeout: 30_000 });

  await recordAudit({
    merchantId,
    event: "Settlement account saved",
    actor: "MERCHANT",
    metadata: {
      by: input.actorEmail,
      bank: input.bankName,
      masked: profile.accountNumberMasked,
      koraStatus: "WAITING",
    },
  });

  return {
    profileId: profile.id,
    accountName: profile.accountName,
    message:
      "We're setting this account up. Any account you already use keeps working until it's ready.",
  };
}

/** Seeds a starter catalogue + Lagos delivery zones for a new merchant. */
export async function seedStarterCatalogue(merchantId: string) {
  const productCount = await prisma.product.count({ where: { merchantId } });
  if (productCount === 0) {
    await prisma.product.createMany({
      data: [
        {
          merchantId,
          name: "Sample Product",
          description: "Replace this with your first real product.",
          category: "General",
          priceKobo: 500_000,
          aliases: ["sample"],
          stockQuantity: 25,
          active: true,
        },
      ],
    });
  }
  const zoneCount = await prisma.deliveryZone.count({ where: { merchantId } });
  if (zoneCount === 0) {
    await prisma.deliveryZone.createMany({
      data: [
        { merchantId, name: "Yaba", aliases: ["yaba", "akoka"], feeKobo: 250_000 },
        { merchantId, name: "Surulere", aliases: ["surulere"], feeKobo: 300_000 },
        { merchantId, name: "Ikeja", aliases: ["ikeja"], feeKobo: 350_000 },
        { merchantId, name: "Lekki", aliases: ["lekki", "ajah"], feeKobo: 500_000 },
        { merchantId, name: "Pickup", aliases: ["pickup", "pick up"], feeKobo: 0 },
      ],
    });
  }
}
