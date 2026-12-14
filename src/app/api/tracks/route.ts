import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";
import { fetchDriveAudioTracks, isDriveConfigured } from "@/lib/drive";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

export async function GET() {
  const unlocked = await isSessionUnlocked();
  if (!unlocked) {
    return NextResponse.json(
      { error: "Locked" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!isDriveConfigured()) {
    return NextResponse.json(
      {
        configured: false,
        tracks: [],
        syncedAt: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    const tracks = await fetchDriveAudioTracks();
    return NextResponse.json(
      {
        configured: true,
        tracks,
        syncedAt: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load Google Drive files.";
    return NextResponse.json(
      { configured: true, error: message, tracks: [] },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
