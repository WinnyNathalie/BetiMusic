import type {
  AmbientMode,
  CustomPlaylist,
  EqPresetKey,
  JacketThemeKey,
  ListeningStats,
  PageThemeKey,
} from "@/types/music";

export const SCHEMA_VERSION = 2 as const;

export const VALID_JACKET_THEMES: ReadonlySet<JacketThemeKey> = new Set([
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
]);

export const VALID_PAGE_THEMES: ReadonlySet<PageThemeKey> = new Set([
  "midnight",
  "abyss",
  "espresso",
  "matcha",
  "rose",
  "nord",
  "linen",
  "cream",
]);

export type ShuffleMode = "random" | "balanced" | "favorites_first";

export interface QueueItem {
  queueItemId: string;
  trackId: string;
  addedManually?: boolean;
}

export interface PlaybackCheckpoint {
  deviceId: string;
  deviceLabel?: string;
  trackId: string | null;
  positionSec: number;
  sourceContext: string;
  queue: QueueItem[];
  currentQueueItemId: string | null;
  shuffleEnabled: boolean;
  shuffleMode: ShuffleMode;
  shuffleSeed: number;
  playedInCycleIds: string[];
  repeatMode: "off" | "one" | "all";
  playbackRate: number;
  updatedAt: string;
  revision: number;
}

export interface MetadataPatch {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  coverDataUrl?: string;
}

export interface MetadataOverride {
  trackId: string;
  patch: MetadataPatch;
  sourceVersion?: string;
  revision: number;
  updatedAt: string;
}

export interface LoudnessAnalysisRecord {
  trackId: string;
  sourceVersion: string;
  integratedLufs: number | null;
  truePeakDb: number | null;
  status: "analyzed" | "pending" | "unavailable";
  analyzedAt: string;
}

export interface ListeningEvent {
  eventId: string;
  deviceId: string;
  trackId: string;
  trackTitleSnapshot?: string;
  trackArtistSnapshot?: string;
  startedAt: string;
  endedAt: string;
  listenedMs: number;
  trackDurationMs?: number;
  qualifyingPlay: boolean;
  completed: boolean;
  result: "completed" | "skipped" | "stopped" | "error";
  sourceContext: string;
}

export type FocusTimerMode = "custom" | "pomodoro" | "continuous";
export type FocusEndAction =
  | "fade_out"
  | "pause"
  | "pause_music"
  | "stop_ambient"
  | "stop_all"
  | "continue";

export interface FocusProfile {
  id: string;
  name: string;
  timerMode: FocusTimerMode;
  focusMinutes: number;
  breakMinutes: number;
  durationMin?: number;
  shortBreakMin?: number;
  longBreakMin?: number;
  playlistId: string | null;
  ambientMode: AmbientMode;
  musicVolume: number;
  ambientVolume: number;
  eqPreset?: EqPresetKey;
  crossfadeSec?: number;
  endAction: FocusEndAction;
  isDefault?: boolean;
  revision: number;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface FocusSessionRecord {
  sessionId: string;
  profileId: string | null;
  mode: "custom" | "pomodoro" | "continuous";
  status: "idle" | "running" | "paused" | "break" | "completed" | "ended";
  startedAt: string;
  deadlineAt: string | null;
  elapsedMs: number;
  targetDurationMs: number;
  endedAt?: string | null;
}

export type SmartPlaylistPreset =
  | "daily_mix"
  | "on_repeat"
  | "recently_added"
  | "forgotten_songs"
  | "never_played"
  | "rediscover"
  | "favorite_artists"
  | "discover_library";

export interface SmartPlaylistDefinition {
  id: string;
  name: string;
  preset: SmartPlaylistPreset;
  limit: number;
  periodDays?: number;
  artistFilter?: string[];
  excludedTrackIds?: string[];
  revision: number;
  updatedAt: string;
}

export type DownloadJobStatus =
  | "queued"
  | "downloading"
  | "completed"
  | "failed"
  | "canceled";

export interface DownloadJob {
  id: string;
  trackId: string;
  sourceVersion: string;
  status: DownloadJobStatus;
  bytesDownloaded: number;
  bytesTotal: number | null;
  pinned: boolean;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export type SyncDomain =
  | "playlists"
  | "favorites"
  | "metadataOverrides"
  | "focusProfiles"
  | "playbackSession"
  | "listeningEvents"
  | "smartPlaylists";

export interface SyncOperation {
  opId: string;
  deviceId: string;
  domain: SyncDomain;
  entityId: string;
  action: "upsert" | "delete";
  payload?: unknown;
  baseRevision: number;
  createdAt: string;
  retryCount: number;
  lastError?: string;
}

export interface SharedSettingsSnapshot {
  theme?: PageThemeKey;
  cleanTitles?: boolean;
  eqPreset?: EqPresetKey;
  crossfadeSec?: number;
  playbackRate?: number;
  shuffleMode?: ShuffleMode;
  gaplessEnabled?: boolean;
  resumeEnabled?: boolean;
  autoResumePlayback?: boolean;
}

export interface PlaylistV2 extends CustomPlaylist {
  revision: number;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface BetiMusicBackupV2 {
  version: 2;
  app?: string;
  exportedAt: string;
  includedDomains?: string[];
  favorites: string[];
  playlists: PlaylistV2[];
  metadataOverrides: MetadataOverride[];
  focusProfiles: FocusProfile[];
  smartPlaylists: SmartPlaylistDefinition[];
  sharedSettings: SharedSettingsSnapshot;
  playbackSession?: PlaybackCheckpoint | null;
  playbackCheckpoint?: PlaybackCheckpoint | null;
  listeningEvents?: ListeningEvent[];
  legacyStats?: ListeningStats | null;
}

export type BackupSnapshotV2 = BetiMusicBackupV2;

export interface BackupSnapshotRecord {
  snapshotId: string;
  reason: string;
  createdAt: string;
  payload: BetiMusicBackupV2;
}

const FORBIDDEN_SECRET_KEYS = new Set([
  "player_pin",
  "pin",
  "pin_session_secret",
  "session_secret",
  "secret",
  "google_drive_api_key",
  "apikey",
  "api_key",
  "google_service_account_private_key",
  "private_key",
  "privatekey",
  "access_token",
  "refresh_token",
  "oauth_token",
  "token",
  "cookie",
  "audioblob",
  "audio_blob",
]);

function containsForbiddenKey(value: unknown, depth = 0): string | null {
  if (depth > 8 || value === null || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = containsForbiddenKey(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_SECRET_KEYS.has(k.toLowerCase())) {
      return k;
    }
    if (typeof v === "string" && v.includes("-----BEGIN PRIVATE KEY-----")) {
      return k;
    }
    const nested = containsForbiddenKey(v, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function sanitizePlaylist(raw: unknown, fallbackNow: string): PlaylistV2 | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || !p.id.trim()) return null;
  if (typeof p.name !== "string" || !p.name.trim()) return null;

  const theme =
    typeof p.theme === "string" && VALID_JACKET_THEMES.has(p.theme as JacketThemeKey)
      ? (p.theme as JacketThemeKey)
      : "dune";

  const trackIds = Array.isArray(p.trackIds)
    ? Array.from(
        new Set(p.trackIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0))
      )
    : [];

  const coverImage =
    typeof p.coverImage === "string" &&
    p.coverImage.startsWith("data:image/") &&
    p.coverImage.length <= 220_000
      ? p.coverImage
      : undefined;

  return {
    id: p.id.trim().slice(0, 80),
    name: p.name.trim().slice(0, 80),
    theme,
    trackIds,
    coverImage,
    createdAt: typeof p.createdAt === "string" ? p.createdAt : fallbackNow,
    revision:
      typeof p.revision === "number" && Number.isFinite(p.revision) && p.revision >= 1
        ? Math.floor(p.revision)
        : 1,
    updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : fallbackNow,
    deletedAt: typeof p.deletedAt === "string" ? p.deletedAt : null,
  };
}

export interface BackupParseResult {
  backup: BetiMusicBackupV2;
  sourceVersion: 1 | 2;
  warnings: string[];
}

export function parseAndMigrateBackupJson(rawJson: string): BackupParseResult {
  if (rawJson.length > 15 * 1024 * 1024) {
    throw new Error("Backup file exceeds the 15 MB safety limit.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Backup file is not valid JSON.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Backup payload must be a JSON object.");
  }

  const forbidden = containsForbiddenKey(parsed);
  if (forbidden) {
    throw new Error(
      `Backup rejected: forbidden secret or binary field "${forbidden}" detected.`
    );
  }

  const obj = parsed as Record<string, unknown>;
  const version = obj.version;
  if (version !== 1 && version !== 2) {
    throw new Error(`Unsupported backup version: ${String(version)}.`);
  }

  const now = new Date().toISOString();
  const warnings: string[] = [];

  const favorites = Array.isArray(obj.favorites)
    ? Array.from(
        new Set(
          obj.favorites.filter(
            (x): x is string => typeof x === "string" && x.trim().length > 0
          )
        )
      )
    : [];

  const rawPlaylists = Array.isArray(obj.playlists) ? obj.playlists : [];
  const playlists: PlaylistV2[] = [];
  for (const item of rawPlaylists) {
    const clean = sanitizePlaylist(item, now);
    if (clean) playlists.push(clean);
    else warnings.push("Skipped an invalid playlist entry.");
  }

  const metadataOverrides: MetadataOverride[] = Array.isArray(obj.metadataOverrides)
    ? obj.metadataOverrides.filter(
        (m): m is MetadataOverride =>
          Boolean(m) &&
          typeof m === "object" &&
          typeof (m as MetadataOverride).trackId === "string" &&
          typeof (m as MetadataOverride).patch === "object"
      )
    : [];

  const focusProfiles: FocusProfile[] = Array.isArray(obj.focusProfiles)
    ? obj.focusProfiles.filter(
        (f): f is FocusProfile =>
          Boolean(f) &&
          typeof f === "object" &&
          typeof (f as FocusProfile).id === "string" &&
          typeof (f as FocusProfile).name === "string"
      )
    : [];

  const smartPlaylists: SmartPlaylistDefinition[] = Array.isArray(obj.smartPlaylists)
    ? obj.smartPlaylists.filter(
        (s): s is SmartPlaylistDefinition =>
          Boolean(s) &&
          typeof s === "object" &&
          typeof (s as SmartPlaylistDefinition).id === "string" &&
          typeof (s as SmartPlaylistDefinition).preset === "string"
      )
    : [];

  const rawSettings =
    obj.sharedSettings && typeof obj.sharedSettings === "object"
      ? (obj.sharedSettings as Record<string, unknown>)
      : {};
  const sharedSettings: SharedSettingsSnapshot = {};
  if (
    typeof rawSettings.theme === "string" &&
    VALID_PAGE_THEMES.has(rawSettings.theme as PageThemeKey)
  ) {
    sharedSettings.theme = rawSettings.theme as PageThemeKey;
  }
  if (typeof rawSettings.cleanTitles === "boolean") {
    sharedSettings.cleanTitles = rawSettings.cleanTitles;
  }
  if (
    rawSettings.eqPreset === "normal" ||
    rawSettings.eqPreset === "bass" ||
    rawSettings.eqPreset === "vocal" ||
    rawSettings.eqPreset === "latenight"
  ) {
    sharedSettings.eqPreset = rawSettings.eqPreset;
  }
  if (
    typeof rawSettings.crossfadeSec === "number" &&
    Number.isFinite(rawSettings.crossfadeSec) &&
    rawSettings.crossfadeSec >= 0 &&
    rawSettings.crossfadeSec <= 12
  ) {
    sharedSettings.crossfadeSec = rawSettings.crossfadeSec;
  }
  if (
    typeof rawSettings.playbackRate === "number" &&
    Number.isFinite(rawSettings.playbackRate) &&
    rawSettings.playbackRate >= 0.75 &&
    rawSettings.playbackRate <= 1.5
  ) {
    sharedSettings.playbackRate = rawSettings.playbackRate;
  }

  if (
    rawSettings.shuffleMode === "random" ||
    rawSettings.shuffleMode === "balanced" ||
    rawSettings.shuffleMode === "favorites_first"
  ) {
    sharedSettings.shuffleMode = rawSettings.shuffleMode;
  }
  if (typeof rawSettings.gaplessEnabled === "boolean") {
    sharedSettings.gaplessEnabled = rawSettings.gaplessEnabled;
  }
  if (typeof rawSettings.resumeEnabled === "boolean") {
    sharedSettings.resumeEnabled = rawSettings.resumeEnabled;
  }
  if (typeof rawSettings.autoResumePlayback === "boolean") {
    sharedSettings.autoResumePlayback = rawSettings.autoResumePlayback;
  }

  const parsedCheckpoint =
    obj.playbackSession && typeof obj.playbackSession === "object"
      ? (obj.playbackSession as PlaybackCheckpoint)
      : obj.playbackCheckpoint && typeof obj.playbackCheckpoint === "object"
      ? (obj.playbackCheckpoint as PlaybackCheckpoint)
      : null;

  const backup: BetiMusicBackupV2 = {
    version: 2,
    exportedAt: typeof obj.exportedAt === "string" ? obj.exportedAt : now,
    favorites,
    playlists,
    metadataOverrides,
    focusProfiles,
    smartPlaylists,
    sharedSettings,
    playbackSession: parsedCheckpoint,
    playbackCheckpoint: parsedCheckpoint,
    listeningEvents: Array.isArray(obj.listeningEvents)
      ? (obj.listeningEvents as ListeningEvent[])
      : [],
    legacyStats:
      obj.legacyStats && typeof obj.legacyStats === "object"
        ? (obj.legacyStats as ListeningStats)
        : null,
  };

  return {
    backup,
    sourceVersion: version,
    warnings,
  };
}

export function serializeBackupV2(backup: BetiMusicBackupV2): string {
  const forbidden = containsForbiddenKey(backup);
  if (forbidden) {
    throw new Error(`Refusing to export secret field "${forbidden}".`);
  }
  return JSON.stringify(backup, null, 2);
}
