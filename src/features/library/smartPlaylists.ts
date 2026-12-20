import type {
  ListeningEvent,
  SmartPlaylistPreset,
} from "@/data/schemas/v2";
import type { DriveTrack } from "@/types/music";

export interface SmartPlaylistSpec {
  preset: SmartPlaylistPreset;
  name: string;
  description: string;
  emptyHint: string;
  defaultLimit: number;
}

export const SMART_PLAYLIST_SPECS: SmartPlaylistSpec[] = [
  {
    preset: "daily_mix",
    name: "Daily Mix",
    description: "Favorites, frequent plays, and light discovery refreshed daily",
    emptyHint: "Add songs to your library to generate today's Daily Mix.",
    defaultLimit: 25,
  },
  {
    preset: "on_repeat",
    name: "On Repeat",
    description: "Your most-played songs in the last 30 days",
    emptyHint: "Listen to a few tracks to build your 30-day On Repeat list.",
    defaultLimit: 25,
  },
  {
    preset: "recently_added",
    name: "Recently Added",
    description: "Newest audio files added to your Google Drive library",
    emptyHint: "No tracks found in your library yet.",
    defaultLimit: 30,
  },
  {
    preset: "forgotten_songs",
    name: "Forgotten Songs",
    description: "Tracks you played before, last heard over 60 days ago",
    emptyHint: "No songs qualify yet (requires play history older than 60 days).",
    defaultLimit: 25,
  },
  {
    preset: "never_played",
    name: "Never Played",
    description: "Tracks in your library with zero recorded plays",
    emptyHint: "You have already played every song in your library!",
    defaultLimit: 30,
  },
  {
    preset: "rediscover",
    name: "Rediscover",
    description: "Past favorites played often, not heard in the last 21 days",
    emptyHint: "Keep listening; tracks you loved before will surface here once they cool off.",
    defaultLimit: 25,
  },
  {
    preset: "favorite_artists",
    name: "Favorite Artists",
    description: "Songs from your most-played artists",
    emptyHint: "Play a few tracks so BetiMusic learns your top artists.",
    defaultLimit: 30,
  },
  {
    preset: "discover_library",
    name: "Discover Library",
    description: "Low play-count gems excluding anything heard in the last 14 days",
    emptyHint: "All tracks have been played recently or library is empty.",
    defaultLimit: 25,
  },
];

export interface SmartPlaylistEvaluationOptions {
  preset: SmartPlaylistPreset;
  tracks: DriveTrack[];
  events: ListeningEvent[];
  favoriteIds: Set<string>;
  nowMs?: number;
  limit?: number;
  periodDays?: number;
  artistFilter?: string;
  excludedTrackIds?: Set<string>;
  refreshSeed?: number;
}

export interface SmartPlaylistResult {
  preset: SmartPlaylistPreset;
  tracks: DriveTrack[];
  note: string | null;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  const rand = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Pure deterministic Smart Playlist Engine (FR-08).
 * Evaluates all 8 presets without mutating inputs, never produces duplicates,
 * and returns a clear note when listening history is insufficient.
 */
export function evaluateSmartPlaylist(
  opts: SmartPlaylistEvaluationOptions
): SmartPlaylistResult {
  const nowMs = opts.nowMs ?? Date.now();
  const limit = Math.max(1, Math.min(200, opts.limit ?? 25));
  const excluded = opts.excludedTrackIds ?? new Set<string>();
  const artistNeedle = opts.artistFilter?.trim().toLowerCase() || "";

  // Deduplicate input tracks and apply exclusions + optional artist filter
  const seenTrackIds = new Set<string>();
  const pool: DriveTrack[] = [];
  for (const t of opts.tracks) {
    if (seenTrackIds.has(t.id) || excluded.has(t.id)) continue;
    if (artistNeedle && !t.artist.toLowerCase().includes(artistNeedle)) continue;
    seenTrackIds.add(t.id);
    pool.push(t);
  }

  if (pool.length === 0) {
    return {
      preset: opts.preset,
      tracks: [],
      note: "No eligible tracks match the current filters.",
    };
  }

  // Deduplicate events by eventId and aggregate qualifying plays per track & artist
  const uniqueEvents = new Map<string, ListeningEvent>();
  for (const ev of opts.events) {
    if (!uniqueEvents.has(ev.eventId)) uniqueEvents.set(ev.eventId, ev);
  }

  const totalPlays = new Map<string, number>();
  const recentPlays30d = new Map<string, number>();
  const lastPlayedAt = new Map<string, number>();
  const artistPlays = new Map<string, number>();
  const trackById = new Map(pool.map((t) => [t.id, t]));

  const cutoff30d = nowMs - (opts.periodDays ?? 30) * DAY_MS;
  const cutoff14d = nowMs - 14 * DAY_MS;
  const cutoff21d = nowMs - 21 * DAY_MS;
  const cutoff60d = nowMs - 60 * DAY_MS;

  for (const ev of uniqueEvents.values()) {
    if (!ev.qualifyingPlay) continue;
    const endedTs = Date.parse(ev.endedAt);
    if (!Number.isFinite(endedTs)) continue;

    totalPlays.set(ev.trackId, (totalPlays.get(ev.trackId) ?? 0) + 1);
    const prevLast = lastPlayedAt.get(ev.trackId) ?? 0;
    if (endedTs > prevLast) lastPlayedAt.set(ev.trackId, endedTs);

    if (endedTs >= cutoff30d) {
      recentPlays30d.set(ev.trackId, (recentPlays30d.get(ev.trackId) ?? 0) + 1);
    }

    const tr = trackById.get(ev.trackId);
    const artistKey = (tr?.artist || ev.trackArtistSnapshot || "").trim().toLowerCase();
    if (artistKey && artistKey !== "google drive") {
      artistPlays.set(artistKey, (artistPlays.get(artistKey) ?? 0) + 1);
    }
  }

  const dayKey = new Date(nowMs).toISOString().slice(0, 10);
  const baseSeed =
    hashSeed(`${opts.preset}:${dayKey}`) ^ ((opts.refreshSeed ?? 0) >>> 0);

  let selected: DriveTrack[] = [];
  let note: string | null = null;

  switch (opts.preset) {
    case "daily_mix": {
      const favs = deterministicShuffle(
        pool.filter((t) => opts.favoriteIds.has(t.id)),
        baseSeed + 1
      );
      const frequent = [...pool]
        .filter((t) => (totalPlays.get(t.id) ?? 0) > 0 && !opts.favoriteIds.has(t.id))
        .sort((a, b) => (totalPlays.get(b.id) ?? 0) - (totalPlays.get(a.id) ?? 0));
      const discovery = deterministicShuffle(
        pool.filter((t) => !opts.favoriteIds.has(t.id) && (totalPlays.get(t.id) ?? 0) === 0),
        baseSeed + 2
      );

      const out: DriveTrack[] = [];
      const used = new Set<string>();
      const pushUnique = (list: DriveTrack[], maxTake: number) => {
        let taken = 0;
        for (const t of list) {
          if (out.length >= limit || taken >= maxTake) break;
          if (!used.has(t.id)) {
            used.add(t.id);
            out.push(t);
            taken += 1;
          }
        }
      };
      pushUnique(favs, Math.ceil(limit * 0.4));
      pushUnique(frequent, Math.ceil(limit * 0.35));
      pushUnique(discovery, limit);
      pushUnique(deterministicShuffle(pool, baseSeed + 3), limit);
      selected = out.slice(0, limit);
      break;
    }

    case "on_repeat": {
      selected = pool
        .filter((t) => (recentPlays30d.get(t.id) ?? 0) > 0)
        .sort((a, b) => {
          const diff =
            (recentPlays30d.get(b.id) ?? 0) - (recentPlays30d.get(a.id) ?? 0);
          if (diff !== 0) return diff;
          return (lastPlayedAt.get(b.id) ?? 0) - (lastPlayedAt.get(a.id) ?? 0);
        })
        .slice(0, limit);
      if (selected.length === 0) {
        note = "No qualifying plays recorded in the last 30 days yet.";
      }
      break;
    }

    case "recently_added": {
      selected = [...pool]
        .sort((a, b) => {
          const ta = Date.parse(a.createdTime || a.modifiedTime || "") || 0;
          const tb = Date.parse(b.createdTime || b.modifiedTime || "") || 0;
          return tb - ta;
        })
        .slice(0, limit);
      break;
    }

    case "forgotten_songs": {
      selected = pool
        .filter((t) => {
          const last = lastPlayedAt.get(t.id);
          return typeof last === "number" && last > 0 && last < cutoff60d;
        })
        .sort((a, b) => (lastPlayedAt.get(a.id) ?? 0) - (lastPlayedAt.get(b.id) ?? 0))
        .slice(0, limit);
      if (selected.length === 0) {
        note = "No tracks have play history older than 60 days yet.";
      }
      break;
    }

    case "never_played": {
      selected = deterministicShuffle(
        pool.filter((t) => (totalPlays.get(t.id) ?? 0) === 0),
        baseSeed
      ).slice(0, limit);
      break;
    }

    case "rediscover": {
      selected = pool
        .filter((t) => {
          const plays = totalPlays.get(t.id) ?? 0;
          const last = lastPlayedAt.get(t.id) ?? 0;
          return plays >= 2 && last > 0 && last < cutoff21d;
        })
        .sort((a, b) => (totalPlays.get(b.id) ?? 0) - (totalPlays.get(a.id) ?? 0))
        .slice(0, limit);
      if (selected.length === 0) {
        note = "Requires tracks played at least twice and not played in the last 21 days.";
      }
      break;
    }

    case "favorite_artists": {
      const topArtists = Array.from(artistPlays.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([name]) => name);
      if (topArtists.length === 0) {
        note = "Play a few tracks first so your favorite artists can be calculated.";
      } else {
        const topSet = new Set(topArtists);
        selected = deterministicShuffle(
          pool.filter((t) => topSet.has(t.artist.trim().toLowerCase())),
          baseSeed
        ).slice(0, limit);
      }
      break;
    }

    case "discover_library": {
      const eligible = pool.filter((t) => {
        const last = lastPlayedAt.get(t.id) ?? 0;
        return last === 0 || last < cutoff14d;
      });
      const sortedByLowPlays = [...eligible].sort((a, b) => {
        const diff = (totalPlays.get(a.id) ?? 0) - (totalPlays.get(b.id) ?? 0);
        if (diff !== 0) return diff;
        return hashSeed(`${a.id}:${baseSeed}`) - hashSeed(`${b.id}:${baseSeed}`);
      });
      selected = sortedByLowPlays.slice(0, limit);
      break;
    }
  }

  return { preset: opts.preset, tracks: selected, note };
}
