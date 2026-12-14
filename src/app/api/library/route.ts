import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";
import {
  isCloudSyncConfigured,
  readLibraryFromDrive,
  writeLibraryToDrive,
} from "@/lib/driveSync";
import type { CustomPlaylist } from "@/types/music";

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

  if (!isCloudSyncConfigured()) {
    return NextResponse.json(
      { cloudEnabled: false, library: null },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    const library = await readLibraryFromDrive();
    return NextResponse.json(
      { cloudEnabled: true, library },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to read Drive library.";
    return NextResponse.json(
      { cloudEnabled: true, error: message, library: null },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(request: Request) {
  const unlocked = await isSessionUnlocked();
  if (!unlocked) {
    return NextResponse.json(
      { error: "Locked" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (!isCloudSyncConfigured()) {
    return NextResponse.json(
      { cloudEnabled: false, saved: false },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const body = (await request.json()) as {
      favorites?: string[];
      playlists?: CustomPlaylist[];
    };
    const favorites = Array.isArray(body.favorites)
      ? body.favorites.filter((x): x is string => typeof x === "string")
      : [];
    const playlists = Array.isArray(body.playlists) ? body.playlists : [];

    const saved = await writeLibraryToDrive({ favorites, playlists });
    return NextResponse.json(
      {
        cloudEnabled: true,
        saved: true,
        updatedAt: saved.updatedAt,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to save Drive library.";
    return NextResponse.json(
      { cloudEnabled: true, saved: false, error: message },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
