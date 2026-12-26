import "server-only";
import type { Prisma } from "@prisma/client";
import { BIZ_AUDIT, recordBusinessAudit } from "@/lib/business/audit";
import { creditPaymentToLedger } from "@/lib/business/service";
import { SUPPORT_EMAIL } from "@/lib/contact";
import { decryptString } from "@/lib/crypto";
import { prisma, type TxClient } from "@/lib/db";
import { defer } from "@/lib/defer";
import { sendEmail, withdrawalPaidEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { getKoraBanks, resolveKoraAccount } from "@/lib/kora/banks";
import {
  findPayout,
  findRefund,
  sendPayout,
  sendRefund,
  type TransferOutcome,
} from "@/lib/kora/transfers";
import { logger } from "@/lib/logger";
import { formatNaira } from "@/lib/money";
import { AUDIT, recordAudit } from "@/lib/orders/audit";
import {
  AUTO_PAYOUT_DAILY_KOBO,
  AUTO_PAYOUT_TOTAL_DAILY_KOBO,
  MIN_REFUND_KOBO,
} from "@/lib/payments/fees";
import { randomCode } from "@/lib/references";

/**
 * Sends merchants their money and customers their refunds from the Confirmly
 * Kora balance. Callers must have checked the platform-admin session already,
 * except for `autoSendWithdrawal`, which has its own limits.
 *
 * Each transfer is claimed in the database before Kora is called, and always
 * uses one reference, which Kora accepts only once. So double clicks, retries
 * and repeated webhooks can't pay twice. Final states come only from asking
 * Kora directly, never from a webhook body.
 */

export class TransferError extends Error {}

const TX = { maxWait: 10_000, timeout: 30_000 };
/** After this, "Kora has no record of it" means the request never arrived. */
const NEVER_ARRIVED_MS = 15 * 60_000;

/** Makes balance checks for one business run one at a time. */
async function lockBusiness(tx: TxClient, businessId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Business" WHERE id = ${businessId} FOR UPDATE`;
}

/**
 * What this business has earned through Kora and not yet been sent. Older
 * Monnify sales are in the same ledger, but they were test mode, so Kora must
 * never send that money.
 */
async function koraFundsKobo(tx: TxClient, businessId: string): Promise<number> {
  const [row] = await tx.$queryRaw<Array<{ kobo: bigint | null }>>`
    SELECT
      COALESCE((
        SELECT SUM(l."amountKobo") FROM "WalletLedgerEntry" l
        LEFT JOIN "Payment" p ON p.id = l."paymentId"
        WHERE l."businessId" = ${businessId}
          AND (p.provider = 'KORA' OR l."refundId" IS NOT NULL)
      ), 0)
      - COALESCE((
        SELECT SUM(w."amountKobo") FROM "Withdrawal" w
        WHERE w."businessId" = ${businessId} AND w.provider = 'KORA'
          AND w.status IN ('PROCESSING', 'COMPLETED')
      ), 0) AS kobo`;
  return Number(row?.kobo ?? 0);
}

// --- Payouts to merchants --------------------------------------------------------

/** Stored as `sentBy` on payouts no admin approved. */
export const AUTOMATIC = "automatic";
/** Any fixed number: makes automatic payouts check the shared limit in turn. */
const AUTO_PAYOUT_LOCK = 7_240_113;

/** Why this withdrawal needs an admin, or null when it can go by itself. */
async function reasonToHold(
  tx: TxClient,
  w: { businessId: string; amountKobo: number; payoutProfileId: string | null }
): Promise<string | null> {
  // Changing the bank account makes a new profile, so this also catches someone
  // who breaks into a merchant's login and adds their own account.
  const paidBefore = await tx.withdrawal.findFirst({
    where: {
      businessId: w.businessId,
      payoutProfileId: w.payoutProfileId,
      provider: "KORA",
      status: "COMPLETED",
    },
    select: { id: true },
  });
  if (!w.payoutProfileId || !paidBefore) return "it is the first payout to this bank account";

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUTO_PAYOUT_LOCK}::bigint)`;
  const recent = {
    sentBy: AUTOMATIC,
    status: { in: ["PROCESSING", "COMPLETED"] as Array<"PROCESSING" | "COMPLETED"> },
    sentAt: { gt: new Date(Date.now() - 24 * 60 * 60_000) },
  };
  const sum = async (where: Prisma.WithdrawalWhereInput) =>
    (await tx.withdrawal.aggregate({ where, _sum: { amountKobo: true } }))._sum.amountKobo ?? 0;
  if ((await sum({ ...recent, businessId: w.businessId })) + w.amountKobo > AUTO_PAYOUT_DAILY_KOBO) {
    return `the merchant would pass ${formatNaira(AUTO_PAYOUT_DAILY_KOBO)} in 24 hours`;
  }
  if ((await sum(recent)) + w.amountKobo > AUTO_PAYOUT_TOTAL_DAILY_KOBO) {
    return `automatic payouts would pass ${formatNaira(AUTO_PAYOUT_TOTAL_DAILY_KOBO)} in 24 hours`;
  }
  return null;
}

/**
 * Sends a new withdrawal without an admin when it is within the limits. Anything
 * else stays REQUESTED with the reason, for an admin to handle. Never throws:
 * the merchant's request is already saved.
 */
export async function autoSendWithdrawal(withdrawalId: string): Promise<void> {
  if (!env().KORA_AUTO_PAYOUT_ENABLED) return;
  try {
    await sendWithdrawal(withdrawalId, AUTOMATIC);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "unknown";
    logger.warn("withdrawal left for an admin", { withdrawalId, reason });
    if (!(err instanceof TransferError)) return;
    // Keeps Kora's own reason when Kora was the one to refuse.
    await prisma.withdrawal
      .updateMany({
        where: { id: withdrawalId, status: "REQUESTED", failureReason: null },
        data: { failureReason: reason.slice(0, 300) },
      })
      .catch(() => undefined);
  }
}

const lettersOnly = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "");
const sameWords = (a: string, b: string) => {
  const words = (v: string) => v.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(" ");
  return words(a) === words(b);
};

/**
 * The bank code to pay. Accounts saved before Kora hold codes from the previous
 * provider's bank list, which Kora can refuse. Those are switched to Kora's own
 * code, but only when Kora names the same account holder at that bank.
 */
async function payoutBankCode(
  profile: { id: string; bankCode: string; bankName: string; accountName: string },
  accountNumber: string
): Promise<string> {
  const banks = await getKoraBanks().catch(() => null);
  // Without the list, try the saved code: Kora still refuses a wrong one.
  if (!banks?.length || banks.some((b) => b.code === profile.bankCode)) return profile.bankCode;

  // Old lists number some banks, e.g. "OPAY 3".
  const matches = banks.filter((b) => lettersOnly(b.name) === lettersOnly(profile.bankName));
  const bank = matches.length === 1 ? matches[0] : undefined;
  if (bank) {
    const check = await resolveKoraAccount(accountNumber, bank.code);
    if (check.status === "PROVIDER_ERROR") {
      throw new TransferError("The bank account couldn't be checked just now. Try again shortly.");
    }
    if (check.status === "VALIDATED" && sameWords(check.accountName ?? "", profile.accountName)) {
      await prisma.merchantPaymentProfile.update({
        where: { id: profile.id },
        data: { bankCode: bank.code, bankName: bank.name },
      });
      logger.info("payout bank code updated", { profileId: profile.id, bank: bank.name });
      return bank.code;
    }
  }
  throw new TransferError(
    "The saved bank account is out of date. Reject this request, then ask the merchant to add their bank account again."
  );
}

/** Sends a requested withdrawal to the merchant's bank. */
export async function sendWithdrawal(withdrawalId: string, adminEmail: string): Promise<void> {
  const withdrawal = await prisma.withdrawal.findUnique({
    where: { id: withdrawalId },
    include: { requestedBy: { select: { email: true } } },
  });
  if (!withdrawal) throw new TransferError("This withdrawal no longer exists.");

  const profile = withdrawal.payoutProfileId
    ? await prisma.merchantPaymentProfile.findFirst({
        where: {
          id: withdrawal.payoutProfileId,
          merchant: { businessId: withdrawal.businessId },
        },
      })
    : null;
  if (
    !profile?.accountName ||
    profile.koraStatus === "PROBLEM" ||
    profile.subaccountStatus === "REPLACED"
  ) {
    throw new TransferError(
      "The bank account on this request can't be used any more. Reject it so the merchant can ask again."
    );
  }
  const accountNumber = decryptString(profile.accountNumberEnc);
  const payoutKobo = withdrawal.amountKobo - withdrawal.feeKobo;
  const bankCode = await payoutBankCode(
    { ...profile, accountName: profile.accountName },
    accountNumber
  );

  await prisma.$transaction(async (tx) => {
    await lockBusiness(tx, withdrawal.businessId);
    if ((await koraFundsKobo(tx, withdrawal.businessId)) < withdrawal.amountKobo) {
      throw new TransferError(
        "This is more than the merchant has earned through this payment account. Pay older sales by hand."
      );
    }
    if (adminEmail === AUTOMATIC) {
      const reason = await reasonToHold(tx, withdrawal);
      if (reason) throw new TransferError(`Needs your approval because ${reason}.`);
    }
    const claimed = await tx.withdrawal.updateMany({
      where: { id: withdrawal.id, status: "REQUESTED" },
      data: {
        status: "PROCESSING",
        provider: "KORA",
        sentAt: new Date(),
        sentBy: adminEmail,
        failureReason: null,
      },
    });
    if (claimed.count !== 1) {
      throw new TransferError("This withdrawal has already been sent or closed. Refresh the page.");
    }
    await recordBusinessAudit({
      businessId: withdrawal.businessId,
      event: BIZ_AUDIT.WITHDRAWAL_SENT,
      metadata: { reference: withdrawal.reference, adminEmail },
      tx,
    });
  }, TX);

  const outcome = await sendPayout({
    reference: withdrawal.reference,
    amountKobo: payoutKobo,
    bankCode,
    accountNumber,
    accountName: profile.accountName,
    email: withdrawal.requestedBy.email,
  });
  if (outcome.kind === "rejected") {
    // Nothing moved. Keep the money reserved so it can be sent again.
    await reopenWithdrawal(withdrawal.id, outcome.message);
    throw new TransferError("The payment provider refused this payout, so nothing was sent.");
  }
  await applyPayout(withdrawal.id, outcome);
}

/** Asks Kora what happened to a withdrawal and records the answer. */
export async function checkWithdrawal(withdrawalId: string): Promise<void> {
  const withdrawal = await prisma.withdrawal.findUnique({ where: { id: withdrawalId } });
  if (withdrawal?.status !== "PROCESSING" || withdrawal.provider !== "KORA") return;
  const outcome = await findPayout(withdrawal.reference);
  if (outcome === null) {
    if (Date.now() - (withdrawal.sentAt?.getTime() ?? 0) > NEVER_ARRIVED_MS) {
      await reopenWithdrawal(withdrawal.id, "The payment provider never received this payout. Send it again.");
    }
    return;
  }
  await applyPayout(withdrawal.id, outcome);
}

async function reopenWithdrawal(id: string, reason: string): Promise<void> {
  await prisma.withdrawal.updateMany({
    where: { id, status: "PROCESSING" },
    data: {
      status: "REQUESTED",
      provider: null,
      sentAt: null,
      sentBy: null,
      failureReason: reason.slice(0, 300),
    },
  });
}

async function applyPayout(id: string, outcome: TransferOutcome): Promise<void> {
  if (outcome.kind !== "found" || outcome.status === "processing") {
    if (outcome.kind === "unknown") {
      logger.warn("kora payout not confirmed yet", { withdrawalId: id, reason: outcome.message });
    }
    return;
  }
  const completed = await prisma.$transaction(async (tx) => {
    const w = await tx.withdrawal.findUniqueOrThrow({ where: { id } });
    if (outcome.status === "success") {
      const expected = w.amountKobo - w.feeKobo;
      if (outcome.amountKobo !== expected || outcome.currency !== "NGN") {
        logger.error("kora payout amount mismatch", { withdrawalId: id });
        await tx.withdrawal.updateMany({
          where: { id, status: "PROCESSING" },
          data: { failureReason: "The payment provider reports a different amount. Check its dashboard." },
        });
        return false;
      }
      const done = await tx.withdrawal.updateMany({
        where: { id, status: "PROCESSING" },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          providerFeeKobo: outcome.feeKobo,
          failureReason: null,
        },
      });
      if (done.count !== 1) return false;
      await recordBusinessAudit({
        businessId: w.businessId,
        event: BIZ_AUDIT.WITHDRAWAL_COMPLETED,
        metadata: { reference: w.reference, amountKobo: expected },
        tx,
      });
      return true;
    }
    await failWithdrawal(tx, w, "PROCESSING", outcome.message ?? "The bank payout failed.");
    return false;
  }, TX);
  // Only the call that completed it gets here, so the merchant gets one email.
  if (completed) defer(() => emailWithdrawalPaid(id));
}

/** Never throws: the money has already moved, so a lost email changes nothing. */
async function emailWithdrawalPaid(id: string): Promise<void> {
  try {
    const w = await prisma.withdrawal.findUniqueOrThrow({
      where: { id },
      include: { requestedBy: { select: { name: true, email: true } } },
    });
    const mail = withdrawalPaidEmail({
      name: w.requestedBy.name,
      paidKobo: w.amountKobo - w.feeKobo,
      feeKobo: w.feeKobo,
      destination: w.destinationMasked,
      reference: w.reference,
      link: `${env().APP_URL.replace(/\/+$/, "")}/dashboard/withdrawals`,
    });
    const result = await sendEmail({ to: w.requestedBy.email, replyTo: SUPPORT_EMAIL, ...mail });
    if (result.status !== "sent") {
      logger.warn("withdrawal email not sent", { withdrawalId: id, status: result.status });
    }
  } catch (err) {
    logger.warn("withdrawal email not sent", {
      withdrawalId: id,
      reason: err instanceof Error ? err.message : "unknown",
    });
  }
}

/** Closes a withdrawal and gives the money back to the wallet, once. */
async function failWithdrawal(
  tx: TxClient,
  w: { id: string; businessId: string; amountKobo: number; reference: string },
  from: "REQUESTED" | "PROCESSING",
  reason: string
): Promise<boolean> {
  const failed = await tx.withdrawal.updateMany({
    where: { id: w.id, status: from },
    data: { status: "FAILED", failureReason: reason.slice(0, 300) },
  });
  if (failed.count !== 1) return false;
  await tx.walletLedgerEntry.create({
    data: {
      businessId: w.businessId,
      type: "WITHDRAWAL_REVERSAL",
      amountKobo: w.amountKobo,
      withdrawalId: w.id,
      memo: `Withdrawal ${w.reference} not paid`,
    },
  });
  await recordBusinessAudit({
    businessId: w.businessId,
    event: BIZ_AUDIT.WITHDRAWAL_FAILED,
    metadata: { reference: w.reference, reason: reason.slice(0, 300) },
    tx,
  });
  return true;
}

/** Turns down a request that hasn't been sent. The money returns to the wallet. */
export async function rejectWithdrawal(withdrawalId: string, reason: string): Promise<void> {
  const text = reason.trim();
  if (text.length < 5) throw new TransferError("Tell the merchant why.");
  await prisma.$transaction(async (tx) => {
    const w = await tx.withdrawal.findUnique({ where: { id: withdrawalId } });
    if (!w || !(await failWithdrawal(tx, w, "REQUESTED", text))) {
      throw new TransferError("This withdrawal has already been sent or closed. Refresh the page.");
    }
  }, TX);
}

// --- Refunds to customers ----------------------------------------------------------

const REFUNDABLE = new Set(["PAID", "OVERPAID", "PARTIALLY_PAID"]);

/** Refunds all or part of a Kora payment to the customer who paid. */
export async function refundOrder(input: {
  orderReference: string;
  amountKobo: number;
  reason: string;
  adminEmail: string;
}): Promise<void> {
  const reason = input.reason.trim();
  if (reason.length < 5) throw new TransferError("Give a reason for the refund.");
  if (!Number.isInteger(input.amountKobo) || input.amountKobo < MIN_REFUND_KOBO) {
    throw new TransferError(`The smallest refund is ${formatNaira(MIN_REFUND_KOBO)}.`);
  }
  const order = await prisma.order.findUnique({
    where: { reference: input.orderReference.trim().toUpperCase() },
    include: { payment: true },
  });
  const payment = order?.payment;
  if (!order || !payment) throw new TransferError("No payment was found for that order.");
  if (payment.provider !== "KORA" || !REFUNDABLE.has(payment.state)) {
    throw new TransferError("Only orders paid through this payment account can be refunded here.");
  }
  if (payment.koraSplitRef) {
    throw new TransferError(
      "This sale went straight to the merchant's bank. Agree the refund with the merchant, then refund it on the payment dashboard."
    );
  }
  // Make sure the sale is in the wallet before taking a refund out of it.
  await creditPaymentToLedger(payment.id);

  const refund = await prisma.$transaction(async (tx) => {
    const credit = await tx.walletLedgerEntry.findUnique({
      where: { type_paymentId: { type: "PAYMENT_CREDIT", paymentId: payment.id } },
    });
    if (payment.state === "PAID" && !credit) {
      throw new TransferError("This sale isn't in the merchant's wallet yet. Try again shortly.");
    }
    if (credit) await lockBusiness(tx, credit.businessId);
    await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;

    const earlier = await tx.refund.aggregate({
      where: { paymentId: payment.id, status: { not: "FAILED" } },
      _sum: { amountKobo: true, merchantDebitKobo: true },
    });
    const leftKobo = payment.paidAmountKobo - (earlier._sum.amountKobo ?? 0);
    if (input.amountKobo > leftKobo) {
      throw new TransferError(`Only ${formatNaira(Math.max(0, leftKobo))} is left to refund.`);
    }
    // The merchant gives back what they received. Our fee covers the rest.
    const debitKobo = Math.min(
      input.amountKobo,
      (credit?.amountKobo ?? 0) - (earlier._sum.merchantDebitKobo ?? 0)
    );
    if (credit && debitKobo > 0) {
      const balance = await tx.walletLedgerEntry.aggregate({
        where: { businessId: credit.businessId },
        _sum: { amountKobo: true },
      });
      if ((balance._sum.amountKobo ?? 0) < debitKobo) {
        throw new TransferError(
          "The merchant's balance is too low because they've already withdrawn this money."
        );
      }
    }
    const created = await tx.refund.create({
      data: {
        reference: `RF-${randomCode(12)}`,
        paymentId: payment.id,
        amountKobo: input.amountKobo,
        merchantDebitKobo: debitKobo,
        reason: reason.slice(0, 200),
        requestedBy: input.adminEmail,
      },
    });
    if (credit && debitKobo > 0) {
      await tx.walletLedgerEntry.create({
        data: {
          businessId: credit.businessId,
          branchId: credit.branchId,
          type: "REFUND_DEBIT",
          amountKobo: -debitKobo,
          refundId: created.id,
          memo: `Refund for ${order.reference}`,
        },
      });
    }
    await auditRefund(tx, order, AUDIT.REFUND_STARTED, {
      reference: created.reference,
      amountKobo: created.amountKobo,
      adminEmail: input.adminEmail,
    });
    return created;
  }, TX);

  const outcome = await sendRefund({
    reference: refund.reference,
    paymentReference: payment.invoiceReference,
    amountKobo: refund.amountKobo,
    reason: refund.reason,
    notificationUrl: `${env().APP_URL}/api/webhooks/kora`,
  });
  if (outcome.kind === "rejected") {
    await failRefund(refund.id, outcome.message);
    throw new TransferError(`The payment provider refused the refund: ${outcome.message}`);
  }
  await applyRefund(refund.id, outcome);
}

/** Asks Kora what happened to a refund and records the answer. */
export async function checkRefund(refundId: string): Promise<void> {
  const refund = await prisma.refund.findUnique({ where: { id: refundId } });
  if (refund?.status !== "PROCESSING") return;
  const outcome = await findRefund(refund.reference);
  if (outcome === null) {
    if (Date.now() - refund.createdAt.getTime() > NEVER_ARRIVED_MS) {
      await failRefund(refund.id, "The payment provider never received this refund.");
    }
    return;
  }
  await applyRefund(refund.id, outcome);
}

async function applyRefund(id: string, outcome: TransferOutcome): Promise<void> {
  if (outcome.kind !== "found" || outcome.status === "processing") return;
  if (outcome.status === "failed") {
    await failRefund(id, outcome.message ?? "The refund failed.");
    return;
  }
  await prisma.$transaction(async (tx) => {
    const done = await tx.refund.updateMany({
      where: { id, status: "PROCESSING" },
      data: { status: "COMPLETED", completedAt: new Date(), failureReason: null },
    });
    if (done.count !== 1) return;
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id },
      include: { payment: { include: { order: true } } },
    });
    await auditRefund(tx, refund.payment.order, AUDIT.REFUND_COMPLETED, {
      reference: refund.reference,
      amountKobo: refund.amountKobo,
    });
  }, TX);
}

async function failRefund(id: string, reason: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const failed = await tx.refund.updateMany({
      where: { id, status: "PROCESSING" },
      data: { status: "FAILED", failureReason: reason.slice(0, 300) },
    });
    if (failed.count !== 1) return;
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id },
      include: { payment: { include: { order: true } } },
    });
    const debit = await tx.walletLedgerEntry.findUnique({
      where: { type_refundId: { type: "REFUND_DEBIT", refundId: id } },
    });
    if (debit) {
      await tx.walletLedgerEntry.create({
        data: {
          businessId: debit.businessId,
          branchId: debit.branchId,
          type: "ADJUSTMENT_CREDIT",
          amountKobo: -debit.amountKobo,
          refundId: id,
          memo: `Refund for ${refund.payment.order.reference} not made`,
        },
      });
    }
    await auditRefund(tx, refund.payment.order, AUDIT.REFUND_FAILED, {
      reference: refund.reference,
      reason: reason.slice(0, 300),
    });
  }, TX);
}

async function auditRefund(
  tx: TxClient,
  order: { id: string; merchantId: string; conversationId: string | null },
  event: string,
  metadata: Prisma.InputJsonObject
): Promise<void> {
  await recordAudit({
    tx,
    merchantId: order.merchantId,
    orderId: order.id,
    conversationId: order.conversationId,
    event,
    actor: "SYSTEM",
    metadata,
  });
}

// --- Webhooks and the scheduled safety net -------------------------------------------

/** Handles a `transfer.*` or `refund.*` event. False when it isn't one of ours. */
export async function processTransferEvent(
  eventType: string,
  reference: string | undefined
): Promise<boolean> {
  if (!reference) return false;
  if (eventType.startsWith("transfer.")) {
    const withdrawal = await prisma.withdrawal.findUnique({ where: { reference } });
    if (!withdrawal) return false;
    await checkWithdrawal(withdrawal.id);
    return true;
  }
  if (eventType.startsWith("refund.")) {
    const refund = await prisma.refund.findUnique({ where: { reference } });
    if (!refund) return false;
    await checkRefund(refund.id);
    return true;
  }
  return false;
}

/** Catches missed webhooks, and paid sales that never reached a wallet. */
export async function reconcileKoraTransfers(): Promise<{
  payouts: number;
  refunds: number;
  credits: number;
}> {
  const [payouts, refunds] = [
    await prisma.withdrawal.findMany({
      where: { status: "PROCESSING", provider: "KORA" },
      orderBy: { updatedAt: "asc" },
      take: 25,
      select: { id: true },
    }),
    await prisma.refund.findMany({
      where: { status: "PROCESSING" },
      orderBy: { updatedAt: "asc" },
      take: 25,
      select: { id: true },
    }),
  ];
  const uncredited = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT p.id FROM "Payment" p
    LEFT JOIN "WalletLedgerEntry" l ON l."paymentId" = p.id AND l.type = 'PAYMENT_CREDIT'
    WHERE p.provider = 'KORA' AND p.state = 'PAID' AND p."koraSplitRef" IS NULL AND l.id IS NULL
    ORDER BY p."updatedAt" ASC LIMIT 25`;

  const attempt = async (what: string, id: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (err) {
      logger.warn("kora reconciliation check failed", {
        what,
        id,
        reason: err instanceof Error ? err.message : "unknown",
      });
    }
  };
  for (const { id } of payouts) await attempt("payout", id, () => checkWithdrawal(id));
  for (const { id } of refunds) await attempt("refund", id, () => checkRefund(id));
  for (const { id } of uncredited) await attempt("credit", id, () => creditPaymentToLedger(id));
  return { payouts: payouts.length, refunds: refunds.length, credits: uncredited.length };
}
