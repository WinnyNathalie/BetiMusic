import { NextResponse } from "next/server";
import {
  checkPinRateLimit,
  clearPinRateLimit,
  createSessionToken,
  getClientKeyFromRequest,
  getPinLength,
  getSessionCookieOptions,
  isSessionUnlocked,
  recordFailedPinAttempt,
  SESSION_COOKIE_NAME,
  validateAuthConfig,
  verifyPin,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

export async function GET() {
  const config = validateAuthConfig();
  if (!config.valid) {
    return NextResponse.json(
      {
        unlocked: false,
        pinLength: 6,
        misconfigured: true,
        error: config.reason || "Server authentication is not properly configured.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const unlocked = await isSessionUnlocked();
  return NextResponse.json(
    {
      unlocked,
      pinLength: getPinLength(),
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function POST(request: Request) {
  const config = validateAuthConfig();
  if (!config.valid) {
    return NextResponse.json(
      {
        unlocked: false,
        error: config.reason || "Server authentication is not properly configured.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const clientKey = getClientKeyFromRequest(request);
  const limit = checkPinRateLimit(clientKey);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        unlocked: false,
        error: `Too many failed attempts. Try again in ${Math.ceil(
          limit.retryAfterSec / 60
        )} minute(s).`,
        retryAfterSec: limit.retryAfterSec,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(limit.retryAfterSec),
        },
      }
    );
  }

  try {
    const body = (await request.json()) as { pin?: string };
    const pin = typeof body.pin === "string" ? body.pin : "";

    if (!verifyPin(pin)) {
      const outcome = recordFailedPinAttempt(clientKey);
      if (outcome.locked) {
        return NextResponse.json(
          {
            unlocked: false,
            error: "Too many failed attempts. Please wait before trying again.",
            retryAfterSec: outcome.retryAfterSec,
          },
          {
            status: 429,
            headers: {
              ...NO_STORE_HEADERS,
              "Retry-After": String(outcome.retryAfterSec),
            },
          }
        );
      }

      return NextResponse.json(
        {
          unlocked: false,
          pinLength: getPinLength(),
          error: "Incorrect PIN. Try again.",
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    clearPinRateLimit(clientKey);
    const token = createSessionToken();
    const res = NextResponse.json({ unlocked: true }, { headers: NO_STORE_HEADERS });
    res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
    return res;
  } catch {
    return NextResponse.json(
      { unlocked: false, error: "Invalid request payload." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ unlocked: false }, { headers: NO_STORE_HEADERS });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    ...getSessionCookieOptions(),
    maxAge: 0,
  });
  return res;
}
