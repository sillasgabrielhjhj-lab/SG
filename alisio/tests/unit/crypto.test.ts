import { beforeAll, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  process.env.DATABASE_URL ??= "postgresql://x/y";
  process.env.AUTH_SECRET ??= "unit-test-secret-unit-test-secret-1234";
  process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
  vi.resetModules();
});

describe("criptografia AES-256-GCM", () => {
  it("cifra/decifra e detecta adulteração", async () => {
    const { encrypt, decrypt, last4 } = await import("@/server/crypto");
    const enc = encrypt("AB123456");
    expect(enc).not.toContain("AB123456");
    expect(decrypt(enc)).toBe("AB123456");
    expect(encrypt("x")).not.toBe(encrypt("x"));
    const parts = enc.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
    expect(last4("529.982.247-25")).toBe("4725");
  });
});
