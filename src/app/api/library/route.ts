import { NextResponse } from "next/server";
import type {
  FocusProfile,
  ListeningEvent,
  MetadataOverride,
  PlaybackCheckpoint,
} from "@/data/schemas/v2";
import { isSessionUnlocked } from "@/lib/auth";
import {
  isCloudSyncConfigured,
  readLibraryStatusFromDrive,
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
      { cloudEnabled: false, status: "not_configured", library: null },
      { headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await readLibraryStatusFromDrive();
    if (result.status === "corrupt") {
      return NextResponse.json(
        {
          cloudEnabled: true,
          status: "corrupt",
          library: null,
          error: result.error,
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        cloudEnabled: true,
        status: result.status,
        library: result.library,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      {
        cloudEnabled: true,
        status: "error",
        error: "Could not reach Google Drive sync service.",
        library: null,
      },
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
      expectedRevision?: number;
      force?: boolean;
      favorites?: string[];
      favoriteTombstones?: Record<string, string>;
      playlists?: CustomPlaylist[];
      playlistTombstones?: Record<string, string>;
      metadataOverrides?: MetadataOverride[];
      focusProfiles?: FocusProfile[];
      lastCheckpoint?: PlaybackCheckpoint | null;
      listeningEvents?: ListeningEvent[];
    };

    const favorites = Array.isArray(body.favorites)
      ? body.favorites.filter((x): x is string => typeof x === "string")
      : [];
    const playlists = Array.isArray(body.playlists) ? body.playlists : [];

    const result = await writeLibraryToDrive({
      expectedRevision:
        typeof body.expectedRevision === "number"
          ? body.expectedRevision
          : undefined,
      force: Boolean(body.force),
      favorites,
      favoriteTombstones: body.favoriteTombstones,
      playlists,
      playlistTombstones: body.playlistTombstones,
      metadataOverrides: body.metadataOverrides,
      focusProfiles: body.focusProfiles,
      lastCheckpoint: body.lastCheckpoint ?? null,
      listeningEvents: body.listeningEvents,
    });

    if (!result.ok) {
      if (result.conflict) {
        return NextResponse.json(
          {
            cloudEnabled: true,
            saved: false,
            conflict: true,
            remoteLibrary: result.remoteLibrary,
          },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        {
          cloudEnabled: true,
          saved: false,
          error: result.error,
        },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        cloudEnabled: true,
        saved: true,
        revision: result.library.revision,
        updatedAt: result.library.updatedAt,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      {
        cloudEnabled: true,
        saved: false,
        error: "Could not save cloud library.",
      },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
