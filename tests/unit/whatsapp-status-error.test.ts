import { describe, it, expect } from "vitest";
import { parseWebhookPayload, waWebhookSchema } from "@/lib/whatsapp/types";

/** A failed delivery status carries Meta's reason (e.g. 24h window closed). */
function failedStatusPayload(errors?: unknown) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "PNID" },
              statuses: [
                {
                  id: "wamid.ABC",
                  status: "failed",
                  timestamp: "1700000000",
                  recipient_id: "2347000000000",
                  ...(errors ? { errors } : {}),
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

describe("parseWebhookPayload status errors", () => {
  it("surfaces Meta's failure title + message", () => {
    const payload = waWebhookSchema.parse(
      failedStatusPayload([
        {
          code: 131047,
          title: "Re-engagement message",
          message: "More than 24 hours since the customer last replied.",
        },
      ])
    );
    const parsed = parseWebhookPayload(payload);
    expect(parsed.statuses[0]!.status).toBe("failed");
    expect(parsed.statuses[0]!.error).toBe(
      "Re-engagement message — More than 24 hours since the customer last replied."
    );
  });

  it("leaves error null when Meta sends no error detail", () => {
    const payload = waWebhookSchema.parse(failedStatusPayload());
    const parsed = parseWebhookPayload(payload);
    expect(parsed.statuses[0]!.error).toBeNull();
  });
});
