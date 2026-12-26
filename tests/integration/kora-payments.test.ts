import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requestWithdrawal, walletSummary } from "@/lib/business/service";
import { encryptString } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import {
  autoSendWithdrawal,
  checkWithdrawal,
  processTransferEvent,
  reconcileKoraTransfers,
  refundOrder,
  rejectWithdrawal,
  sendWithdrawal,
} from "@/lib/payments/kora-transfers";
import {
  applyVerifiedTransaction,
  CheckoutBlockedError,
  createPaymentForOrder,
} from "@/lib/payments/service";

/**
 * The whole Kora money flow against an in-memory Kora: only `fetch` is faked,
 * so requests, error handling and the database are all real.
 */

const ADMIN = "admin@example.com";
const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
const TOTAL = 1_000_000; // ₦10,000
const FEE = 10_000; // 1% = ₦100
const ENV = {
  DEMO_MODE: "false",
  KORA_SECRET_KEY: "sk_test_fake",
  KORA_BASE_URL: "https://kora.test",
  KORA_SPLIT_ENABLED: "false",
  KORA_AUTO_PAYOUT_ENABLED: "false",
  FIXIE_URL: undefined as string | undefined,
  PAYMENT_FALLBACK_EMAIL_DOMAIN: "example.com",
  RESEND_API_KEY: "re_test_fake",
  EMAIL_FROM: "Confirmly <support@confirmliy.com>",
};
const saved: Record<string, string | undefined> = {};

type Reply = { status: number; body: unknown };
const calls: Array<{ path: string; body: Record<string, unknown> | null }> = [];
const transfers = new Map<string, { status: string; amount: number; fee: number }>();
const emails: Array<Record<string, unknown>> = [];
let emailDown = false;
/** What Kora answers when asked who owns an account. */
let holder: Reply | null = null;
let splitsEnabled = false;
let transferResult: "success" | "failed" | "processing" = "success";
/** Overrides the answer to the next payout or refund. `arrives`: Kora still did it. */
let trouble: { reply: Reply | "timeout"; arrives: boolean } | null = null;

const ok = (data: unknown): Reply => ({ status: 200, body: { status: true, message: "ok", data } });
const no = (status: number, message: string, code?: string): Reply => ({
  status,
  body: { status: false, message, code, data: null },
});

function kora(path: string, body: Record<string, never> | null): Reply | "timeout" {
  if (path === "/charges/initialize") {
    if (body?.split_configuration && !splitsEnabled) {
      return no(403, "Split payment not enabled for this merchant", "AA020");
    }
    return ok({ reference: body?.reference, checkout_url: "https://checkout.kora.test/x" });
  }
  if (path === "/misc/banks") {
    return ok([
      { name: "UBA", code: "033" },
      { name: "Opay", code: "305" },
    ]);
  }
  if (path === "/misc/banks/resolve") return holder ?? no(400, "Invalid account.", "AA027");
  if (path === "/transactions/disburse" || path === "/refunds/initiate") {
    const reference = String(body?.reference);
    if (transfers.has(reference)) return no(409, "Duplicate Transaction Reference. Please use a unique reference");
    const amount = Number(
      (body?.destination as { amount?: number } | undefined)?.amount ?? body?.amount
    );
    const problem = trouble;
    trouble = null;
    if (!problem || problem.arrives) {
      transfers.set(reference, { status: transferResult, amount, fee: 32.25 });
    }
    return problem ? problem.reply : ok({ reference, status: "processing" });
  }
  const reference = decodeURIComponent(path.split("/")[2] ?? "");
  const transfer = transfers.get(reference);
  return transfer
    ? ok({ ...transfer, reference, currency: "NGN" })
    : no(404, "Transaction not found", "AA026");
}

let merchantId: string;
let businessId: string;
let userId: string;
let customerId: string;
let profileId: string;
let n = 0;

async function makeOrder(merchant = merchantId, customer = customerId) {
  n += 1;
  return prisma.order.create({
    data: {
      reference: `CFY-K${n}${tag}`,
      merchantId: merchant,
      customerId: customer,
      state: "CONFIRMED",
      subtotalKobo: TOTAL,
      totalKobo: TOTAL,
    },
  });
}

const paidTransaction = (naira: number) => ({
  paymentStatus: "PAID",
  amountPaidNaira: naira,
  totalPayableNaira: naira,
  currencyCode: "NGN",
  paymentMethod: "bank_transfer",
  transactionReference: null,
  paymentReference: null,
  paidOn: null,
  sanitizedResponse: {},
});

async function paidOrder() {
  const order = await makeOrder();
  const { payment } = await createPaymentForOrder(order.id);
  await applyVerifiedTransaction(payment.id, paidTransaction(payment.expectedAmountKobo / 100));
  return order;
}

const balance = async () => (await walletSummary(businessId)).availableKobo;
const withdrawal = (id: string) => prisma.withdrawal.findUniqueOrThrow({ where: { id } });
const ask = async (amountKobo: number) =>
  (
    await requestWithdrawal({
      businessId,
      userId,
      amountKobo,
      payoutProfileId: profileId,
      feeKobo: 10_000,
    })
  ).withdrawalId;
const sent = (path: string) => calls.filter((c) => c.path === path);

function setSplits(on: boolean) {
  process.env.KORA_SPLIT_ENABLED = String(on);
  resetEnvCache();
}

beforeAll(async () => {
  for (const [key, value] of Object.entries(ENV)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetEnvCache();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "https://api.resend.com/emails") {
      emails.push(JSON.parse(String(init?.body)));
      if (emailDown) throw new Error("email is down");
      return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
    }
    const path = new URL(url).pathname.replace("/merchant/api/v1", "");
    if (!url.startsWith("https://kora.test/")) throw new Error(`unexpected request to ${url}`);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ path, body });
    const reply = kora(path, body);
    if (reply === "timeout") throw new Error("The operation was aborted due to timeout");
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });

  const user = await prisma.user.create({
    data: { name: "Ada", email: `ada-${tag}@example.com`, passwordHash: "x" },
  });
  userId = user.id;
  // No business on purpose: the first Kora sale must create the wallet.
  const merchant = await prisma.merchant.create({
    data: {
      name: `Ada Shop ${tag}`,
      slug: `ada-${tag.toLowerCase()}`,
      storeCode: `A${tag}`,
      email: "shop@example.com",
      memberships: { create: { userId, role: "OWNER" } },
    },
  });
  merchantId = merchant.id;
  customerId = (
    await prisma.customer.create({ data: { merchantId, waId: `c-${tag}`, phoneNumber: "1" } })
  ).id;
  profileId = (
    await prisma.merchantPaymentProfile.create({
      data: {
        merchantId,
        bankCode: "033",
        bankName: "UBA",
        accountNumberEnc: encryptString("0123456789"),
        accountNumberMasked: "******6789",
        accountName: "ADA SHOP",
        validationStatus: "VALIDATED",
        koraStatus: "READY",
        koraSplitRef: `KPY-SPA-${tag}`,
        active: true,
      },
    })
  ).id;
});

beforeEach(() => {
  calls.length = 0;
  emails.length = 0;
  emailDown = false;
  holder = null;
  trouble = null;
  splitsEnabled = false;
  transferResult = "success";
  setSplits(false);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetEnvCache();
  if (businessId) await prisma.business.deleteMany({ where: { id: businessId } });
  await prisma.merchant.deleteMany({ where: { id: merchantId } });
  await prisma.user.deleteMany({ where: { id: userId } });
});

describe("Kora checkout", () => {
  it("falls back to the wallet while splits are off, and credits only the order total", async () => {
    const order = await paidOrder();
    expect(sent("/charges/initialize")[0]!.body).toMatchObject({ amount: 10_100 });
    expect(sent("/charges/initialize")[0]!.body).not.toHaveProperty("split_configuration");

    businessId = (await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId } })).businessId!;
    expect(businessId).toBeTruthy();
    expect(await balance()).toBe(TOTAL);
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { orderId: order.id },
      include: { settlement: true },
    });
    expect(payment).toMatchObject({ platformFeeKobo: FEE, koraSplitRef: null, state: "PAID" });
    expect(payment.settlement).toMatchObject({ feeKobo: FEE, netAmountKobo: TOTAL });
  });

  it("splits to the merchant's own account and adds nothing to the wallet", async () => {
    setSplits(true);
    splitsEnabled = true;
    const before = await balance();
    const order = await paidOrder();
    expect(sent("/charges/initialize")[0]!.body).toMatchObject({
      amount: 10_100,
      split_configuration: {
        split_type: "flat",
        split_accounts: [{ value: "10000", split_account_reference: `KPY-SPA-${tag}` }],
      },
    });
    expect(await balance()).toBe(before);
    await reconcileKoraTransfers();
    expect(await balance()).toBe(before);
    await expect(
      refundOrder({ orderReference: order.reference, amountKobo: TOTAL, reason: "Wrong item", adminEmail: ADMIN })
    ).rejects.toThrow(/merchant's bank/);
  });

  it("uses the wallet when Kora says splits aren't enabled", async () => {
    setSplits(true);
    const before = await balance();
    const order = await paidOrder();
    expect(sent("/charges/initialize")).toHaveLength(2);
    expect(sent("/charges/initialize")[1]!.body).not.toHaveProperty("split_configuration");
    const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id } });
    expect(payment.koraSplitRef).toBeNull();
    expect(await balance()).toBe(before + TOTAL);
  });

  it("blocks a split checkout when the merchant's account isn't ready", async () => {
    setSplits(true);
    await prisma.merchantPaymentProfile.update({
      where: { id: profileId },
      data: { koraStatus: "ADDED" },
    });
    const order = await makeOrder();
    await expect(createPaymentForOrder(order.id)).rejects.toThrow(CheckoutBlockedError);
    expect(calls).toHaveLength(0);
    await prisma.merchantPaymentProfile.update({
      where: { id: profileId },
      data: { koraStatus: "READY" },
    });
  });
});

describe("payouts to merchants", () => {
  it("pays the bank the amount less the fee, once", async () => {
    const before = await balance();
    const id = await ask(200_000);
    const results = await Promise.allSettled([sendWithdrawal(id, ADMIN), sendWithdrawal(id, ADMIN)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(sent("/transactions/disburse")).toHaveLength(1);
    expect(sent("/transactions/disburse")[0]!.body).toMatchObject({
      destination: { amount: 1_900, bank_account: { bank: "033", account: "0123456789" } },
    });
    // Kora refuses payouts that carry this field, whatever its docs say.
    expect(sent("/transactions/disburse")[0]!.body).not.toHaveProperty("notification_url");
    expect(await withdrawal(id)).toMatchObject({ status: "COMPLETED", providerFeeKobo: 3_225 });
    expect(await balance()).toBe(before - 200_000);
  });

  it("emails the merchant once, and only when the money has arrived", async () => {
    transferResult = "processing";
    const id = await ask(200_000);
    await sendWithdrawal(id, ADMIN);
    const w = await withdrawal(id);
    expect(emails).toHaveLength(0);

    transfers.get(w.reference)!.status = "success";
    await Promise.all([
      processTransferEvent("transfer.success", w.reference),
      checkWithdrawal(id),
    ]);
    await reconcileKoraTransfers();
    await vi.waitFor(() => expect(emails).toHaveLength(1), 5_000);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({
      to: [`ada-${tag}@example.com`],
      reply_to: "support@confirmliy.com",
    });
    expect(emails[0]!.subject).toContain("1,900");
    expect(emails[0]!.text).toContain(w.reference);
  });

  it("still completes the withdrawal when the email can't be sent", async () => {
    emailDown = true;
    const id = await ask(200_000);
    await sendWithdrawal(id, ADMIN);
    await vi.waitFor(() => expect(emails).toHaveLength(1), 5_000);
    expect((await withdrawal(id)).status).toBe("COMPLETED");
  });

  it("returns the money once when the bank payout fails", async () => {
    const before = await balance();
    transferResult = "processing";
    const id = await ask(200_000);
    await sendWithdrawal(id, ADMIN);
    const w = await withdrawal(id);
    expect(w.status).toBe("PROCESSING");
    transfers.get(w.reference)!.status = "failed";
    // The webhook and the scheduled check can both arrive.
    expect(await processTransferEvent("transfer.failed", w.reference)).toBe(true);
    await checkWithdrawal(id);
    await reconcileKoraTransfers();
    expect((await withdrawal(id)).status).toBe("FAILED");
    expect(await balance()).toBe(before);
    expect(emails).toHaveLength(0);
  });

  it("never treats a timeout as a failed payout", async () => {
    transferResult = "processing";
    trouble = { reply: "timeout", arrives: false };
    const id = await ask(200_000);
    await sendWithdrawal(id, ADMIN);
    expect((await withdrawal(id)).status).toBe("PROCESSING");
    await checkWithdrawal(id);
    expect((await withdrawal(id)).status).toBe("PROCESSING");
    await expect(rejectWithdrawal(id, "changed my mind")).rejects.toThrow(/already been sent/);

    // Long after, Kora still has no record: it can be sent again.
    await prisma.withdrawal.update({
      where: { id },
      data: { sentAt: new Date(Date.now() - 16 * 60_000) },
    });
    await checkWithdrawal(id);
    expect((await withdrawal(id)).status).toBe("REQUESTED");
    transferResult = "success";
    await sendWithdrawal(id, ADMIN);
    expect((await withdrawal(id)).status).toBe("COMPLETED");
  });

  it("finds a payout that went through despite a server error", async () => {
    trouble = { reply: no(502, "Bad Gateway"), arrives: true };
    const id = await ask(200_000);
    await sendWithdrawal(id, ADMIN);
    expect((await withdrawal(id)).status).toBe("COMPLETED");
  });

  it("keeps a refused payout reserved until it is rejected", async () => {
    const before = await balance();
    trouble = { reply: no(409, "Invalid account."), arrives: false };
    const id = await ask(200_000);
    await expect(sendWithdrawal(id, ADMIN)).rejects.toThrow(/nothing was sent/);
    expect(await withdrawal(id)).toMatchObject({
      status: "REQUESTED",
      failureReason: "Invalid account.",
    });
    expect(await balance()).toBe(before - 200_000);
    await rejectWithdrawal(id, "Wrong bank account");
    await expect(rejectWithdrawal(id, "Wrong bank account")).rejects.toThrow();
    expect(await balance()).toBe(before);
  });

  it("can't request the same balance twice, or send money Kora never collected", async () => {
    const all = await balance();
    const results = await Promise.allSettled([ask(all), ask(all)]);
    const won = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    expect(won).toHaveLength(1);
    await rejectWithdrawal(won[0]!, "test clean-up");

    // An older Monnify sale is in the wallet but not in our Kora balance.
    await prisma.walletLedgerEntry.create({
      data: { businessId, type: "PAYMENT_CREDIT", amountKobo: 300_000 },
    });
    const id = await ask(all + 300_000);
    await expect(sendWithdrawal(id, ADMIN)).rejects.toThrow(/earned through this payment account/);
    expect(sent("/transactions/disburse")).toHaveLength(0);
    await rejectWithdrawal(id, "test clean-up");
    await prisma.walletLedgerEntry.deleteMany({
      where: { businessId, type: "PAYMENT_CREDIT", paymentId: null },
    });
  });
});

describe("bank accounts saved with the old provider's codes", () => {
  const useBank = (bankName: string, bankCode: string) =>
    prisma.merchantPaymentProfile.update({ where: { id: profileId }, data: { bankName, bankCode } });
  const bank = async () => {
    const p = await prisma.merchantPaymentProfile.findUniqueOrThrow({ where: { id: profileId } });
    return [p.bankName, p.bankCode];
  };
  const paidTo = () =>
    sent("/transactions/disburse").map(
      (c) => (c.body?.destination as { bank_account: { bank: string } }).bank_account.bank
    );
  beforeEach(async () => {
    await paidOrder();
    calls.length = 0;
    return async () => void (await useBank("UBA", "033"));
  });

  it("switches to Kora's code when the account holder is the same", async () => {
    await useBank("OPAY 3", "999993");
    holder = ok({ account_name: "SHOP, Ada" });
    const id = await ask(200_000);
    await sendWithdrawal(id, ADMIN);
    expect(paidTo()).toEqual(["305"]);
    expect(await bank()).toEqual(["Opay", "305"]);
    await checkWithdrawal(id);
    expect((await withdrawal(id)).status).toBe("COMPLETED");
  });

  it.each([
    ["someone else owns that account", "OPAY 3", ok({ account_name: "BOLA TRADERS" })],
    ["Kora can't find the account", "OPAY 3", null],
    ["no bank has that name", "Lost Bank", ok({ account_name: "ADA SHOP" })],
  ])("sends nothing when %s", async (_why, name, answer) => {
    await useBank(name, "999993");
    holder = answer;
    const id = await ask(200_000);
    await expect(sendWithdrawal(id, ADMIN)).rejects.toThrow(/out of date/);
    expect(paidTo()).toEqual([]);
    expect(await bank()).toEqual([name, "999993"]);
    expect((await withdrawal(id)).status).toBe("REQUESTED");
    await rejectWithdrawal(id, "Add the account again");
  });

  it("leaves codes Kora knows alone", async () => {
    const id = await ask(200_000);
    await sendWithdrawal(id, ADMIN);
    expect(paidTo()).toEqual(["033"]);
    expect(sent("/misc/banks/resolve")).toHaveLength(0);
    await checkWithdrawal(id);
  });
});

describe("old test-mode sales", () => {
  it("stay in the history but can't be withdrawn", async () => {
    const { walletSummary } = await import("@/lib/business/service");
    const before = (await walletSummary(businessId)).availableKobo;
    const order = await paidOrder();
    await prisma.payment.update({
      where: { orderId: order.id },
      data: { provider: "MONNIFY" },
    });
    expect((await walletSummary(businessId)).availableKobo).toBe(before);
    await expect(ask(before + 1)).rejects.toThrow(/exceeds the available/);
    await prisma.walletLedgerEntry.deleteMany({
      where: { businessId, type: "PAYMENT_CREDIT", paymentId: (await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id } })).id },
    });
  });
});

describe("automatic payouts", () => {
  const auto = (on: boolean) => {
    process.env.KORA_AUTO_PAYOUT_ENABLED = String(on);
    resetEnvCache();
  };
  const old = () => new Date(Date.now() - 25 * 60 * 60_000);
  /** An earlier payout, so the bank account counts as paid before. */
  const earlier = (amountKobo: number, sentBy: string, sentAt = new Date()) =>
    prisma.withdrawal.create({
      data: {
        businessId, requestedByUserId: userId, amountKobo, payoutProfileId: profileId,
        status: "COMPLETED", provider: "KORA", sentBy, sentAt,
        reference: `WD-E${(n += 1)}${tag}`,
      },
    });
  const fund = (amountKobo: number) =>
    prisma.walletLedgerEntry.findFirstOrThrow({
      where: { businessId, type: "PAYMENT_CREDIT" },
      orderBy: { createdAt: "desc" },
    }).then((e) =>
      prisma.walletLedgerEntry.update({ where: { id: e.id }, data: { amountKobo } })
    );
  beforeEach(async () => {
    await prisma.walletLedgerEntry.deleteMany({ where: { businessId } });
    await prisma.withdrawal.deleteMany({ where: { businessId } });
    await paidOrder();
    auto(true);
    return () => auto(false);
  });
  // beforeEach clears the wallet; put those sales back for the tests that follow.
  afterAll(async () => {
    await reconcileKoraTransfers();
  });

  it("does nothing while switched off", async () => {
    auto(false);
    await earlier(1, ADMIN, old());
    const id = await ask(200_000);
    await autoSendWithdrawal(id);
    expect(await withdrawal(id)).toMatchObject({ status: "REQUESTED", failureReason: null });
  });

  it("holds the first payout to a bank account, then sends the next one once", async () => {
    const first = await ask(200_000);
    await autoSendWithdrawal(first);
    expect((await withdrawal(first)).status).toBe("REQUESTED");
    expect((await withdrawal(first)).failureReason).toContain("first payout");

    await sendWithdrawal(first, ADMIN);
    await checkWithdrawal(first);
    expect((await withdrawal(first)).status).toBe("COMPLETED");

    const before = sent("/transactions/disburse").length;
    const second = await ask(200_000);
    await Promise.all([autoSendWithdrawal(second), autoSendWithdrawal(second)]);
    expect(await withdrawal(second)).toMatchObject({ sentBy: "automatic" });
    expect(sent("/transactions/disburse")).toHaveLength(before + 1);
  });

  it("sends amounts over ₦100,000, but holds anything past the merchant's daily limit", async () => {
    await fund(100_000_000);
    await earlier(1, ADMIN, old());
    const big = await ask(15_000_000);
    await autoSendWithdrawal(big);
    expect(await withdrawal(big)).toMatchObject({ sentBy: "automatic", failureReason: null });

    await earlier(25_000_000, "automatic", old()); // more than a day ago: not counted
    const ids = [await ask(10_000_000), await ask(10_000_000)];
    await Promise.all(ids.map((id) => autoSendWithdrawal(id)));
    const rows = await Promise.all(ids.map(withdrawal));
    expect(rows.filter((r) => r.sentBy === "automatic")).toHaveLength(1);
    expect(rows.find((r) => r.status === "REQUESTED")?.failureReason).toContain("24 hours");
  });

  it("leaves a payout Kora refuses for an admin", async () => {
    await earlier(1, ADMIN, old());
    trouble = { reply: no(400, "Insufficient funds"), arrives: false };
    const id = await ask(200_000);
    await autoSendWithdrawal(id);
    const row = await withdrawal(id);
    expect(row.status).toBe("REQUESTED");
    expect(row.failureReason).toBeTruthy();
  });
});

describe("refunds", () => {
  const refund = (orderReference: string, amountKobo: number) =>
    refundOrder({ orderReference, amountKobo, reason: "Item out of stock", adminEmail: ADMIN });

  it("refunds in parts, never more than was paid, and debits only what the merchant got", async () => {
    const before = await balance();
    const order = await paidOrder();
    await refund(order.reference, 400_000);
    expect(sent("/refunds/initiate")[0]!.body).toMatchObject({ amount: 4_000 });
    expect(await balance()).toBe(before + TOTAL - 400_000);
    await refund(order.reference, TOTAL + FEE - 400_000);
    expect(await balance()).toBe(before);
    await expect(refund(order.reference, 10_000)).rejects.toThrow(/left to refund/);
  });

  it("gives the merchant their money back when a refund fails or is refused", async () => {
    const order = await paidOrder();
    const before = await balance();
    trouble = { reply: no(400, "Transaction not settled"), arrives: false };
    await expect(refund(order.reference, 400_000)).rejects.toThrow(/not settled/);
    expect(await balance()).toBe(before);
    transferResult = "failed";
    await refund(order.reference, 400_000);
    expect(await balance()).toBe(before);
  });
});

describe("safety net", () => {
  it("credits a paid sale that missed the wallet, once", async () => {
    const order = await paidOrder();
    const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.id } });
    const before = await balance();
    await prisma.walletLedgerEntry.deleteMany({ where: { paymentId: payment.id } });
    await reconcileKoraTransfers();
    await reconcileKoraTransfers();
    expect(await balance()).toBe(before);
  });

  it("ignores transfers that aren't ours", async () => {
    expect(await processTransferEvent("transfer.success", "KPY-UNKNOWN")).toBe(false);
  });
});
