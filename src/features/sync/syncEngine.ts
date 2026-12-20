import {
  idbDelete,
  idbGetAll,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type {
  FocusProfile,
  ListeningEvent,
  MetadataOverride,
  PlaybackCheckpoint,
  SyncDomain,
  SyncOperation,
} from "@/data/schemas/v2";
import type { CustomPlaylist } from "@/types/music";

export type SyncStateKind =
  | "not_configured"
  | "synced"
  | "syncing"
  | "pending_offline"
  | "failed"
  | "conflict";

export interface SyncTombstone {
  id: string;
  deletedAt: string;
}

export interface SyncableLibraryState {
  revision: number;
  updatedAt: string;
  favorites: string[];
  favoriteTombstones: Record<string, string>; // trackId -> deletedAt ISO
  playlists: CustomPlaylist[];
  playlistTombstones: Record<string, string>; // playlistId -> deletedAt ISO
  metadataOverrides: MetadataOverride[];
  focusProfiles: FocusProfile[];
  lastCheckpoint: PlaybackCheckpoint | null;
  listeningEvents: ListeningEvent[];
}

export interface SyncConflictItem {
  conflictId: string;
  domain: "playlists";
  entityId: string;
  entityName: string;
  kind: "edit_vs_edit" | "edit_vs_delete";
  localSummary: string;
  remoteSummary: string;
  localValue: CustomPlaylist | null;
  remoteValue: CustomPlaylist | null;
}

export interface MergeResult {
  merged: SyncableLibraryState;
  conflicts: SyncConflictItem[];
  remoteCheckpointOffer: PlaybackCheckpoint | null;
}

export interface SyncStatusSnapshot {
  state: SyncStateKind;
  lastSyncedAt: string | null;
  pendingCount: number;
  revision: number;
  errorMessage: string | null;
  conflicts: SyncConflictItem[];
}

const OUTBOX_LS_KEY = "betimusic_sync_outbox_v2";
const TOMBSTONES_LS_KEY = "betimusic_sync_tombstones_v2";
const REVISION_LS_KEY = "betimusic_sync_revision_v2";

export interface StoredTombstones {
  favorites: Record<string, string>;
  playlists: Record<string, string>;
}

export function loadStoredTombstones(): StoredTombstones {
  if (typeof window === "undefined") {
    return { favorites: {}, playlists: {} };
  }
  try {
    const raw = localStorage.getItem(TOMBSTONES_LS_KEY);
    if (!raw) return { favorites: {}, playlists: {} };
    const parsed = JSON.parse(raw) as Partial<StoredTombstones>;
    return {
      favorites: parsed.favorites && typeof parsed.favorites === "object" ? parsed.favorites : {},
      playlists: parsed.playlists && typeof parsed.playlists === "object" ? parsed.playlists : {},
    };
  } catch {
    return { favorites: {}, playlists: {} };
  }
}

export function saveStoredTombstones(tombstones: StoredTombstones): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(TOMBSTONES_LS_KEY, JSON.stringify(tombstones));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLastSyncedRevision(): number {
  if (typeof window === "undefined") return 0;
  const raw = Number(localStorage.getItem(REVISION_LS_KEY));
  return Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 0;
}

export function saveLastSyncedRevision(revision: number): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(REVISION_LS_KEY, String(Math.max(0, Math.floor(revision))));
  } catch {
    // ignore
  }
}

export async function enqueueSyncOperation(input: {
  deviceId: string;
  domain: SyncDomain;
  entityId: string;
  action: "upsert" | "delete";
  payload?: unknown;
  baseRevision: number;
}): Promise<SyncOperation> {
  const op: SyncOperation = {
    opId: `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    deviceId: input.deviceId,
    domain: input.domain,
    entityId: input.entityId,
    action: input.action,
    payload: input.payload,
    baseRevision: input.baseRevision,
    createdAt: new Date().toISOString(),
    retryCount: 0,
  };

  if (isIndexedDbAvailable()) {
    try {
      await idbPut(STORE_NAMES.syncOutbox, op);
      return op;
    } catch {
      // fall through to localStorage fallback
    }
  }

  if (typeof window !== "undefined") {
    try {
      const existing = loadOutboxFromLocalStorage();
      // Coalesce identical domain+entityId ops to keep outbox bounded
      const filtered = existing.filter(
        (x) => !(x.domain === op.domain && x.entityId === op.entityId)
      );
      filtered.push(op);
      localStorage.setItem(OUTBOX_LS_KEY, JSON.stringify(filtered.slice(-200)));
    } catch {
      // ignore
    }
  }
  return op;
}

function loadOutboxFromLocalStorage(): SyncOperation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(OUTBOX_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SyncOperation[]) : [];
  } catch {
    return [];
  }
}

export async function listPendingOutboxOperations(): Promise<SyncOperation[]> {
  if (isIndexedDbAvailable()) {
    try {
      const all = await idbGetAll<SyncOperation>(STORE_NAMES.syncOutbox);
      return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch {
      // fallback
    }
  }
  return loadOutboxFromLocalStorage();
}

export async function clearOutboxOperations(opIds: string[]): Promise<void> {
  if (opIds.length === 0) return;
  const idSet = new Set(opIds);

  if (isIndexedDbAvailable()) {
    try {
      for (const opId of opIds) {
        await idbDelete(STORE_NAMES.syncOutbox, opId);
      }
    } catch {
      // ignore
    }
  }

  if (typeof window !== "undefined") {
    try {
      const remaining = loadOutboxFromLocalStorage().filter(
        (op) => !idSet.has(op.opId)
      );
      localStorage.setItem(OUTBOX_LS_KEY, JSON.stringify(remaining));
    } catch {
      // ignore
    }
  }
}

function compareIso(a?: string | null, b?: string | null): number {
  const ta = a ? Date.parse(a) : 0;
  const tb = b ? Date.parse(b) : 0;
  const safeA = Number.isFinite(ta) ? ta : 0;
  const safeB = Number.isFinite(tb) ? tb : 0;
  return safeA - safeB;
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function playlistTimestamp(p: CustomPlaylist): string {
  return p.updatedAt || p.createdAt || "1970-01-01T00:00:00.000Z";
}

/**
 * Deterministic item-level merge between local and remote states (FR-26).
 * - Concurrent edits to DIFFERENT playlists or favorites both survive.
 * - Track additions to the SAME playlist are unioned without dropping tracks.
 * - Rename vs rename or edit vs delete on the same playlist emits an explicit SyncConflictItem
 *   so no user change is silently overwritten.
 * - Remote playback checkpoints are NEVER blindly forced onto an active session; they are returned
 *   as `remoteCheckpointOffer` if from a different device and newer.
 */
export function mergeSyncStates(
  local: SyncableLibraryState,
  remote: SyncableLibraryState,
  options?: { localDeviceId?: string; isCurrentlyPlaying?: boolean }
): MergeResult {
  const conflicts: SyncConflictItem[] = [];

  // 1. Merge Favorite Tombstones + Favorites
  const mergedFavTombstones: Record<string, string> = {
    ...remote.favoriteTombstones,
  };
  for (const [id, deletedAt] of Object.entries(local.favoriteTombstones)) {
    if (!mergedFavTombstones[id] || compareIso(deletedAt, mergedFavTombstones[id]) > 0) {
      mergedFavTombstones[id] = deletedAt;
    }
  }

  const favUnion = new Set<string>([...remote.favorites, ...local.favorites]);
  const mergedFavorites: string[] = [];
  for (const id of favUnion) {
    const tombstone = mergedFavTombstones[id];
    const inLocal = local.favorites.includes(id);
    const inRemote = remote.favorites.includes(id);
    if (!tombstone) {
      mergedFavorites.push(id);
    } else if (inLocal && inRemote) {
      // Both sides currently have it favorited (re-favorited after an earlier delete)
      if (compareIso(local.updatedAt, tombstone) > 0 || compareIso(remote.updatedAt, tombstone) > 0) {
        mergedFavorites.push(id);
        delete mergedFavTombstones[id];
      }
    } else if (inLocal && !inRemote) {
      // Keep local favorite if local state was updated after the delete tombstone
      if (compareIso(local.updatedAt, tombstone) > 0) {
        mergedFavorites.push(id);
        delete mergedFavTombstones[id];
      }
    } else if (inRemote && !inLocal) {
      // Keep remote favorite if remote state was updated after the delete tombstone
      if (compareIso(remote.updatedAt, tombstone) > 0) {
        mergedFavorites.push(id);
        delete mergedFavTombstones[id];
      }
    }
  }

  // 2. Merge Playlist Tombstones + Playlists
  const mergedPlaylistTombstones: Record<string, string> = {
    ...remote.playlistTombstones,
  };
  for (const [id, deletedAt] of Object.entries(local.playlistTombstones)) {
    if (
      !mergedPlaylistTombstones[id] ||
      compareIso(deletedAt, mergedPlaylistTombstones[id]) > 0
    ) {
      mergedPlaylistTombstones[id] = deletedAt;
    }
  }

  const localPlaylistMap = new Map(local.playlists.map((p) => [p.id, p]));
  const remotePlaylistMap = new Map(remote.playlists.map((p) => [p.id, p]));
  const allPlaylistIds = new Set<string>([
    ...localPlaylistMap.keys(),
    ...remotePlaylistMap.keys(),
  ]);

  const mergedPlaylists: CustomPlaylist[] = [];

  for (const id of allPlaylistIds) {
    const lp = localPlaylistMap.get(id) ?? null;
    const rp = remotePlaylistMap.get(id) ?? null;
    const deletedAt = mergedPlaylistTombstones[id];

    if (lp && !rp) {
      if (deletedAt) {
        // Remote deleted it, local still has it
        if (compareIso(playlistTimestamp(lp), deletedAt) > 0) {
          // Local was edited AFTER deletion -> surface edit_vs_delete conflict & preserve local safely
          conflicts.push({
            conflictId: `conflict_pl_${id}`,
            domain: "playlists",
            entityId: id,
            entityName: lp.name,
            kind: "edit_vs_delete",
            localSummary: `Edited locally (${lp.trackIds.length} tracks)`,
            remoteSummary: "Deleted on another device",
            localValue: lp,
            remoteValue: null,
          });
          mergedPlaylists.push(lp);
        }
        // Else remote deletion is newer -> honor tombstone
      } else {
        // Created locally only -> keep!
        mergedPlaylists.push(lp);
      }
      continue;
    }

    if (!lp && rp) {
      if (deletedAt) {
        if (compareIso(playlistTimestamp(rp), deletedAt) > 0) {
          conflicts.push({
            conflictId: `conflict_pl_${id}`,
            domain: "playlists",
            entityId: id,
            entityName: rp.name,
            kind: "edit_vs_delete",
            localSummary: "Deleted locally",
            remoteSummary: `Edited on another device (${rp.trackIds.length} tracks)`,
            localValue: null,
            remoteValue: rp,
          });
          mergedPlaylists.push(rp);
        }
      } else {
        // Created remotely only -> keep!
        mergedPlaylists.push(rp);
      }
      continue;
    }

    if (lp && rp) {
      const sameName = lp.name === rp.name;
      const sameTheme = lp.theme === rp.theme;
      const sameTracks = arraysEqual(lp.trackIds, rp.trackIds);

      if (sameName && sameTheme && sameTracks && lp.coverImage === rp.coverImage) {
        mergedPlaylists.push(
          compareIso(playlistTimestamp(lp), playlistTimestamp(rp)) >= 0 ? lp : rp
        );
        continue;
      }

      // If both changed name differently, raise explicit conflict while preserving newer & unioned tracks
      if (!sameName) {
        conflicts.push({
          conflictId: `conflict_pl_${id}`,
          domain: "playlists",
          entityId: id,
          entityName: lp.name,
          kind: "edit_vs_edit",
          localSummary: `"${lp.name}" (${lp.trackIds.length} tracks)`,
          remoteSummary: `"${rp.name}" (${rp.trackIds.length} tracks)`,
          localValue: lp,
          remoteValue: rp,
        });
      }

      // Deterministic safe merge: keep newer metadata and preserve tracks from both devices
      const localNewer = compareIso(playlistTimestamp(lp), playlistTimestamp(rp)) >= 0;
      const primary = localNewer ? lp : rp;
      const secondary = localNewer ? rp : lp;
      const mergedTrackIds = [...primary.trackIds];
      const existingSet = new Set(mergedTrackIds);
      for (const tid of secondary.trackIds) {
        if (!existingSet.has(tid)) {
          mergedTrackIds.push(tid);
          existingSet.add(tid);
        }
      }

      mergedPlaylists.push({
        ...primary,
        trackIds: mergedTrackIds,
        updatedAt: new Date(
          Math.max(
            Date.parse(playlistTimestamp(lp)) || 0,
            Date.parse(playlistTimestamp(rp)) || 0
          )
        ).toISOString(),
      });
    }
  }

  // 3. Merge Metadata Overrides by trackId (newest updatedAt / higher revision wins)
  const overrideMap = new Map<string, MetadataOverride>();
  for (const ov of [...remote.metadataOverrides, ...local.metadataOverrides]) {
    const existing = overrideMap.get(ov.trackId);
    if (
      !existing ||
      ov.revision > existing.revision ||
      (ov.revision === existing.revision && compareIso(ov.updatedAt, existing.updatedAt) > 0)
    ) {
      overrideMap.set(ov.trackId, ov);
    }
  }

  // 4. Merge Focus Profiles by id (newest revision/updatedAt wins, honoring deletedAt)
  const profileMap = new Map<string, FocusProfile>();
  for (const fp of [...remote.focusProfiles, ...local.focusProfiles]) {
    const existing = profileMap.get(fp.id);
    if (
      !existing ||
      fp.revision > existing.revision ||
      (fp.revision === existing.revision && compareIso(fp.updatedAt, existing.updatedAt) > 0)
    ) {
      profileMap.set(fp.id, fp);
    }
  }

  // 5. Deduplicate Listening Events by eventId (keep bounded newest 500 for cloud)
  const eventMap = new Map<string, ListeningEvent>();
  for (const ev of [...remote.listeningEvents, ...local.listeningEvents]) {
    if (!eventMap.has(ev.eventId)) {
      eventMap.set(ev.eventId, ev);
    }
  }
  const mergedEvents = Array.from(eventMap.values())
    .sort((a, b) => compareIso(a.endedAt, b.endedAt))
    .slice(-500);

  // 6. Remote Resume Checkpoint Offer (FR-01: never override active playback)
  let remoteCheckpointOffer: PlaybackCheckpoint | null = null;
  if (
    remote.lastCheckpoint &&
    remote.lastCheckpoint.trackId &&
    remote.lastCheckpoint.deviceId !== options?.localDeviceId
  ) {
    const localCpTime = local.lastCheckpoint?.updatedAt ?? null;
    if (!localCpTime || compareIso(remote.lastCheckpoint.updatedAt, localCpTime) > 0) {
      remoteCheckpointOffer = remote.lastCheckpoint;
    }
  }

  const nextRevision = Math.max(local.revision, remote.revision) + 1;
  const effectiveCheckpoint =
    options?.isCurrentlyPlaying || !remoteCheckpointOffer
      ? local.lastCheckpoint
      : local.lastCheckpoint ?? remote.lastCheckpoint;

  return {
    merged: {
      revision: nextRevision,
      updatedAt: new Date().toISOString(),
      favorites: mergedFavorites,
      favoriteTombstones: mergedFavTombstones,
      playlists: mergedPlaylists,
      playlistTombstones: mergedPlaylistTombstones,
      metadataOverrides: Array.from(overrideMap.values()),
      focusProfiles: Array.from(profileMap.values()),
      lastCheckpoint: effectiveCheckpoint,
      listeningEvents: mergedEvents,
    },
    conflicts,
    remoteCheckpointOffer,
  };
}

/**
 * Applies an explicit user conflict resolution choice.
 */
export function applyConflictResolution(
  playlists: CustomPlaylist[],
  tombstones: Record<string, string>,
  conflict: SyncConflictItem,
  choice: "keep_local" | "keep_remote" | "keep_both"
): { playlists: CustomPlaylist[]; tombstones: Record<string, string> } {
  const nextPlaylists = playlists.filter((p) => p.id !== conflict.entityId);
  const nextTombstones = { ...tombstones };

  if (choice === "keep_local") {
    if (conflict.localValue) {
      nextPlaylists.push({
        ...conflict.localValue,
        updatedAt: new Date().toISOString(),
      });
      delete nextTombstones[conflict.entityId];
    } else {
      nextTombstones[conflict.entityId] = new Date().toISOString();
    }
  } else if (choice === "keep_remote") {
    if (conflict.remoteValue) {
      nextPlaylists.push({
        ...conflict.remoteValue,
        updatedAt: new Date().toISOString(),
      });
      delete nextTombstones[conflict.entityId];
    } else {
      nextTombstones[conflict.entityId] = new Date().toISOString();
    }
  } else {
    // keep_both: keep primary under original ID and duplicate the other as a copy
    delete nextTombstones[conflict.entityId];
    if (conflict.localValue) {
      nextPlaylists.push({
        ...conflict.localValue,
        updatedAt: new Date().toISOString(),
      });
    }
    if (conflict.remoteValue) {
      const copyId = `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      nextPlaylists.push({
        ...conflict.remoteValue,
        id: conflict.localValue ? copyId : conflict.remoteValue.id,
        name: conflict.localValue
          ? `${conflict.remoteValue.name} (Copy)`
          : conflict.remoteValue.name,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return { playlists: nextPlaylists, tombstones: nextTombstones };
}

/**
 * Computes bounded exponential backoff delay in milliseconds for sync retries.
 */
export function computeSyncBackoffMs(retryCount: number): number {
  const capped = Math.min(Math.max(0, retryCount), 6);
  return Math.min(60_000, 1_500 * Math.pow(2, capped));
}
