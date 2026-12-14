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

export interface LyricsCandidate {
  id: number;
  trackName: string;
  artistName: string;
  duration: number | null;
  syncedLyrics: string | null;
  plainLyrics: string | null;
}

function cleanMusicQuery(raw: string): string {
  return raw
    .replace(
      /\([^)]*(official|video|audio|lyric|live|cover|mv|hd|hq|remaster|feat|ft\.)[^)]*\)/gi,
      " "
    )
    .replace(
      /\[[^\]]*(official|video|audio|lyric|live|cover|mv|hd|hq|remaster)[^\]]*\]/gi,
      " "
    )
    .replace(
      /\b(official\s+(music\s+)?video|official\s+audio|lyric\s+video|lirik|full\s+album)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function tokenOverlapRatio(target: string, candidate: string): number {
  const tTokens = tokenize(target);
  if (tTokens.length === 0) return 0;
  const cSet = new Set(tokenize(candidate));
  let hits = 0;
  for (const w of tTokens) {
    if (cSet.has(w)) hits += 1;
  }
  return hits / tTokens.length;
}

function hasUsableSyncedLyrics(lrc: string | null | undefined): boolean {
  if (!lrc) return false;
  const matches = lrc.match(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g);
  return Boolean(matches && matches.length >= 3);
}

async function queryLrcLib(params: URLSearchParams): Promise<LrcLibItem[]> {
  try {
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
  } catch {
    return [];
  }
}

function rankCandidates(
  items: LrcLibItem[],
  cleanTitle: string,
  cleanArtist: string,
  targetDuration: number
): LyricsCandidate[] {
  // Deduplicate by lrclib id
  const byId = new Map<number, LrcLibItem>();
  for (const item of items) {
    if (!item || typeof item.id !== "number") continue;
    const hasSynced = hasUsableSyncedLyrics(item.syncedLyrics);
    const hasPlain =
      typeof item.plainLyrics === "string" && item.plainLyrics.trim().length > 0;
    if (!hasSynced && !hasPlain) continue;
    // Skip obviously corrupt ultra-short snippets when actual song is > 30s
    if (targetDuration > 30 && typeof item.duration === "number" && item.duration < 20) {
      continue;
    }
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }

  const scored = Array.from(byId.values()).map((item) => {
    const tName = item.trackName || "";
    const aName = item.artistName || "";
    const combinedText = `${tName} ${aName}`;

    let score = 0;

    if (cleanTitle) {
      score += tokenOverlapRatio(cleanTitle, tName) * 40;
      score += tokenOverlapRatio(cleanTitle, combinedText) * 15;
    }
    if (cleanArtist) {
      score += tokenOverlapRatio(cleanArtist, aName) * 25;
      score += tokenOverlapRatio(cleanArtist, combinedText) * 10;
    }

    const usableSynced = hasUsableSyncedLyrics(item.syncedLyrics);
    if (usableSynced) {
      score += 22;
    }

    if (targetDuration > 0 && typeof item.duration === "number" && item.duration > 0) {
      const diff = Math.abs(item.duration - targetDuration);
      if (diff <= 1.5) score += 90;
      else if (diff <= 3.5) score += 70;
      else if (diff <= 7) score += 45;
      else if (diff <= 14) score += 20;
      else if (diff > 35) score -= 50;
      else if (diff > 20) score -= 25;
    }

    return { item, score, usableSynced };
  });

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate entries with identical lyrics body + duration so version switcher shows distinct timings
  const seenSignatures = new Set<string>();
  const top: LyricsCandidate[] = [];

  for (const entry of scored) {
    const durRounded =
      typeof entry.item.duration === "number" ? Math.round(entry.item.duration) : null;
    const bodySig = (entry.item.syncedLyrics || entry.item.plainLyrics || "")
      .trim()
      .slice(0, 120);
    const sig = `${durRounded ?? "x"}|${bodySig}`;
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);

    top.push({
      id: entry.item.id,
      trackName: entry.item.trackName || cleanTitle || "Unknown",
      artistName: entry.item.artistName || cleanArtist || "",
      duration: durRounded,
      syncedLyrics: entry.usableSynced ? entry.item.syncedLyrics || null : null,
      plainLyrics: entry.item.plainLyrics || null,
    });

    if (top.length >= 6) break;
  }

  return top;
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
  const durationParam = Number(searchParams.get("duration") || "0");
  const targetDuration =
    Number.isFinite(durationParam) && durationParam > 0 ? durationParam : 0;

  if (!rawTitle && !manualQuery) {
    return NextResponse.json(
      { found: false, error: "Missing title or query." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    let pool: LrcLibItem[] = [];
    const cleanTitle = cleanMusicQuery(rawTitle);
    const cleanArtist =
      rawArtist.toLowerCase() === "google drive" || rawArtist.toLowerCase() === "cover"
        ? ""
        : cleanMusicQuery(rawArtist);

    if (manualQuery) {
      pool = await queryLrcLib(new URLSearchParams({ q: manualQuery }));
    } else {
      // Query both exact fields and combined text in parallel so Official Video / Live durations are included
      const queries: Promise<LrcLibItem[]>[] = [];

      if (cleanTitle && cleanArtist) {
        queries.push(
          queryLrcLib(
            new URLSearchParams({
              track_name: cleanTitle,
              artist_name: cleanArtist,
            })
          )
        );
        queries.push(
          queryLrcLib(new URLSearchParams({ q: `${cleanArtist} ${cleanTitle}` }))
        );
      } else if (cleanTitle) {
        queries.push(queryLrcLib(new URLSearchParams({ q: cleanTitle })));
      }

      const batches = await Promise.all(queries);
      pool = batches.flat();

      // Fallback 1: title only
      if (pool.length === 0 && cleanTitle && cleanArtist) {
        pool = await queryLrcLib(new URLSearchParams({ q: cleanTitle }));
      }

      // Fallback 2: artist text as title (for files named "Title - Artist.mp3")
      if (pool.length === 0 && cleanArtist && cleanArtist.length >= 3) {
        pool = await queryLrcLib(new URLSearchParams({ q: cleanArtist }));
      }
    }

    const candidates = rankCandidates(
      pool,
      manualQuery || cleanTitle,
      manualQuery ? "" : cleanArtist,
      targetDuration
    );

    if (candidates.length === 0) {
      return NextResponse.json(
        { found: false, candidates: [] },
        { headers: NO_STORE_HEADERS }
      );
    }

    const best = candidates[0];
    return NextResponse.json(
      {
        found: true,
        trackName: best.trackName,
        artistName: best.artistName,
        duration: best.duration,
        syncedLyrics: best.syncedLyrics,
        plainLyrics: best.plainLyrics,
        candidates,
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
