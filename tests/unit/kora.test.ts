import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetEnvCache } from "@/lib/env";
import { computeKoraSignature, verifyKoraSignature } from "@/lib/kora/signature";
import { fallbackCustomerEmail, mapKoraCharge } from "@/lib/kora/client";
import { nairaAmountToKobo } from "@/lib/money";
import { buildPaymentLinkText } from "@/lib/orders/summary";

/**
 * Kora unit tests: webhook signature (HMAC-SHA256 over `data` only), charge
 * status normalisation, and the webhook route's rejection paths. No network,
 * no database.
 */

describe("Kora x-korapay-signature (HMAC-SHA256 of data)", () => {
  const secret = "sk_test_kora_secret";
  const data = {
    reference: "CNF-1001-P1-ABC123",
    currency: "NGN",
    amount: 26500,
    fee: 397.5,
    status: "success",
  };
  const body = JSON.stringify({ event: "charge.success", data });
  const good = computeKoraSignature(data, secret);

  it("accepts a valid signature", () => {
    expect(verifyKoraSignature(body, good, secret)).toBe(true);
  });

  it("accepts an uppercase hex signature", () => {
    expect(verifyKoraSignature(body, good.toUpperCase(), secret)).toBe(true);
  });

  it("signs only `data`: a changed event name keeps the signature valid", () => {
    const other = JSON.stringify({ event: "charge.failed", data });
    expect(verifyKoraSignature(other, good, secret)).toBe(true);
  });

  it("rejects a tampered data object", () => {
    const tampered = JSON.stringify({
      event: "charge.success",
      data: { ...data, amount: 1 },
    });
    expect(verifyKoraSignature(tampered, good, secret)).toBe(false);
  });

  it("rejects a wrong secret, missing header, bad JSON or missing data", () => {
    expect(verifyKoraSignature(body, good, "other-secret")).toBe(false);
    expect(verifyKoraSignature(body, null, secret)).toBe(false);
    expect(verifyKoraSignature("not json", good, secret)).toBe(false);
    expect(verifyKoraSignature(JSON.stringify({ event: "x" }), good, secret)).toBe(false);
  });
});

describe("mapKoraCharge", () => {
  it("maps success with string naira amounts", () => {
    const v = mapKoraCharge({
      reference: "R1",
      status: "success",
      amount: "26500.00",
      amount_paid: "26897.50",
      fee: "397.50",
      currency: "NGN",
      payment_method: "bank_transfer",
    });
    expect(v.paymentStatus).toBe("PAID");
    expect(nairaAmountToKobo(v.amountPaidNaira)).toBe(2_650_000);
    expect(v.currencyCode).toBe("NGN");
    expect(v.paymentMethod).toBe("bank_transfer");
    expect(v.transactionReference).toBeNull();
  });

  it.each([
    ["pending", "PENDING"],
    ["processing", "PENDING"],
    ["failed", "FAILED"],
    ["expired", "EXPIRED"],
    ["reversed", "REVERSED"],
    ["something-new", "UNKNOWN"],
  ])("maps %s → %s", (status, expected) => {
    expect(mapKoraCharge({ status, amount: "100.00", amount_paid: "0.00" }).paymentStatus).toBe(
      expected
    );
  });

  it("derives the payment method from the channel object Kora returns", () => {
    // Shape of a real sandbox card charge: no payment_method, a card object.
    expect(
      mapKoraCharge({ status: "success", amount: "5500.00", amount_paid: "5500.00", card: { card_type: "visa" } })
        .paymentMethod
    ).toBe("card");
    expect(
      mapKoraCharge({ status: "success", payer_bank_account: { bank_name: "WEMA BANK" } }).paymentMethod
    ).toBe("bank_transfer");
    expect(mapKoraCharge({ status: "pending" }).paymentMethod).toBeNull();
  });

  it("removes the customer-paid fee so the order total matches exactly", () => {
    // Real sandbox response for a 5,500 order with merchant_bears_cost: false.
    const v = mapKoraCharge({ status: "success", amount: "5500.00", amount_paid: "5576.86", fee: 76.86 });
    expect(nairaAmountToKobo(v.amountPaidNaira)).toBe(550_000);
  });

  it("still exposes real under- and overpayments after the fee", () => {
    const under = mapKoraCharge({ status: "success", amount: "5500.00", amount_paid: "5000.00", fee: 76.86 });
    expect(nairaAmountToKobo(under.amountPaidNaira)).toBe(492_314);
    const over = mapKoraCharge({ status: "success", amount: "5500.00", amount_paid: "6000.00", fee: 76.86 });
    expect(nairaAmountToKobo(over.amountPaidNaira)).toBe(592_314);
  });

  it("treats a missing amount_paid as zero", () => {
    expect(mapKoraCharge({ status: "failed" }).amountPaidNaira).toBe(0);
  });
});

describe("payment link message", () => {
  it("warns about the fee the customer pays on Kora", () => {
    const text = buildPaymentLinkText(550_000, "CFY-TEST", "https://pay.example", "KORA");
    expect(text).toContain("https://pay.example");
    expect(text).toContain("processing fee is added at checkout");
  });

  it("has no fee line for Monnify, and never names a provider in chat", () => {
    const monnify = buildPaymentLinkText(550_000, "CFY-TEST", "https://pay.example", "MONNIFY");
    const kora = buildPaymentLinkText(550_000, "CFY-TEST", "https://pay.example", "KORA");
    expect(monnify).not.toContain("processing fee");
    expect(monnify + kora).not.toMatch(/Kora|Monnify/);
  });
});

describe("fallbackCustomerEmail", () => {
  it("builds a valid address from the WhatsApp id and a real domain", () => {
    expect(fallbackCustomerEmail("2348000000001", "example.com")).toBe(
      "2348000000001@example.com"
    );
    expect(fallbackCustomerEmail("+234 800", "@Example.com")).toBe("234800@example.com");
  });

  it("refuses missing or .local domains that Kora rejects", () => {
    expect(() => fallbackCustomerEmail("234", undefined)).toThrow(/PAYMENT_FALLBACK_EMAIL_DOMAIN/);
    expect(() => fallbackCustomerEmail("234", "customers.confirmly.local")).toThrow();
  });
});

describe("Kora webhook route rejection paths", () => {
  const original = process.env.KORA_SECRET_KEY;

  beforeAll(() => {
    process.env.KORA_SECRET_KEY = "sk_test_route_secret";
    resetEnvCache();
  });
  afterAll(() => {
    if (original === undefined) delete process.env.KORA_SECRET_KEY;
    else process.env.KORA_SECRET_KEY = original;
    resetEnvCache();
  });

  it("returns 401 for an invalid signature", async () => {
    const { POST } = await import("@/app/api/webhooks/kora/route");
    const body = JSON.stringify({ event: "charge.success", data: { reference: "R-401" } });
    const response = await POST(
      new NextRequest("http://localhost/api/webhooks/kora", {
        method: "POST",
        body,
        headers: { "x-korapay-signature": "deadbeef" },
      })
    );
    expect(response.status).toBe(401);
  });

  it("returns 503 when the secret key is not configured", async () => {
    delete process.env.KORA_SECRET_KEY;
    resetEnvCache();
    try {
      const { POST } = await import("@/app/api/webhooks/kora/route");
      const response = await POST(
        new NextRequest("http://localhost/api/webhooks/kora", {
          method: "POST",
          body: "{}",
        })
      );
      expect(response.status).toBe(503);
    } finally {
      process.env.KORA_SECRET_KEY = "sk_test_route_secret";
      resetEnvCache();
    }
  });
});
