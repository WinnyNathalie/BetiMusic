export type JacketThemeKey =
  | "midnight"
  | "coastal"
  | "dune"
  | "clay"
  | "harbor"
  | "sage"
  | "rose"
  | "terracotta"
  | "lavender"
  | "amber";
export type PageThemeKey =
  | "midnight"
  | "abyss"
  | "espresso"
  | "matcha"
  | "rose"
  | "nord"
  | "linen"
  | "cream";
export type TrackSortKey = "custom" | "recent" | "title" | "artist";
export type AmbientMode = "off" | "rain" | "waves";
export type EqPresetKey = "normal" | "bass" | "vocal" | "latenight";

export interface ListeningStats {
  playCounts: Record<string, number>;
  recentIds: string[];
  totalListenSec: number;
}

export interface PageThemeOption {
  key: PageThemeKey;
  label: string;
  swatch: string;
  accentSwatch: string;
  isLight?: boolean;
}

export const PAGE_THEMES: PageThemeOption[] = [
  { key: "midnight", label: "Midnight Harbor", swatch: "#1B3350", accentSwatch: "#D8CBB2" },
  { key: "abyss", label: "Slate Fog", swatch: "#24313A", accentSwatch: "#6F9FC8" },
  { key: "espresso", label: "Warm Espresso", swatch: "#362C26", accentSwatch: "#D8CBB2" },
  { key: "matcha", label: "Matcha Calm", swatch: "#23362B", accentSwatch: "#CFDDC2" },
  { key: "rose", label: "Rose Dusk", swatch: "#392431", accentSwatch: "#E5C4CE" },
  { key: "nord", label: "Arctic Pine", swatch: "#1B2E3B", accentSwatch: "#A6D1DC" },
  { key: "linen", label: "Salt Linen", swatch: "#E2DDD4", accentSwatch: "#243B55", isLight: true },
  { key: "cream", label: "Warm Paper", swatch: "#EFE8DC", accentSwatch: "#4A3628", isLight: true },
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
  updatedAt?: string;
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
  sage: {
    key: "sage",
    label: "Matcha Sage",
    bg: "linear-gradient(145deg, #567A62 0%, #334E3D 100%)",
    wave1: "#476953",
    wave2: "#283E30",
    text: "#FFFFFF",
    btnBg: "#E6EEDF",
    btnText: "#16241B",
    labelColor: "#CFDDC2",
    dark: true,
    covers: ["#CFDDC2", "#88A88E", "#283E30"],
  },
  rose: {
    key: "rose",
    label: "Dusty Rose",
    bg: "linear-gradient(145deg, #B57B8E 0%, #7F4A5D 100%)",
    wave1: "#9F6679",
    wave2: "#6B3C4D",
    text: "#FFFFFF",
    btnBg: "#F7EAEF",
    btnText: "#231219",
    labelColor: "#E8C8D2",
    dark: true,
    covers: ["#E8C8D2", "#9F6679", "#4B2835"],
  },
  terracotta: {
    key: "terracotta",
    label: "Warm Terracotta",
    bg: "linear-gradient(145deg, #C67A5B 0%, #944F37 100%)",
    wave1: "#B2684B",
    wave2: "#7E412C",
    text: "#FFFFFF",
    btnBg: "#F5ECE5",
    btnText: "#25140E",
    labelColor: "#E8CCB8",
    dark: true,
    covers: ["#E8CCB8", "#B2684B", "#5E2F1F"],
  },
  lavender: {
    key: "lavender",
    label: "Dusk Lavender",
    bg: "linear-gradient(145deg, #7A73A6 0%, #4E4878 100%)",
    wave1: "#696295",
    wave2: "#3F3A64",
    text: "#FFFFFF",
    btnBg: "#EFEDF8",
    btnText: "#181529",
    labelColor: "#D1CBEB",
    dark: true,
    covers: ["#D1CBEB", "#8D86B8", "#342F54"],
  },
  amber: {
    key: "amber",
    label: "Golden Honey",
    bg: "linear-gradient(145deg, #E2BE79 0%, #C2984F 100%)",
    wave1: "#D5AF68",
    wave2: "#B2863D",
    text: "#1A1309",
    btnBg: "#1F170B",
    btnText: "#F9F3E7",
    labelColor: "#3A2B14",
    dark: false,
    covers: ["#3A2B14", "#F2DEC0", "#8F6B32"],
  },
};

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  favorites: string[];
  playlists: CustomPlaylist[];
}
