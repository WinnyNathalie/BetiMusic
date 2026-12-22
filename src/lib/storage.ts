import type {
  BackupPayload,
  CustomPlaylist,
  EqPresetKey,
  JacketThemeKey,
  ListeningStats,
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
const KEY_CLEAN_TITLES = "tide_clean_titles_v1";
const KEY_EQ_PRESET = "tide_eq_preset_v1";
const KEY_CROSSFADE_SEC = "tide_crossfade_sec_v1";
const KEY_PLAYBACK_RATE = "tide_playback_rate_v1";
const KEY_LISTENING_STATS = "tide_listening_stats_v1";
const KEY_RESUME_ENABLED = "tide_resume_enabled_v2";
const KEY_AUTO_RESUME_PLAY = "tide_auto_resume_play_v2";
const KEY_GAPLESS_ENABLED = "tide_gapless_enabled_v2";
const KEY_SHUFFLE_MODE = "tide_shuffle_mode_v2";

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
  "matcha",
  "rose",
  "nord",
  "linen",
  "cream",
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
  const raw = localStorage.getItem(KEY_VOLUME);
  if (!raw?.trim()) return 0.85;
  const val = Number(raw);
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

export interface StoredWebIslandPrefs {
  miniPreset: "minimal_pill" | "control_bar" | "album_card" | "lyrics_widget";
  opacity: number;
  sizeScale: "compact" | "normal" | "large";
}

const KEY_WEB_ISLAND_PREFS = "betimusic_web_island_prefs_v2";

export function loadWebIslandPrefs(): StoredWebIslandPrefs {
  if (typeof window === "undefined") {
    return { miniPreset: "control_bar", opacity: 1, sizeScale: "normal" };
  }
  try {
    const raw = localStorage.getItem(KEY_WEB_ISLAND_PREFS);
    if (!raw) {
      return { miniPreset: "control_bar", opacity: 1, sizeScale: "normal" };
    }
    const parsed = JSON.parse(raw) as Partial<StoredWebIslandPrefs>;
    const preset =
      parsed.miniPreset === "minimal_pill" ||
      parsed.miniPreset === "control_bar" ||
      parsed.miniPreset === "album_card" ||
      parsed.miniPreset === "lyrics_widget"
        ? parsed.miniPreset
        : "control_bar";
    const opacity =
      typeof parsed.opacity === "number" && Number.isFinite(parsed.opacity)
        ? Math.max(0.5, Math.min(1, parsed.opacity))
        : 1;
    const sizeScale =
      parsed.sizeScale === "compact" ||
      parsed.sizeScale === "normal" ||
      parsed.sizeScale === "large"
        ? parsed.sizeScale
        : "normal";
    return { miniPreset: preset, opacity, sizeScale };
  } catch {
    return { miniPreset: "control_bar", opacity: 1, sizeScale: "normal" };
  }
}

export function saveWebIslandPrefs(prefs: StoredWebIslandPrefs): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_WEB_ISLAND_PREFS, JSON.stringify(prefs));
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

export function loadCleanTitles(): boolean {
  if (typeof window === "undefined") return true;
  const val = localStorage.getItem(KEY_CLEAN_TITLES);
  return val === null ? true : val === "1";
}

export function saveCleanTitles(enabled: boolean): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_CLEAN_TITLES, enabled ? "1" : "0");
}

const VALID_EQ_PRESETS: EqPresetKey[] = ["normal", "bass", "vocal", "latenight"];

export function loadEqPreset(): EqPresetKey {
  if (typeof window === "undefined") return "normal";
  const val = localStorage.getItem(KEY_EQ_PRESET);
  return val && VALID_EQ_PRESETS.includes(val as EqPresetKey)
    ? (val as EqPresetKey)
    : "normal";
}

export function saveEqPreset(preset: EqPresetKey): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_EQ_PRESET, preset);
}

export function loadCrossfadeSec(): number {
  if (typeof window === "undefined") return 2;
  const raw = localStorage.getItem(KEY_CROSSFADE_SEC);
  if (raw === null) return 2;
  const val = Number(raw);
  return Number.isFinite(val) && val >= 0 && val <= 12 ? Math.round(val) : 2;
}

export function saveCrossfadeSec(sec: number): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_CROSSFADE_SEC, String(sec));
}

export function loadPlaybackRate(): number {
  if (typeof window === "undefined") return 1;
  const val = Number(localStorage.getItem(KEY_PLAYBACK_RATE));
  return Number.isFinite(val) && val >= 0.75 && val <= 1.5 ? val : 1;
}

export function savePlaybackRate(rate: number): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_PLAYBACK_RATE, String(rate));
}

export function loadListeningStats(): ListeningStats {
  if (typeof window === "undefined") {
    return { playCounts: {}, recentIds: [], totalListenSec: 0 };
  }
  try {
    const raw = localStorage.getItem(KEY_LISTENING_STATS);
    if (!raw) return { playCounts: {}, recentIds: [], totalListenSec: 0 };
    const parsed = JSON.parse(raw) as Partial<ListeningStats>;
    return {
      playCounts:
        parsed.playCounts && typeof parsed.playCounts === "object"
          ? parsed.playCounts
          : {},
      recentIds: Array.isArray(parsed.recentIds)
        ? parsed.recentIds.filter((x): x is string => typeof x === "string").slice(0, 40)
        : [],
      totalListenSec:
        typeof parsed.totalListenSec === "number" && Number.isFinite(parsed.totalListenSec)
          ? Math.max(0, parsed.totalListenSec)
          : 0,
    };
  } catch {
    return { playCounts: {}, recentIds: [], totalListenSec: 0 };
  }
}

export function saveListeningStats(stats: ListeningStats): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_LISTENING_STATS, JSON.stringify(stats));
}

export function loadResumeEnabled(): boolean {
  if (typeof window === "undefined") return true;
  const val = localStorage.getItem(KEY_RESUME_ENABLED);
  return val === null ? true : val === "1";
}

export function saveResumeEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_RESUME_ENABLED, enabled ? "1" : "0");
}

export function loadAutoResumePlayback(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(KEY_AUTO_RESUME_PLAY) === "1";
}

export function saveAutoResumePlayback(enabled: boolean): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_AUTO_RESUME_PLAY, enabled ? "1" : "0");
}

export function loadGaplessEnabled(): boolean {
  if (typeof window === "undefined") return true;
  const val = localStorage.getItem(KEY_GAPLESS_ENABLED);
  return val === null ? true : val === "1";
}

export function saveGaplessEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_GAPLESS_ENABLED, enabled ? "1" : "0");
}

export function loadShuffleMode(): "random" | "balanced" | "favorites_first" {
  if (typeof window === "undefined") return "balanced";
  const val = localStorage.getItem(KEY_SHUFFLE_MODE);
  if (val === "random" || val === "balanced" || val === "favorites_first") {
    return val;
  }
  return "balanced";
}

export function saveShuffleMode(
  mode: "random" | "balanced" | "favorites_first"
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(KEY_SHUFFLE_MODE, mode);
}

const VALID_SORT_KEYS: TrackSortKey[] = ["custom", "recent", "title", "artist"];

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
  "sage",
  "rose",
  "terracotta",
  "lavender",
  "amber",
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
