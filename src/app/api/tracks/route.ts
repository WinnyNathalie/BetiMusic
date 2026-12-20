import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";
import { fetchDriveAudioTracksWithMeta, isDriveConfigured } from "@/lib/drive";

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
        truncated: false,
        syncedAt: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { tracks, truncated } = await fetchDriveAudioTracksWithMeta();
    return NextResponse.json(
      {
        configured: true,
        tracks,
        truncated,
        syncedAt: new Date().toISOString(),
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      {
        configured: true,
        error: "Failed to load Google Drive files. Check API configuration and network.",
        tracks: [],
        truncated: false,
      },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
