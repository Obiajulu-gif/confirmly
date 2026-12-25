import { describe, expect, it } from "vitest";
import {
  KORA_SPLIT_REF,
  accountNameLooksDifferent,
  koraSetupStatus,
} from "@/lib/merchants/kora-status";

describe("Kora account setup helpers", () => {
  it("accepts only split account references", () => {
    expect(KORA_SPLIT_REF.test("KPY-SPA-aB12cd")).toBe(true);
    for (const bad of ["", "KPY-SAS-123456", "KPY-SPA-", "KPY-SPA-12 34", "xKPY-SPA-12345"]) {
      expect(KORA_SPLIT_REF.test(bad)).toBe(false);
    }
  });

  it("treats accounts saved before Kora as waiting", () => {
    expect(koraSetupStatus({ koraStatus: null })).toBe("WAITING");
    expect(koraSetupStatus({ koraStatus: "READY" })).toBe("READY");
  });

  it("flags an account name unrelated to the store or owner", () => {
    expect(accountNameLooksDifferent("ADA OKAFOR", ["Ada Styles", "Ada Okafor"])).toBe(false);
    expect(accountNameLooksDifferent("ADA-STYLES LTD", ["Ada Styles", null])).toBe(false);
    expect(accountNameLooksDifferent("JOHN BELLO LTD", ["Ada Styles Ltd", "Ada Okafor"])).toBe(true);
  });
});
