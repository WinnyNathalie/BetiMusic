import {
  idbGetAll,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import {
  applyBackupV2,
  listSafetySnapshots,
  saveSafetySnapshot,
  type ApplyBackupResult,
  type LocalSafetySnapshot,
} from "@/data/repositories/migration";
import {
  parseAndMigrateBackupJson,
  SCHEMA_VERSION,
  serializeBackupV2,
  type BackupSnapshotV2,
  type FocusProfile,
  type ListeningEvent,
  type MetadataOverride,
  type PlaybackCheckpoint,
  type SharedSettingsSnapshot,
  type SmartPlaylistDefinition,
} from "@/data/schemas/v2";
import {
  loadCleanTitles,
  loadCrossfadeSec,
  loadEqPreset,
  loadFavorites,
  loadGaplessEnabled,
  loadListeningStats,
  loadPlaybackRate,
  loadPlaylists,
  loadResumeEnabled,
  loadShuffleMode,
  loadTheme,
  loadAutoResumePlayback,
  saveAutoResumePlayback,
  saveCleanTitles,
  saveCrossfadeSec,
  saveEqPreset,
  saveFavorites,
  saveGaplessEnabled,
  savePlaybackRate,
  savePlaylists,
  saveResumeEnabled,
  saveShuffleMode,
  saveTheme,
} from "@/lib/storage";
import { loadLocalPlaybackCheckpoint } from "@/features/playback/session";

export interface BackupPreview {
  valid: boolean;
  error?: string;
  migratedFromV1: boolean;
  warnings: string[];
  exportedAt?: string;
  counts: {
    playlists: number;
    favorites: number;
    metadataOverrides: number;
    focusProfiles: number;
    listeningEvents: number;
    smartPlaylists: number;
    hasCheckpoint: boolean;
  };
  conflicts: {
    duplicatePlaylistNames: string[];
    overlappingPlaylistIds: number;
  };
  backup?: BackupSnapshotV2;
}

export async function collectCurrentBackupSnapshot(options?: {
  includeHistory?: boolean;
  includeCheckpoint?: boolean;
}): Promise<BackupSnapshotV2> {
  const includeHistory = options?.includeHistory ?? true;
  const includeCheckpoint = options?.includeCheckpoint ?? true;

  const playlists = loadPlaylists();
  const favorites = loadFavorites();
  const legacyStats = loadListeningStats();

  const sharedSettings: SharedSettingsSnapshot = {
    theme: loadTheme(),
    cleanTitles: loadCleanTitles(),
    eqPreset: loadEqPreset(),
    crossfadeSec: loadCrossfadeSec(),
    playbackRate: loadPlaybackRate(),
    shuffleMode: loadShuffleMode(),
    gaplessEnabled: loadGaplessEnabled(),
    resumeEnabled: loadResumeEnabled(),
    autoResumePlayback: loadAutoResumePlayback(),
  };

  let metadataOverrides: MetadataOverride[] = [];
  let focusProfiles: FocusProfile[] = [];
  let smartPlaylists: SmartPlaylistDefinition[] = [];
  let listeningEvents: ListeningEvent[] = [];

  if (isIndexedDbAvailable()) {
    try {
      [metadataOverrides, focusProfiles, smartPlaylists] = await Promise.all([
        idbGetAll<MetadataOverride>(STORE_NAMES.metadataOverrides),
        idbGetAll<FocusProfile>(STORE_NAMES.focusProfiles),
        idbGetAll<SmartPlaylistDefinition>(STORE_NAMES.smartPlaylists),
      ]);
      if (includeHistory) {
        listeningEvents = await idbGetAll<ListeningEvent>(
          STORE_NAMES.listeningEvents
        );
      }
    } catch {
      // Continue with LocalStorage data if IndexedDB is unavailable
    }
  }

  const playbackCheckpoint: PlaybackCheckpoint | null = includeCheckpoint
    ? await loadLocalPlaybackCheckpoint()
    : null;

  const nowIso = new Date().toISOString();
  const playlistsV2 = playlists.map((p) => ({
    ...p,
    revision: 1,
    updatedAt: p.updatedAt || p.createdAt || nowIso,
    deletedAt: null,
  }));

  return {
    version: SCHEMA_VERSION,
    app: "BetiMusic",
    exportedAt: nowIso,
    includedDomains: [
      "playlists",
      "favorites",
      "sharedSettings",
      "metadataOverrides",
      "focusProfiles",
      "smartPlaylists",
      ...(includeCheckpoint ? ["playbackCheckpoint"] : []),
      ...(includeHistory ? ["listeningEvents"] : []),
    ],
    playlists: playlistsV2,
    favorites,
    sharedSettings,
    metadataOverrides,
    focusProfiles,
    smartPlaylists,
    playbackSession: playbackCheckpoint,
    playbackCheckpoint,
    listeningEvents: includeHistory ? listeningEvents : [],
    legacyStats,
  };
}

export async function exportBackupV2Json(options?: {
  includeHistory?: boolean;
}): Promise<{ json: string; filename: string; snapshot: BackupSnapshotV2 }> {
  const snapshot = await collectCurrentBackupSnapshot({
    includeHistory: options?.includeHistory ?? true,
    includeCheckpoint: true,
  });
  const json = serializeBackupV2(snapshot);
  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    json,
    filename: `betimusic-backup-v2-${dateStamp}.json`,
    snapshot,
  };
}

export function previewBackupJsonText(rawText: string): BackupPreview {
  let parsed: ReturnType<typeof parseAndMigrateBackupJson>;
  try {
    parsed = parseAndMigrateBackupJson(rawText);
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : "Invalid backup file.",
      migratedFromV1: false,
      warnings: [],
      counts: {
        playlists: 0,
        favorites: 0,
        metadataOverrides: 0,
        focusProfiles: 0,
        listeningEvents: 0,
        smartPlaylists: 0,
        hasCheckpoint: false,
      },
      conflicts: {
        duplicatePlaylistNames: [],
        overlappingPlaylistIds: 0,
      },
    };
  }

  const existingPlaylists = loadPlaylists();
  const existingIds = new Set(existingPlaylists.map((p) => p.id));
  const existingNames = new Set(
    existingPlaylists.map((p) => p.name.trim().toLowerCase())
  );

  const duplicateNames: string[] = [];
  let overlappingIds = 0;
  for (const pl of parsed.backup.playlists) {
    if (existingIds.has(pl.id)) overlappingIds += 1;
    if (existingNames.has(pl.name.trim().toLowerCase())) {
      duplicateNames.push(pl.name);
    }
  }

  const cp = parsed.backup.playbackCheckpoint ?? parsed.backup.playbackSession;

  return {
    valid: true,
    migratedFromV1: parsed.sourceVersion === 1,
    warnings: parsed.warnings,
    exportedAt: parsed.backup.exportedAt,
    counts: {
      playlists: parsed.backup.playlists.length,
      favorites: parsed.backup.favorites.length,
      metadataOverrides: parsed.backup.metadataOverrides.length,
      focusProfiles: parsed.backup.focusProfiles.length,
      listeningEvents: (parsed.backup.listeningEvents ?? []).length,
      smartPlaylists: parsed.backup.smartPlaylists.length,
      hasCheckpoint: Boolean(cp?.trackId),
    },
    conflicts: {
      duplicatePlaylistNames: duplicateNames,
      overlappingPlaylistIds: overlappingIds,
    },
    backup: parsed.backup,
  };
}

export async function applyValidatedBackup(
  backup: BackupSnapshotV2,
  mode: "merge" | "replace"
): Promise<ApplyBackupResult> {
  const result = await applyBackupV2(backup, mode);

  // Also restore shared settings safely (only validated fields)
  if (result.ok && backup.sharedSettings) {
    const s = backup.sharedSettings;
    if (s.theme) saveTheme(s.theme);
    if (typeof s.cleanTitles === "boolean") saveCleanTitles(s.cleanTitles);
    if (s.eqPreset) saveEqPreset(s.eqPreset);
    if (typeof s.crossfadeSec === "number") saveCrossfadeSec(s.crossfadeSec);
    if (typeof s.playbackRate === "number") savePlaybackRate(s.playbackRate);
    if (s.shuffleMode) saveShuffleMode(s.shuffleMode);
    if (typeof s.gaplessEnabled === "boolean") saveGaplessEnabled(s.gaplessEnabled);
    if (typeof s.resumeEnabled === "boolean") saveResumeEnabled(s.resumeEnabled);
    if (typeof s.autoResumePlayback === "boolean") {
      saveAutoResumePlayback(s.autoResumePlayback);
    }
  }

  return result;
}

export async function createManualSafetySnapshot(
  reason: string
): Promise<LocalSafetySnapshot | null> {
  const payload = await collectCurrentBackupSnapshot();
  return saveSafetySnapshot(reason, payload);
}

export async function getSafetySnapshotHistory(): Promise<LocalSafetySnapshot[]> {
  return listSafetySnapshots();
}

export async function restoreFromSafetySnapshot(
  snapshot: LocalSafetySnapshot
): Promise<ApplyBackupResult> {
  return applyValidatedBackup(snapshot.payload, "replace");
}

export function getRestoredLibraryState() {
  return {
    playlists: loadPlaylists(),
    favorites: loadFavorites(),
  };
}

export function saveLocalLibrarySnapshotDirect(
  playlists: ReturnType<typeof loadPlaylists>,
  favorites: string[]
) {
  savePlaylists(playlists);
  saveFavorites(favorites);
}
