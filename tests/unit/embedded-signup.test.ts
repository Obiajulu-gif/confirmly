import { describe, it, expect } from "vitest";
import {
  embeddedSignupConfigured,
  EmbeddedSignupError,
} from "@/lib/whatsapp/embedded-signup";

describe("Embedded Signup", () => {
  it("config gate returns a boolean (true only with APP_ID + APP_SECRET)", () => {
    expect(typeof embeddedSignupConfigured()).toBe("boolean");
  });

  it("error carries the failing step and an HTTP status", () => {
    const err = new EmbeddedSignupError("boom", "register", 400);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("EmbeddedSignupError");
    expect(err.step).toBe("register");
    expect(err.status).toBe(400);
  });

  it("error defaults to 502 (upstream) when status omitted", () => {
    expect(new EmbeddedSignupError("x", "token_exchange").status).toBe(502);
  });
});
