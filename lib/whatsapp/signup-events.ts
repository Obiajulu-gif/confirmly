/**
 * What Meta's Embedded Signup window tells our page, in words a merchant can
 * act on. Browser-safe: no server imports.
 */

/**
 * Shows the "Connect it" link at the end of sign-up. Meta approved the app on
 * 25 December 2026 and the first real merchant number connected the day after.
 */
export const CONNECT_OPEN_TO_ALL = true;

export interface SignupEvent {
  event?: string;
  phoneNumberId?: string;
  wabaId?: string;
  errorMessage?: string;
  errorCode?: string;
}

/** Reads a window message; null unless it is a signup event sent by Facebook. */
export function readSignupEvent(origin: string, raw: unknown): SignupEvent | null {
  if (!/^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(origin)) return null;
  let msg: unknown = raw;
  if (typeof raw === "string") {
    try {
      msg = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const m = msg as {
    type?: string;
    event?: string;
    data?: Record<string, unknown>;
  } | null;
  if (m?.type !== "WA_EMBEDDED_SIGNUP") return null;
  const text = (key: string) => {
    const v = m.data?.[key];
    return typeof v === "string" || typeof v === "number" ? String(v) : undefined;
  };
  return {
    event: m.event,
    phoneNumberId: text("phone_number_id"),
    wabaId: text("waba_id"),
    errorMessage: text("error_message"),
    errorCode: text("error_code"),
  };
}

/** Why signup did not finish. */
export function signupFailure(last: SignupEvent | null): string {
  if (last?.errorMessage) {
    const code = last.errorCode ? ` (code ${last.errorCode})` : "";
    return `Meta could not finish the signup: ${last.errorMessage}${code}`;
  }
  if (last?.event === "CANCEL") {
    return "The Meta window was closed before signup finished. Try again and continue until you click Finish.";
  }
  if (last?.event?.startsWith("FINISH")) {
    return last.phoneNumberId
      ? "Almost done. Try again and click Finish on the last screen instead of closing the window."
      : "Signup finished without a phone number. Try again and add a number.";
  }
  return "Meta closed the signup without giving a reason. Try again, and keep the window open until you click Finish.";
}
