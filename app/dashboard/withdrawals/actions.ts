"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMerchantRole } from "@/lib/authz/business-access";
import { prisma } from "@/lib/db";
import { formatNaira, nairaAmountToKobo } from "@/lib/money";
import { MAX_PAYOUT_KOBO, MIN_PAYOUT_KOBO, PAYOUT_FEE_KOBO } from "@/lib/payments/fees";
import { activeGateway } from "@/lib/payments/gateway";
import { autoSendWithdrawal } from "@/lib/payments/kora-transfers";
import { requestWithdrawal, WithdrawalError } from "@/lib/business/service";

export interface WithdrawState {
  error: string | null;
  ok: boolean;
  /** Already on its way to the bank, without waiting for an admin. */
  sent?: boolean;
}

const schema = z.object({ amountNaira: z.coerce.number().positive().max(1_000_000_000) });

export async function requestWithdrawalAction(
  _prev: WithdrawState,
  formData: FormData
): Promise<WithdrawState> {
  const session = await requireMerchantRole().catch(() => null);
  if (!session) return { error: "Only a Merchant can withdraw.", ok: false };

  const parsed = schema.safeParse({ amountNaira: formData.get("amountNaira") });
  if (!parsed.success) return { error: "Enter a valid amount.", ok: false };

  const usesKora = activeGateway() === "KORA";
  const amountKobo = nairaAmountToKobo(parsed.data.amountNaira);
  // The account in use, else the most recent one. Kora pays real money out, so
  // it needs an account whose holder's name came from the bank.
  const profile = await prisma.merchantPaymentProfile.findFirst({
    where: {
      merchant: { businessId: session.businessId },
      ...(usesKora
        ? {
            accountName: { not: null },
            subaccountStatus: { not: "REPLACED" },
            OR: [{ koraStatus: null }, { koraStatus: { not: "PROBLEM" } }],
          }
        : {}),
    },
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
    select: { id: true, accountNumberMasked: true, bankName: true },
  });
  if (usesKora) {
    if (!profile) {
      return { error: "Add your bank account under Settlement first.", ok: false };
    }
    const payoutKobo = amountKobo - PAYOUT_FEE_KOBO;
    if (payoutKobo < MIN_PAYOUT_KOBO || payoutKobo > MAX_PAYOUT_KOBO) {
      return {
        error: `Withdraw between ${formatNaira(MIN_PAYOUT_KOBO + PAYOUT_FEE_KOBO)} and ${formatNaira(MAX_PAYOUT_KOBO + PAYOUT_FEE_KOBO)}.`,
        ok: false,
      };
    }
  }

  let withdrawalId: string;
  try {
    ({ withdrawalId } = await requestWithdrawal({
      businessId: session.businessId,
      userId: session.userId,
      amountKobo,
      payoutProfileId: profile?.id,
      feeKobo: usesKora ? PAYOUT_FEE_KOBO : 0,
      destinationMasked: profile
        ? `${profile.bankName} ••${profile.accountNumberMasked.slice(-4)}`
        : null,
    }));
  } catch (err) {
    return {
      error: err instanceof WithdrawalError ? err.message : "Could not create the request.",
      ok: false,
    };
  }
  if (usesKora) await autoSendWithdrawal(withdrawalId);
  revalidatePath("/dashboard/withdrawals");
  const saved = await prisma.withdrawal
    .findUnique({ where: { id: withdrawalId }, select: { status: true } })
    .catch(() => null);
  if (saved?.status === "FAILED") {
    return {
      error: "Your bank didn't accept this payout. The money is back in your balance.",
      ok: false,
    };
  }
  return {
    error: null,
    ok: true,
    sent: saved?.status === "PROCESSING" || saved?.status === "COMPLETED",
  };
}
