import { describe, expect, it } from "vitest";
import { readSignupEvent, signupFailure } from "@/lib/whatsapp/signup-events";

const FB = "https://web.facebook.com";
const msg = (event: string, data: Record<string, unknown>) =>
  JSON.stringify({ type: "WA_EMBEDDED_SIGNUP", event, data });

describe("readSignupEvent", () => {
  it("reads the ids from a finished signup", () => {
    expect(
      readSignupEvent(FB, msg("FINISH", { phone_number_id: "1", waba_id: "2" }))
    ).toMatchObject({ event: "FINISH", phoneNumberId: "1", wabaId: "2" });
  });

  it("ignores lookalike origins, other messages and bad JSON", () => {
    const ok = msg("FINISH", { phone_number_id: "1" });
    expect(readSignupEvent("https://evilfacebook.com", ok)).toBeNull();
    expect(readSignupEvent("https://facebook.com.evil.com", ok)).toBeNull();
    expect(readSignupEvent("http://www.facebook.com", ok)).toBeNull();
    expect(readSignupEvent(FB, "cb=123")).toBeNull();
    expect(readSignupEvent(FB, "null")).toBeNull();
    expect(readSignupEvent(FB, { type: "other" })).toBeNull();
  });
});

describe("signupFailure", () => {
  const why = (event: string, data: Record<string, unknown>) =>
    signupFailure(readSignupEvent(FB, msg(event, data)));

  it("shows Meta's own error and code", () => {
    expect(why("ERROR", { error_message: "Number is in use", error_code: 42 })).toBe(
      "Meta could not finish the signup: Number is in use (code 42)"
    );
  });

  it("tells a closed window, a skipped Finish and a missing number apart", () => {
    expect(why("CANCEL", { current_step: "X" })).toContain("closed before");
    expect(why("FINISH", { phone_number_id: "1" })).toContain("click Finish");
    expect(why("FINISH", { waba_id: "2" })).toContain("without a phone number");
    expect(signupFailure(null)).toContain("without giving a reason");
  });
});
