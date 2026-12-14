import { describe, it, expect } from "vitest";
import {
  runWithWaCreds,
  currentWaCreds,
  type WaCreds,
} from "@/lib/whatsapp/context";

const creds: WaCreds = {
  phoneNumberId: "111",
  accessToken: "tok",
  businessId: "biz_1",
  displayNumber: "+2348000000000",
};

describe("WhatsApp sender context", () => {
  it("returns null when nothing is bound (shared-number fallback)", () => {
    expect(currentWaCreds()).toBeNull();
  });

  it("binds creds for the duration of the callback", () => {
    runWithWaCreds(creds, () => {
      expect(currentWaCreds()).toEqual(creds);
    });
    expect(currentWaCreds()).toBeNull();
  });

  it("propagates across awaits", async () => {
    await runWithWaCreds(creds, async () => {
      await Promise.resolve();
      expect(currentWaCreds()?.phoneNumberId).toBe("111");
      await new Promise((r) => setTimeout(r, 1));
      expect(currentWaCreds()?.businessId).toBe("biz_1");
    });
    expect(currentWaCreds()).toBeNull();
  });

  it("isolates concurrent businesses", async () => {
    const a: WaCreds = { phoneNumberId: "A", accessToken: "a" };
    const b: WaCreds = { phoneNumberId: "B", accessToken: "b" };
    const seen: string[] = [];
    await Promise.all([
      runWithWaCreds(a, async () => {
        await new Promise((r) => setTimeout(r, 5));
        seen.push(currentWaCreds()!.phoneNumberId);
      }),
      runWithWaCreds(b, async () => {
        await new Promise((r) => setTimeout(r, 1));
        seen.push(currentWaCreds()!.phoneNumberId);
      }),
    ]);
    expect(seen.sort()).toEqual(["A", "B"]);
  });
});
