import { describe, expect, it } from "vitest";
import { checkWebhookTarget, isBlockedAddress } from "./target.js";

describe("isBlockedAddress", () => {
  it("blocks loopback, private, link-local, and unspecified addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });
  it("allows public addresses", () => {
    for (const ip of ["93.184.216.34", "1.1.1.1", "2606:4700::1111", "172.32.0.1"]) {
      expect(isBlockedAddress(ip), ip).toBe(false);
    }
  });
});

describe("checkWebhookTarget", () => {
  const resolve = (map: Record<string, string[]>) => async (h: string) => map[h] ?? [];
  it("rejects non-http schemes and local hosts", async () => {
    expect((await checkWebhookTarget("file:///etc/passwd", { allowPrivate: false })).ok).toBe(false);
    expect((await checkWebhookTarget("http://127.0.0.1:44471/api/config", { allowPrivate: false })).ok).toBe(false);
    expect((await checkWebhookTarget("http://[::1]/", { allowPrivate: false })).ok).toBe(false);
    expect((await checkWebhookTarget("http://intranet/", { allowPrivate: false, resolve: resolve({ intranet: ["10.0.0.5"] }) })).ok).toBe(false);
  });
  it("accepts public hosts and honours the private opt-in", async () => {
    expect((await checkWebhookTarget("https://hook.example/x", { allowPrivate: false, resolve: resolve({ "hook.example": ["93.184.216.34"] }) })).ok).toBe(true);
    expect((await checkWebhookTarget("http://127.0.0.1:5678/webhook", { allowPrivate: true })).ok).toBe(true);
  });
});
