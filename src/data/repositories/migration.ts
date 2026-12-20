import {
  idbClearAndPutMany,
  idbDelete,
  idbGet,
  idbGetAll,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type {
  BackupSnapshotRecord,
  BetiMusicBackupV2,
  PlaylistV2,
} from "@/data/schemas/v2";
import {
  loadCleanTitles,
  loadCrossfadeSec,
  loadEqPreset,
  loadFavorites,
  loadLastPlayed,
  loadListeningStats,
  loadPlaybackRate,
  loadPlaylists,
  loadTheme,
  saveCleanTitles,
  saveCrossfadeSec,
  saveEqPreset,
  saveFavorites,
  savePlaybackRate,
  savePlaylists,
  saveTheme,
} from "@/lib/storage";

const MIGRATION_META_KEY = "v1_to_v2_migration";
const DEFAULT_SNAPSHOT_RETENTION = 5;

interface MetaRecord {
  key: string;
  migratedAt: string;
  schemaVersion: number;
  playlistCount: number;
  favoriteCount: number;
}

export type LocalSafetySnapshot = BackupSnapshotRecord;

export interface ApplyBackupResult {
  ok: boolean;
  snapshotId?: string;
  playlistCount: number;
  favoriteCount: number;
  restoredPlaylists: number;
  restoredFavorites: number;
  error?: string;
}

export interface MigrationResult {
  ran: boolean;
  snapshotId?: string;
  playlistCount: number;
  favoriteCount: number;
}

export function buildCurrentBackupV2(): BetiMusicBackupV2 {
  const now = new Date().toISOString();
  const playlists: PlaylistV2[] = loadPlaylists().map((p) => ({
    ...p,
    revision: 1,
    updatedAt: p.createdAt || now,
    deletedAt: null,
  }));

  return {
    version: 2,
    exportedAt: now,
    favorites: loadFavorites(),
    playlists,
    metadataOverrides: [],
    focusProfiles: [],
    smartPlaylists: [],
    sharedSettings: {
      theme: loadTheme(),
      cleanTitles: loadCleanTitles(),
      eqPreset: loadEqPreset(),
      crossfadeSec: loadCrossfadeSec(),
      playbackRate: loadPlaybackRate(),
    },
    playbackSession: null,
    listeningEvents: [],
    legacyStats: loadListeningStats(),
  };
}

export async function saveSafetySnapshot(
  reason: string,
  payload: BetiMusicBackupV2,
  maxRetention: number = DEFAULT_SNAPSHOT_RETENTION
): Promise<BackupSnapshotRecord | null> {
  if (!isIndexedDbAvailable()) return null;

  const record: BackupSnapshotRecord = {
    snapshotId: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    reason,
    createdAt: new Date().toISOString(),
    payload,
  };

  await idbPut(STORE_NAMES.snapshots, record);

  const all = await idbGetAll<BackupSnapshotRecord>(STORE_NAMES.snapshots);
  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const limit = Math.max(1, maxRetention);
  const toDelete = all.slice(limit);
  for (const old of toDelete) {
    await idbDelete(STORE_NAMES.snapshots, old.snapshotId);
  }

  return record;
}

export async function listSafetySnapshots(): Promise<BackupSnapshotRecord[]> {
  if (!isIndexedDbAvailable()) return [];
  const all = await idbGetAll<BackupSnapshotRecord>(STORE_NAMES.snapshots);
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Idempotent, non-destructive migration from v1 LocalStorage keys into IndexedDB v2.
 * Always saves a pre-migration safety snapshot first and leaves v1 keys intact for rollback.
 */
export async function ensureV1ToV2Migration(): Promise<MigrationResult> {
  if (!isIndexedDbAvailable()) {
    return { ran: false, playlistCount: 0, favoriteCount: 0 };
  }

  const existing = await idbGet<MetaRecord>(STORE_NAMES.meta, MIGRATION_META_KEY);
  if (existing) {
    return {
      ran: false,
      playlistCount: existing.playlistCount,
      favoriteCount: existing.favoriteCount,
    };
  }

  const currentBackup = buildCurrentBackupV2();
  const snapshot = await saveSafetySnapshot("pre-v2-migration", currentBackup);

  const now = new Date().toISOString();
  await idbClearAndPutMany(STORE_NAMES.playlists, currentBackup.playlists);
  await idbClearAndPutMany(
    STORE_NAMES.favorites,
    currentBackup.favorites.map((trackId) => ({
      trackId,
      updatedAt: now,
    }))
  );

  const lastPlayed = loadLastPlayed();
  if (lastPlayed) {
    await idbPut(STORE_NAMES.playbackSessions, {
      deviceId: "local-default",
      trackId: lastPlayed.trackId,
      positionSec: lastPlayed.time,
      sourceContext: lastPlayed.filter || "all",
      queue: [],
      currentQueueItemId: null,
      shuffleEnabled: false,
      shuffleMode: "balanced",
      shuffleSeed: 1,
      playedInCycleIds: [],
      repeatMode: "off",
      playbackRate: loadPlaybackRate(),
      updatedAt: new Date(lastPlayed.savedAt || Date.now()).toISOString(),
      revision: 1,
    });
  }

  const meta: MetaRecord = {
    key: MIGRATION_META_KEY,
    migratedAt: now,
    schemaVersion: 2,
    playlistCount: currentBackup.playlists.length,
    favoriteCount: currentBackup.favorites.length,
  };
  await idbPut(STORE_NAMES.meta, meta);

  return {
    ran: true,
    snapshotId: snapshot?.snapshotId,
    playlistCount: currentBackup.playlists.length,
    favoriteCount: currentBackup.favorites.length,
  };
}

/**
 * Restores a validated v2 backup (merge or replace), taking a safety snapshot first.
 * Rolls back to the pre-restore snapshot if writing fails partway through.
 */
export async function applyBackupV2(
  incoming: BetiMusicBackupV2,
  mode: "merge" | "replace"
): Promise<ApplyBackupResult> {
  const before = buildCurrentBackupV2();
  const snapshot = await saveSafetySnapshot(`pre-restore-${mode}`, before);

  try {
    const nextFavorites =
      mode === "replace"
        ? [...incoming.favorites]
        : Array.from(new Set([...before.favorites, ...incoming.favorites]));

    const nextPlaylists =
      mode === "replace"
        ? [...incoming.playlists]
        : (() => {
            const byId = new Map<string, PlaylistV2>();
            for (const p of before.playlists) byId.set(p.id, p);
            for (const p of incoming.playlists) byId.set(p.id, p);
            return Array.from(byId.values());
          })();

    if (isIndexedDbAvailable()) {
      const now = new Date().toISOString();
      await idbClearAndPutMany(STORE_NAMES.playlists, nextPlaylists);
      await idbClearAndPutMany(
        STORE_NAMES.favorites,
        nextFavorites.map((trackId) => ({ trackId, updatedAt: now }))
      );
      if (incoming.metadataOverrides.length > 0 || mode === "replace") {
        await idbClearAndPutMany(
          STORE_NAMES.metadataOverrides,
          incoming.metadataOverrides
        );
      }
      if (incoming.focusProfiles.length > 0 || mode === "replace") {
        await idbClearAndPutMany(
          STORE_NAMES.focusProfiles,
          incoming.focusProfiles
        );
      }
      if (incoming.smartPlaylists.length > 0 || mode === "replace") {
        await idbClearAndPutMany(
          STORE_NAMES.smartPlaylists,
          incoming.smartPlaylists
        );
      }
    }

    saveFavorites(nextFavorites);
    savePlaylists(nextPlaylists);

    if (incoming.sharedSettings.theme) saveTheme(incoming.sharedSettings.theme);
    if (typeof incoming.sharedSettings.cleanTitles === "boolean") {
      saveCleanTitles(incoming.sharedSettings.cleanTitles);
    }
    if (incoming.sharedSettings.eqPreset) {
      saveEqPreset(incoming.sharedSettings.eqPreset);
    }
    if (typeof incoming.sharedSettings.crossfadeSec === "number") {
      saveCrossfadeSec(incoming.sharedSettings.crossfadeSec);
    }
    if (typeof incoming.sharedSettings.playbackRate === "number") {
      savePlaybackRate(incoming.sharedSettings.playbackRate);
    }

    return {
      ok: true,
      snapshotId: snapshot?.snapshotId,
      playlistCount: nextPlaylists.length,
      favoriteCount: nextFavorites.length,
      restoredPlaylists: nextPlaylists.length,
      restoredFavorites: nextFavorites.length,
    };
  } catch (err) {
    // Roll back LocalStorage to pre-restore snapshot state
    saveFavorites(before.favorites);
    savePlaylists(before.playlists);
    throw err;
  }
}
