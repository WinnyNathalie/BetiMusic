import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

interface MusicBrainzRecording {
  id: string;
  title?: string;
  score?: number;
  "artist-credit"?: Array<{ name?: string; artist?: { name?: string } }>;
  releases?: Array<{ title?: string; date?: string }>;
}

export async function GET(request: Request) {
  const unlocked = await isSessionUnlocked();
  if (!unlocked) {
    return NextResponse.json(
      { error: "Locked" },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { searchParams } = new URL(request.url);
  const title = (searchParams.get("title") || "").trim().slice(0, 140);
  const artist = (searchParams.get("artist") || "").trim().slice(0, 120);

  if (!title) {
    return NextResponse.json(
      { error: "Track title is required." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const escapedTitle = title.replace(/"/g, '\\"');
  const escapedArtist = artist.replace(/"/g, '\\"');
  const query = escapedArtist
    ? `recording:"${escapedTitle}" AND artist:"${escapedArtist}"`
    : `recording:"${escapedTitle}"`;

  const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(
    query
  )}&fmt=json&limit=6`;

  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "BetiMusic/2.0 (personal-library-metadata-lookup)",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: "Metadata lookup provider temporarily unavailable." },
        { status: 502, headers: NO_STORE_HEADERS }
      );
    }

    const data = (await res.json()) as { recordings?: MusicBrainzRecording[] };
    const recordings = Array.isArray(data.recordings) ? data.recordings : [];

    const candidates = recordings.map((rec) => {
      const score = typeof rec.score === "number" ? Math.round(rec.score) : 0;
      const creditArtist = rec["artist-credit"]
        ?.map((ac) => ac.name || ac.artist?.name || "")
        .filter(Boolean)
        .join(", ");
      const firstRelease = rec.releases?.[0];
      const yearMatch = firstRelease?.date?.match(/^(\d{4})/);
      const year = yearMatch ? Number(yearMatch[1]) : undefined;

      return {
        id: rec.id,
        title: rec.title?.trim() || title,
        artist: creditArtist || artist || "Unknown Artist",
        album: firstRelease?.title?.trim() || undefined,
        year:
          year && year >= 1900 && year <= 2100 ? year : undefined,
        score,
        confidence:
          score >= 85 ? "high" : score >= 60 ? "medium" : "low",
      };
    });

    return NextResponse.json(
      { candidates },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { error: "Metadata lookup timed out or could not be reached." },
      { status: 504, headers: NO_STORE_HEADERS }
    );
  }
}
