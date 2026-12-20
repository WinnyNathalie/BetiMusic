import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkPinRateLimit,
  clearPinRateLimit,
  createSessionToken,
  recordFailedPinAttempt,
  resetAllPinRateLimitsForTest,
  validateAuthConfig,
  verifyPin,
  verifySessionToken,
} from "@/lib/auth";

const ORIGINAL_ENV = {
  NODE_ENV: process.env.NODE_ENV,
  PLAYER_PIN: process.env.PLAYER_PIN,
  PIN_SESSION_SECRET: process.env.PIN_SESSION_SECRET,
};

function setAuthEnv(next: {
  NODE_ENV?: string;
  PLAYER_PIN?: string;
  PIN_SESSION_SECRET?: string;
}) {
  const env = process.env as Record<string, string | undefined>;
  if (next.NODE_ENV === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = next.NODE_ENV;
  if (next.PLAYER_PIN === undefined) delete env.PLAYER_PIN;
  else env.PLAYER_PIN = next.PLAYER_PIN;
  if (next.PIN_SESSION_SECRET === undefined) delete env.PIN_SESSION_SECRET;
  else env.PIN_SESSION_SECRET = next.PIN_SESSION_SECRET;
}

describe("Auth configuration & session hardening (NFR-06)", () => {
  beforeEach(() => {
    resetAllPinRateLimitsForTest();
  });

  afterEach(() => {
    setAuthEnv(ORIGINAL_ENV);
  });

  it("fails closed in production when PIN or secret is missing, default, or weak", () => {
    setAuthEnv({ NODE_ENV: "production" });
    expect(validateAuthConfig().valid).toBe(false);

    setAuthEnv({
      NODE_ENV: "production",
      PLAYER_PIN: "1234",
      PIN_SESSION_SECRET: "a-very-strong-independent-random-secret-key-9876543210",
    });
    expect(validateAuthConfig().valid).toBe(false);

    setAuthEnv({
      NODE_ENV: "production",
      PLAYER_PIN: "112331",
      PIN_SESSION_SECRET: "short-secret",
    });
    expect(validateAuthConfig().valid).toBe(false);

    setAuthEnv({
      NODE_ENV: "production",
      PLAYER_PIN: "112331",
      PIN_SESSION_SECRET: "change_this_to_a_long_random_secret_string",
    });
    expect(validateAuthConfig().valid).toBe(false);

    setAuthEnv({
      NODE_ENV: "production",
      PLAYER_PIN: "112331",
      PIN_SESSION_SECRET: "a-very-strong-independent-random-secret-key-9876543210",
    });
    expect(validateAuthConfig().valid).toBe(true);
  });

  it("verifies numeric PINs in constant time and rejects invalid/wrong PINs", () => {
    setAuthEnv({
      NODE_ENV: "production",
      PLAYER_PIN: "112331",
      PIN_SESSION_SECRET: "a-very-strong-independent-random-secret-key-9876543210",
    });
    expect(verifyPin("112331")).toBe(true);
    expect(verifyPin(" 112331 ")).toBe(true);
    expect(verifyPin("000000")).toBe(false);
    expect(verifyPin("11233")).toBe(false);
    expect(verifyPin("abcdef")).toBe(false);
  });

  it("creates and verifies signed session tokens and rejects expired or tampered tokens", () => {
    setAuthEnv({
      NODE_ENV: "production",
      PLAYER_PIN: "112331",
      PIN_SESSION_SECRET: "a-very-strong-independent-random-secret-key-9876543210",
    });
    const now = 1_700_000_000_000;
    const token = createSessionToken(now);
    expect(verifySessionToken(token, now + 60_000)).toBe(true);

    // Expired after 14 days
    const after15Days = now + 15 * 24 * 60 * 60 * 1000;
    expect(verifySessionToken(token, after15Days)).toBe(false);

    // Tampered payload
    const parts = token.split(".");
    const tampered = `${parts[0]}.${Number(parts[1]) + 100}.${parts[2]}`;
    expect(verifySessionToken(tampered, now + 1000)).toBe(false);

    // Tampered signature
    const badSig = `${parts[0]}.${parts[1]}.${"0".repeat(64)}`;
    expect(verifySessionToken(badSig, now + 1000)).toBe(false);
  });

  it("enforces bounded server-side PIN rate limiting and recovers after window or clear", () => {
    const t0 = 1_700_000_000_000;
    const ip = "203.0.113.10";

    for (let i = 0; i < 4; i += 1) {
      expect(checkPinRateLimit(ip, t0 + i * 1000).allowed).toBe(true);
      expect(recordFailedPinAttempt(ip, t0 + i * 1000).locked).toBe(false);
    }

    // 5th failed attempt locks the client
    const fifth = recordFailedPinAttempt(ip, t0 + 5000);
    expect(fifth.locked).toBe(true);
    expect(fifth.retryAfterSec).toBeGreaterThan(0);

    const blockedCheck = checkPinRateLimit(ip, t0 + 10_000);
    expect(blockedCheck.allowed).toBe(false);

    // After 15 minutes + 1s, allowed again
    expect(checkPinRateLimit(ip, t0 + 15 * 60 * 1000 + 6000).allowed).toBe(true);

    // Explicit clear resets immediately
    recordFailedPinAttempt(ip, t0 + 1000);
    clearPinRateLimit(ip);
    expect(checkPinRateLimit(ip, t0 + 2000).remainingAttempts).toBe(5);
  });
});
