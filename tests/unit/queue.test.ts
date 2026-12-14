import { describe, it, expect } from "vitest";
import { enqueueToWorker } from "@/lib/queue";

describe("queue fallback", () => {
  it("returns false when QStash is not configured (caller falls back to defer)", async () => {
    // Test env sets no QSTASH_TOKEN -> enqueue must decline, never throw.
    await expect(
      enqueueToWorker("/api/whatsapp/process", "{}")
    ).resolves.toBe(false);
  });
});
