import { NextResponse } from "next/server";
import {
  createSessionToken,
  getPinLength,
  getSessionCookieOptions,
  isSessionUnlocked,
  SESSION_COOKIE_NAME,
  verifyPin,
} from "@/lib/auth";

export async function GET() {
  const unlocked = await isSessionUnlocked();
  return NextResponse.json({
    unlocked,
    pinLength: getPinLength(),
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { pin?: string };
    const pin = typeof body.pin === "string" ? body.pin : "";

    if (!verifyPin(pin)) {
      return NextResponse.json(
        { unlocked: false, error: "Incorrect PIN. Try again." },
        { status: 401 }
      );
    }

    const token = createSessionToken();
    const res = NextResponse.json({ unlocked: true });
    res.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
    return res;
  } catch {
    return NextResponse.json(
      { unlocked: false, error: "Invalid request payload." },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({ unlocked: false });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    ...getSessionCookieOptions(),
    maxAge: 0,
  });
  return res;
}
