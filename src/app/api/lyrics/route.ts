import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

interface LrcLibItem {
  id: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

function cleanMusicQuery(raw: string): string {
  return raw
    .replace(/\([^)]*(official|video|audio|lyric|live|cover|mv|hd|hq|remaster|feat|ft\.)[^)]*\)/gi, " ")
    .replace(/\[[^\]]*(official|video|audio|lyric|live|cover|mv|hd|hq|remaster)[^\]]*\]/gi, " ")
    .replace(/\b(official\s+(music\s+)?video|official\s+audio|lyric\s+video|lirik|full\s+album)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function queryLrcLib(params: URLSearchParams): Promise<LrcLibItem[]> {
  const res = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
    headers: {
      "User-Agent": "BetiMusic/1.0 (https://beti-music.vercel.app)",
      Accept: "application/json",
    },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as LrcLibItem[]) : [];
}

function pickBestMatch(items: LrcLibItem[]): LrcLibItem | null {
  const withLyrics = items.filter(
    (item) =>
      (typeof item.syncedLyrics === "string" && item.syncedLyrics.trim().length > 0) ||
      (typeof item.plainLyrics === "string" && item.plainLyrics.trim().length > 0)
  );
  if (withLyrics.length === 0) return null;

  const synced = withLyrics.find(
    (item) => typeof item.syncedLyrics === "string" && item.syncedLyrics.trim().length > 0
  );
  return synced || withLyrics[0];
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
  const rawTitle = (searchParams.get("title") || "").trim();
  const rawArtist = (searchParams.get("artist") || "").trim();
  const manualQuery = (searchParams.get("q") || "").trim();

  if (!rawTitle && !manualQuery) {
    return NextResponse.json(
      { found: false, error: "Missing title or query." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    let best: LrcLibItem | null = null;

    if (manualQuery) {
      const items = await queryLrcLib(new URLSearchParams({ q: manualQuery }));
      best = pickBestMatch(items);
    } else {
      const cleanTitle = cleanMusicQuery(rawTitle);
      const cleanArtist =
        rawArtist.toLowerCase() === "google drive" || rawArtist.toLowerCase() === "cover"
          ? ""
          : cleanMusicQuery(rawArtist);

      // 1. Try track + artist
      if (cleanTitle && cleanArtist) {
        const items = await queryLrcLib(
          new URLSearchParams({
            track_name: cleanTitle,
            artist_name: cleanArtist,
          })
        );
        best = pickBestMatch(items);
      }

      // 2. Fallback to combined free-text search
      if (!best && cleanTitle) {
        const combined = cleanArtist ? `${cleanArtist} ${cleanTitle}` : cleanTitle;
        const items = await queryLrcLib(new URLSearchParams({ q: combined }));
        best = pickBestMatch(items);
      }

      // 3. Fallback to title only (handles Drive files named with swapped artist/cover tags)
      if (!best && cleanTitle && cleanArtist) {
        const items = await queryLrcLib(new URLSearchParams({ q: cleanTitle }));
        best = pickBestMatch(items);
      }

      // 4. Fallback to artist text as title (some Drive MP3s use "Title - Artist.mp3")
      if (!best && cleanArtist && cleanArtist.length >= 3) {
        const items = await queryLrcLib(new URLSearchParams({ q: cleanArtist }));
        best = pickBestMatch(items);
      }
    }

    if (!best) {
      return NextResponse.json({ found: false }, { headers: NO_STORE_HEADERS });
    }

    return NextResponse.json(
      {
        found: true,
        trackName: best.trackName || rawTitle,
        artistName: best.artistName || rawArtist,
        syncedLyrics: best.syncedLyrics || null,
        plainLyrics: best.plainLyrics || null,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      { found: false, error: "Could not reach lyrics service." },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
