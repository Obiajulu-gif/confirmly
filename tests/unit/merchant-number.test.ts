import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { env, resetEnvCache } from "@/lib/env";
import { helpText } from "@/lib/orders/summary";
import { currentWaCreds, runWithWaCreds, senderIsBound, storeScope } from "@/lib/whatsapp/context";
import { launchCardText } from "@/lib/whatsapp/flow";
import { locationLink, readLocationToken } from "@/lib/whatsapp/locate-link";
import { flowPublicKeyPem } from "@/lib/whatsapp/number-flow";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  resetEnvCache();
});

describe("sender binding", () => {
  it("tells the shared number chosen on purpose from nothing chosen", () => {
    expect(senderIsBound()).toBe(false);
    runWithWaCreds(null, () => {
      expect(senderIsBound()).toBe(true);
      expect(currentWaCreds()).toBeNull();
      expect(storeScope()).toEqual({ active: true });
    });
    runWithWaCreds({ phoneNumberId: "1", accessToken: "t", businessId: "biz" }, () =>
      expect(storeScope()).toEqual({ active: true, businessId: "biz" })
    );
  });
});

describe("location link", () => {
  it("accepts its own signature only", () => {
    process.env.RECEIPT_TOKEN_SECRET = "unit-test-secret-of-enough-length";
    resetEnvCache();
    const token = locationLink("session1")!.split("/locate/")[1]!;
    expect(readLocationToken(token)).toBe("session1");
    expect(readLocationToken(token.replace("session1", "session2"))).toBeNull();
    expect(readLocationToken(`${token}.x`)).toBeNull();
    expect(readLocationToken("session1")).toBeNull();
  });
});

describe("wording", () => {
  it("names the store and never offers other shops on its own number", () => {
    const own = launchCardText({ name: "Ada", welcome: null, ownNumber: true });
    expect(own).toContain("Welcome to *Ada*");
    expect(own).not.toMatch(/Confirmly|other shops/);
    expect(launchCardText({ name: "Ada", welcome: " Hi there ", ownNumber: true })).toBe("Hi there");
    expect(launchCardText({ name: "Ada", ownNumber: false })).toContain("other shops");
    expect(helpText(false)).toContain("*stores*");
    expect(helpText(true)).not.toContain("*stores*");
  });
});

describe("setup", () => {
  it("derives the public key Meta needs from the private key", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "p" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    expect(flowPublicKeyPem(privateKey, "p")).toBe(publicKey);
    expect(createPublicKey(publicKey).asymmetricKeyType).toBe("rsa");
  });

  it("moves a retired AI model to its replacement", () => {
    process.env.NVIDIA_ORDER_MODEL = "nvidia/nemotron-3-nano-30b-a3b";
    resetEnvCache();
    expect(env().NVIDIA_ORDER_MODEL).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
  });
});
