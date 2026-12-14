import type {
  BackupPayload,
  CustomPlaylist,
  JacketThemeKey,
  PageThemeKey,
  TrackSortKey,
} from "@/types/music";

const KEY_FAVORITES = "tide_favorites_v1";
const KEY_PLAYLISTS = "tide_playlists_v1";
const KEY_THEME = "tide_theme_v1";
const KEY_VOLUME = "tide_volume_v1";
const KEY_ISLAND_POS = "tide_island_pos_v1";
const KEY_SHELF_COLLAPSED = "tide_shelf_collapsed_v1";
const KEY_SORT_MODE = "tide_sort_mode_v1";
const KEY_LAST_PLAYED = "tide_last_played_v1";
const KEY_AMBIENT_VOLUME = "tide_ambient_vol_v1";
const KEY_OFFLINE_TRACKS = "tide_offline_tracks_v1";
const KEY_LYRICS_OFFSETS = "tide_lyrics_offsets_v1";
const KEY_LYRICS_PREFS = "tide_lyrics_prefs_v1";

const DEFAULT_PLAYLISTS: CustomPlaylist[] = [
  {
    id: "late-night",
    name: "Late Night",
    theme: "dune",
    trackIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "acoustic",
    name: "Acoustic",
    theme: "clay",
    trackIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "focus",
    name: "Focus",
    theme: "harbor",
    trackIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

export function loadFavorites(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY_FAVORITES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveFavorites(ids: string[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_FAVORITES, JSON.stringify(ids));
}

export function loadPlaylists(): CustomPlaylist[] {
  if (typeof window === "undefined") return DEFAULT_PLAYLISTS;
  try {
    const raw = localStorage.getItem(KEY_PLAYLISTS);
    if (!raw) return DEFAULT_PLAYLISTS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PLAYLISTS;
    return parsed.filter(
      (p) =>
        p &&
        typeof p.id === "string" &&
        typeof p.name === "string" &&
        Array.isArray(p.trackIds)
    );
  } catch {
    return DEFAULT_PLAYLISTS;
  }
}

export function savePlaylists(playlists: CustomPlaylist[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_PLAYLISTS, JSON.stringify(playlists));
}

const VALID_PAGE_THEMES: PageThemeKey[] = [
  "midnight",
  "abyss",
  "espresso",
  "linen",
];

export function loadTheme(): PageThemeKey {
  if (typeof window === "undefined") return "midnight";
  const val = localStorage.getItem(KEY_THEME);
  if (val === "light") return "linen";
  if (val === "dark") return "midnight";
  if (val && VALID_PAGE_THEMES.includes(val as PageThemeKey)) {
    return val as PageThemeKey;
  }
  return "midnight";
}

export function saveTheme(theme: PageThemeKey): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_THEME, theme);
}

export function loadVolume(): number {
  if (typeof window === "undefined") return 0.85;
  const val = Number(localStorage.getItem(KEY_VOLUME));
  return Number.isFinite(val) && val >= 0 && val <= 1 ? val : 0.85;
}

export function saveVolume(volume: number): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_VOLUME, String(Math.min(1, Math.max(0, volume))));
}

export interface StoredIslandPos {
  x: number;
  y: number;
  hiddenSide?: "left" | "right";
}

export function loadIslandPos(): StoredIslandPos | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY_ISLAND_POS);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
      return parsed as StoredIslandPos;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveIslandPos(pos: StoredIslandPos | null): void {
  if (typeof window === "undefined") return;
  if (!pos) localStorage.removeItem(KEY_ISLAND_POS);
  else localStorage.setItem(KEY_ISLAND_POS, JSON.stringify(pos));
}

export function loadShelfCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(KEY_SHELF_COLLAPSED) === "1";
}

export function saveShelfCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_SHELF_COLLAPSED, collapsed ? "1" : "0");
}

const VALID_SORT_KEYS: TrackSortKey[] = ["recent", "title", "artist"];

export function loadSortMode(): TrackSortKey {
  if (typeof window === "undefined") return "recent";
  const val = localStorage.getItem(KEY_SORT_MODE);
  if (val && VALID_SORT_KEYS.includes(val as TrackSortKey)) {
    return val as TrackSortKey;
  }
  return "recent";
}

export function saveSortMode(mode: TrackSortKey): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_SORT_MODE, mode);
}

export interface StoredLastPlayed {
  trackId: string;
  time: number;
  filter: string;
  savedAt: number;
}

export function loadLastPlayed(): StoredLastPlayed | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY_LAST_PLAYED);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLastPlayed>;
    if (
      typeof parsed?.trackId === "string" &&
      typeof parsed?.time === "number" &&
      Number.isFinite(parsed.time) &&
      parsed.time >= 0
    ) {
      return {
        trackId: parsed.trackId,
        time: parsed.time,
        filter: typeof parsed.filter === "string" ? parsed.filter : "all",
        savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastPlayed(data: StoredLastPlayed | null): void {
  if (typeof window === "undefined") return;
  if (!data) localStorage.removeItem(KEY_LAST_PLAYED);
  else localStorage.setItem(KEY_LAST_PLAYED, JSON.stringify(data));
}

export function loadAmbientVolume(): number {
  if (typeof window === "undefined") return 0.25;
  const val = Number(localStorage.getItem(KEY_AMBIENT_VOLUME));
  return Number.isFinite(val) && val >= 0.02 && val <= 0.7 ? val : 0.25;
}

export function saveAmbientVolume(vol: number): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    KEY_AMBIENT_VOLUME,
    String(Math.min(0.7, Math.max(0.02, vol)))
  );
}

export function loadOfflineTracksMeta(): import("@/types/music").DriveTrack[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY_OFFLINE_TRACKS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((t) => t && typeof t.id === "string" && typeof t.title === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveOfflineTracksMeta(
  tracks: import("@/types/music").DriveTrack[]
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_OFFLINE_TRACKS, JSON.stringify(tracks));
}

export function loadLyricsOffset(trackId: string): number {
  if (typeof window === "undefined" || !trackId) return 0;
  try {
    const raw = localStorage.getItem(KEY_LYRICS_OFFSETS);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const val = Number(map?.[trackId]);
    return Number.isFinite(val) ? Math.max(-60, Math.min(60, val)) : 0;
  } catch {
    return 0;
  }
}

export interface StoredLyricsPref {
  offsetSec: number;
  candidateId?: number;
  query?: string;
}

export function loadLyricsPref(trackId: string): StoredLyricsPref {
  if (typeof window === "undefined" || !trackId) return { offsetSec: 0 };
  try {
    const raw = localStorage.getItem(KEY_LYRICS_PREFS);
    if (raw) {
      const map = JSON.parse(raw) as Record<string, Partial<StoredLyricsPref>>;
      const entry = map?.[trackId];
      if (entry) {
        const offset = Number(entry.offsetSec);
        return {
          offsetSec: Number.isFinite(offset)
            ? Math.max(-60, Math.min(60, offset))
            : 0,
          candidateId:
            typeof entry.candidateId === "number" ? entry.candidateId : undefined,
          query:
            typeof entry.query === "string" && entry.query.trim()
              ? entry.query.trim()
              : undefined,
        };
      }
    }
  } catch {
    // Fall through to legacy offset key
  }
  return { offsetSec: loadLyricsOffset(trackId) };
}

export function saveLyricsPref(
  trackId: string,
  patch: Partial<StoredLyricsPref>
): void {
  if (typeof window === "undefined" || !trackId) return;
  try {
    const raw = localStorage.getItem(KEY_LYRICS_PREFS);
    const map: Record<string, StoredLyricsPref> = raw ? JSON.parse(raw) : {};
    const prev = map[trackId] || { offsetSec: loadLyricsOffset(trackId) };
    const nextOffset =
      typeof patch.offsetSec === "number" && Number.isFinite(patch.offsetSec)
        ? Math.max(-60, Math.min(60, Math.round(patch.offsetSec * 10) / 10))
        : prev.offsetSec;

    const next: StoredLyricsPref = {
      offsetSec: nextOffset,
      candidateId:
        "candidateId" in patch ? patch.candidateId : prev.candidateId,
      query: "query" in patch ? patch.query : prev.query,
    };

    if (next.offsetSec === 0 && !next.candidateId && !next.query) {
      delete map[trackId];
    } else {
      map[trackId] = next;
    }
    localStorage.setItem(KEY_LYRICS_PREFS, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveLyricsOffset(trackId: string, offsetSec: number): void {
  if (typeof window === "undefined" || !trackId) return;
  try {
    const raw = localStorage.getItem(KEY_LYRICS_OFFSETS);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    const rounded = Math.round(offsetSec * 10) / 10;
    if (rounded === 0) {
      delete map[trackId];
    } else {
      map[trackId] = Math.max(-60, Math.min(60, rounded));
    }
    localStorage.setItem(KEY_LYRICS_OFFSETS, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function createBackupJson(
  favorites: string[],
  playlists: CustomPlaylist[]
): string {
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    favorites,
    playlists,
  };
  return JSON.stringify(payload, null, 2);
}

const VALID_THEMES: JacketThemeKey[] = [
  "midnight",
  "coastal",
  "dune",
  "clay",
  "harbor",
];

export function parseBackupJson(raw: string): {
  favorites: string[];
  playlists: CustomPlaylist[];
} {
  const parsed = JSON.parse(raw) as Partial<BackupPayload>;
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid JSON file.");
  }
  const favorites = Array.isArray(parsed.favorites)
    ? parsed.favorites.filter((x): x is string => typeof x === "string")
    : [];
  const playlists = Array.isArray(parsed.playlists)
    ? parsed.playlists
        .filter(
          (p): p is CustomPlaylist =>
            Boolean(p) &&
            typeof p.id === "string" &&
            typeof p.name === "string" &&
            Array.isArray(p.trackIds)
        )
        .map((p) => ({
          ...p,
          theme: VALID_THEMES.includes(p.theme) ? p.theme : "dune",
          trackIds: p.trackIds.filter((id): id is string => typeof id === "string"),
          coverImage:
            typeof p.coverImage === "string" && p.coverImage.startsWith("data:image/")
              ? p.coverImage
              : undefined,
        }))
    : [];

  return { favorites, playlists };
}
