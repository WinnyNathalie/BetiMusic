import type {
  BackupPayload,
  CustomPlaylist,
  JacketThemeKey,
  PageThemeKey,
} from "@/types/music";

const KEY_FAVORITES = "tide_favorites_v1";
const KEY_PLAYLISTS = "tide_playlists_v1";
const KEY_THEME = "tide_theme_v1";
const KEY_VOLUME = "tide_volume_v1";
const KEY_ISLAND_POS = "tide_island_pos_v1";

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
