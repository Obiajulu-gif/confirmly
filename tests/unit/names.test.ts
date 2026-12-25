import { describe, expect, it } from "vitest";
import { splitName } from "@/lib/merchants/names";

describe("splitName", () => {
  it.each([
    ["Ada Obi", "Ada", "Obi"],
    ["  Ada   Ngozi  Obi ", "Ada", "Obi"],
    ["Ada", "Ada", ""],
    ["", "", ""],
  ])("splits %j", (full, firstName, lastName) => {
    expect(splitName(full)).toEqual({ firstName, lastName });
  });
});
