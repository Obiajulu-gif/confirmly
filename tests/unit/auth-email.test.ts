import { describe, it, expect } from "vitest";
import {
  passwordResetEmail,
  emailVerificationEmail,
} from "@/lib/email";
import { googleAuthConfigured } from "@/lib/auth";

const link = "https://app.confirmliy.com/verify-email?token=abc123";
const expiresAt = new Date("2026-12-31T10:00:00Z");

describe("auth emails", () => {
  it("password reset email carries subject + link in html and text", () => {
    const m = passwordResetEmail({ link, expiresAt });
    expect(m.subject).toMatch(/reset/i);
    expect(m.html).toContain(link);
    expect(m.text).toContain(link);
  });

  it("verification email carries subject + link and greets by name", () => {
    const m = emailVerificationEmail({ name: "Ada", link, expiresAt });
    expect(m.subject).toMatch(/confirm/i);
    expect(m.html).toContain(link);
    expect(m.text).toContain("Ada");
  });

  it("googleAuthConfigured returns a boolean", () => {
    expect(typeof googleAuthConfigured()).toBe("boolean");
  });
});
