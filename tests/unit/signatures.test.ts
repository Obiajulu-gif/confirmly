import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { verifyMetaSignature } from "@/lib/whatsapp/signature";

describe("Meta X-Hub-Signature-256", () => {
  const secret = "test-app-secret";
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  const good = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

  it("accepts a valid signature", () => {
    expect(verifyMetaSignature(body, good, secret)).toBe(true);
  });
  it("rejects a tampered body", () => {
    expect(verifyMetaSignature(body + " ", good, secret)).toBe(false);
  });
  it("rejects a wrong secret", () => {
    expect(verifyMetaSignature(body, good, "other-secret")).toBe(false);
  });
  it("rejects missing/malformed headers", () => {
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha1=abc", secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=zzzz", secret)).toBe(false);
  });
});
