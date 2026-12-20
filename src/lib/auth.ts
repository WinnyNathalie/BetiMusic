import crypto from "crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE_NAME = "tide_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days
const PIN_REGEX = /^\d{4,8}$/;
const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER_SECRET_PATTERNS = [
  /^change_this/i,
  /^your_/i,
  /^replace_/i,
  /^example/i,
  /^secret$/i,
];

// Bounded per-IP sliding-window PIN rate limiter
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 5;
const MAX_TRACKED_CLIENTS = 2000;

interface RateLimitEntry {
  failures: number[];
  lockedUntil: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

const globalForDevSecret = globalThis as typeof globalThis & {
  __betiDevSessionSecret?: string;
};

export interface AuthConfigStatus {
  valid: boolean;
  reason?: string;
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === "production";
}

function getRawPin(): string {
  return (process.env.PLAYER_PIN || "").trim();
}

function getRawSecret(): string {
  return (process.env.PIN_SESSION_SECRET || "").trim();
}

function isPlaceholderSecret(secret: string): boolean {
  return PLACEHOLDER_SECRET_PATTERNS.some((re) => re.test(secret));
}

export function validateAuthConfig(): AuthConfigStatus {
  const rawPin = getRawPin();
  const rawSecret = getRawSecret();

  if (isProductionEnv()) {
    if (!rawPin || !PIN_REGEX.test(rawPin)) {
      return {
        valid: false,
        reason: "PLAYER_PIN must be configured as a 4-to-8 digit PIN in production.",
      };
    }
    if (rawPin === "1234") {
      return {
        valid: false,
        reason: "Default weak PLAYER_PIN (1234) is not allowed in production.",
      };
    }
    if (
      !rawSecret ||
      rawSecret.length < MIN_SECRET_LENGTH ||
      rawSecret === rawPin ||
      isPlaceholderSecret(rawSecret)
    ) {
      return {
        valid: false,
        reason:
          "PIN_SESSION_SECRET must be an independent random string of at least 32 characters in production.",
      };
    }
    return { valid: true };
  }

  // Non-production (development / test)
  if (rawPin && !PIN_REGEX.test(rawPin)) {
    return {
      valid: false,
      reason: "PLAYER_PIN must be 4 to 8 numeric digits.",
    };
  }
  return { valid: true };
}

function getConfiguredPin(): string | null {
  const raw = getRawPin();
  if (raw) {
    return PIN_REGEX.test(raw) ? raw : null;
  }
  return isProductionEnv() ? null : "1234";
}

function getSecret(): string | null {
  const raw = getRawSecret();
  if (isProductionEnv()) {
    const status = validateAuthConfig();
    return status.valid ? raw : null;
  }
  if (raw.length >= MIN_SECRET_LENGTH && !isPlaceholderSecret(raw)) {
    return raw;
  }
  if (!globalForDevSecret.__betiDevSessionSecret) {
    globalForDevSecret.__betiDevSessionSecret = crypto
      .randomBytes(32)
      .toString("hex");
  }
  return globalForDevSecret.__betiDevSessionSecret;
}

export function getPinLength(): number {
  const pin = getConfiguredPin();
  if (!pin) return 6;
  return Math.min(Math.max(pin.length, 4), 8);
}

export function verifyPin(input: string): boolean {
  const status = validateAuthConfig();
  if (!status.valid) return false;
  const configured = getConfiguredPin();
  if (!configured) return false;

  const expected = Buffer.from(configured, "utf8");
  const actual = Buffer.from(input.trim(), "utf8");
  if (expected.length !== actual.length) {
    return false;
  }
  return crypto.timingSafeEqual(expected, actual);
}

export function createSessionToken(nowMs: number = Date.now()): string {
  const secret = getSecret();
  if (!secret) {
    throw new Error("Auth configuration is invalid; cannot issue session token.");
  }
  const expiresAt = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = `unlocked.${expiresAt}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!token) return false;
  if (!validateAuthConfig().valid) return false;
  const secret = getSecret();
  if (!secret) return false;

  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [prefix, expStr, sig] = parts;
  if (prefix !== "unlocked" || !/^\d+$/.test(expStr)) return false;

  const expiresAt = Number(expStr);
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(expiresAt) || expiresAt < nowSec) {
    return false;
  }
  // Reject tokens claiming unrealistically far-future expiration
  if (expiresAt > nowSec + SESSION_TTL_SECONDS + 300) {
    return false;
  }

  const payload = `${prefix}.${expStr}`;
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function isSessionUnlocked(): Promise<boolean> {
  if (!validateAuthConfig().valid) return false;
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProductionEnv(),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}

export function getClientKeyFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "local";
}

function pruneRateLimitStore(nowMs: number) {
  if (rateLimitStore.size < MAX_TRACKED_CLIENTS) return;
  for (const [key, entry] of rateLimitStore.entries()) {
    const activeFailures = entry.failures.filter((t) => nowMs - t < RATE_WINDOW_MS);
    if (activeFailures.length === 0 && entry.lockedUntil <= nowMs) {
      rateLimitStore.delete(key);
    }
  }
  if (rateLimitStore.size >= MAX_TRACKED_CLIENTS) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey) rateLimitStore.delete(oldestKey);
  }
}

export function checkPinRateLimit(
  clientKey: string,
  nowMs: number = Date.now()
): { allowed: boolean; retryAfterSec: number; remainingAttempts: number } {
  const entry = rateLimitStore.get(clientKey);
  if (!entry) {
    return { allowed: true, retryAfterSec: 0, remainingAttempts: MAX_FAILED_ATTEMPTS };
  }

  if (entry.lockedUntil > nowMs) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - nowMs) / 1000)),
      remainingAttempts: 0,
    };
  }

  entry.failures = entry.failures.filter((t) => nowMs - t < RATE_WINDOW_MS);
  if (entry.failures.length === 0) {
    rateLimitStore.delete(clientKey);
    return { allowed: true, retryAfterSec: 0, remainingAttempts: MAX_FAILED_ATTEMPTS };
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - entry.failures.length),
  };
}

export function recordFailedPinAttempt(
  clientKey: string,
  nowMs: number = Date.now()
): { locked: boolean; retryAfterSec: number; remainingAttempts: number } {
  pruneRateLimitStore(nowMs);
  const existing = rateLimitStore.get(clientKey) || { failures: [], lockedUntil: 0 };
  existing.failures = existing.failures.filter((t) => nowMs - t < RATE_WINDOW_MS);
  existing.failures.push(nowMs);

  if (existing.failures.length >= MAX_FAILED_ATTEMPTS) {
    existing.lockedUntil = nowMs + LOCKOUT_MS;
    rateLimitStore.set(clientKey, existing);
    return {
      locked: true,
      retryAfterSec: Math.ceil(LOCKOUT_MS / 1000),
      remainingAttempts: 0,
    };
  }

  rateLimitStore.set(clientKey, existing);
  return {
    locked: false,
    retryAfterSec: 0,
    remainingAttempts: MAX_FAILED_ATTEMPTS - existing.failures.length,
  };
}

export function clearPinRateLimit(clientKey: string): void {
  rateLimitStore.delete(clientKey);
}

export function resetAllPinRateLimitsForTest(): void {
  rateLimitStore.clear();
}
