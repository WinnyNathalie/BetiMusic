export type JacketThemeKey = "midnight" | "coastal" | "dune" | "clay" | "harbor";
export type PageThemeKey = "midnight" | "abyss" | "espresso" | "linen";
export type TrackSortKey = "recent" | "title" | "artist";
export type AmbientMode = "off" | "rain" | "waves";

export interface PageThemeOption {
  key: PageThemeKey;
  label: string;
  swatch: string;
}

export const PAGE_THEMES: PageThemeOption[] = [
  { key: "midnight", label: "Midnight Harbor", swatch: "#1B3350" },
  { key: "abyss", label: "Slate Fog", swatch: "#24313A" },
  { key: "espresso", label: "Driftwood", swatch: "#362C26" },
  { key: "linen", label: "Salt Linen", swatch: "#E2DDD4" },
];

export interface DriveTrack {
  id: string;
  name: string;
  title: string;
  artist: string;
  mimeType: string;
  size?: number;
  durationSec?: number;
  modifiedTime?: string;
  createdTime?: string;
}

export interface CustomPlaylist {
  id: string;
  name: string;
  theme: JacketThemeKey;
  trackIds: string[];
  coverImage?: string;
  createdAt: string;
}

export interface JacketThemeSpec {
  key: JacketThemeKey;
  label: string;
  bg: string;
  wave1: string;
  wave2: string;
  text: string;
  btnBg: string;
  btnText: string;
  labelColor: string;
  dark: boolean;
  covers: [string, string, string];
}

export const JACKET_THEMES: Record<JacketThemeKey, JacketThemeSpec> = {
  midnight: {
    key: "midnight",
    label: "Midnight Harbor",
    bg: "linear-gradient(145deg, #4B6F9A 0%, #2C486A 100%)",
    wave1: "#3F5F86",
    wave2: "#243B55",
    text: "#FFFFFF",
    btnBg: "#F4F1EC",
    btnText: "#16263A",
    labelColor: "#6F9FC8",
    dark: true,
    covers: ["#6F9FC8", "#D8CBB2", "#243B55"],
  },
  coastal: {
    key: "coastal",
    label: "Coastal Sky",
    bg: "linear-gradient(145deg, #83B1DB 0%, #5B8BB7 100%)",
    wave1: "#6F9FC8",
    wave2: "#4B7CA8",
    text: "#0A131F",
    btnBg: "#0A131F",
    btnText: "#FFFFFF",
    labelColor: "#E6E2DA",
    dark: false,
    covers: ["#3F5F86", "#E6E2DA", "#D8CBB2"],
  },
  dune: {
    key: "dune",
    label: "Dune Beige",
    bg: "linear-gradient(145deg, #E3D7C1 0%, #C7B69A 100%)",
    wave1: "#D8CBB2",
    wave2: "#BEA988",
    text: "#0A131F",
    btnBg: "#16263A",
    btnText: "#FFFFFF",
    labelColor: "#3F5F86",
    dark: false,
    covers: ["#243B55", "#6F9FC8", "#CFC9C3"],
  },
  clay: {
    key: "clay",
    label: "Stone Clay",
    bg: "linear-gradient(145deg, #DBD5CF 0%, #BEB7AF 100%)",
    wave1: "#CFC9C3",
    wave2: "#B3ABA2",
    text: "#0A131F",
    btnBg: "#16263A",
    btnText: "#FFFFFF",
    labelColor: "#6F9FC8",
    dark: false,
    covers: ["#D8CBB2", "#3F5F86", "#6F9FC8"],
  },
  harbor: {
    key: "harbor",
    label: "Deep Harbor",
    bg: "linear-gradient(145deg, #325073 0%, #1B2E45 100%)",
    wave1: "#274160",
    wave2: "#16263A",
    text: "#FFFFFF",
    btnBg: "#D8CBB2",
    btnText: "#0A131F",
    labelColor: "#D8CBB2",
    dark: true,
    covers: ["#6F9FC8", "#CFC9C3", "#3F5F86"],
  },
};

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  favorites: string[];
  playlists: CustomPlaylist[];
}
