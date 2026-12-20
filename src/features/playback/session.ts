import {
  idbGet,
  idbGetAll,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type {
  PlaybackCheckpoint,
  QueueItem,
  ShuffleMode,
} from "@/data/schemas/v2";
import { loadLastPlayed } from "@/lib/storage";
import type { DriveTrack } from "@/types/music";

const KEY_DEVICE_ID = "tide_device_id_v1";
const KEY_SESSION_FALLBACK = "tide_playback_session_v2";
const KEY_PLAYBACK_PREFS = "tide_playback_prefs_v2";

export interface PlaybackPreferences {
  resumeEnabled: boolean;
  autoPlayOnResume: boolean;
  gaplessEnabled: boolean;
  shuffleMode: ShuffleMode;
}

const DEFAULT_PREFS: PlaybackPreferences = {
  resumeEnabled: true,
  autoPlayOnResume: false,
  gaplessEnabled: true,
  shuffleMode: "balanced",
};

export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const existing = localStorage.getItem(KEY_DEVICE_ID);
    if (existing && existing.length >= 6) return existing;
    const generated = `dev_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    localStorage.setItem(KEY_DEVICE_ID, generated);
    return generated;
  } catch {
    return "local_device";
  }
}

export function getDeviceLabel(): string {
  if (typeof navigator === "undefined") return "This device";
  const ua = navigator.userAgent || "";
  const w = window as unknown as { betiDesktop?: { isDesktop?: boolean } };
  if (w.betiDesktop?.isDesktop) return "BetiMusic Desktop";
  if (/android|iphone|ipad/i.test(ua)) return "Mobile Browser";
  if (/edg\//i.test(ua)) return "Edge Desktop";
  if (/chrome\//i.test(ua)) return "Chrome Desktop";
  return "Web Browser";
}

export const getSimpleDeviceLabel = getDeviceLabel;

export function loadPlaybackPreferences(): PlaybackPreferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFS };
  try {
    const raw = localStorage.getItem(KEY_PLAYBACK_PREFS);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<PlaybackPreferences>;
    const validMode =
      parsed.shuffleMode === "random" ||
      parsed.shuffleMode === "balanced" ||
      parsed.shuffleMode === "favorites_first"
        ? parsed.shuffleMode
        : DEFAULT_PREFS.shuffleMode;
    return {
      resumeEnabled:
        typeof parsed.resumeEnabled === "boolean"
          ? parsed.resumeEnabled
          : DEFAULT_PREFS.resumeEnabled,
      autoPlayOnResume:
        typeof parsed.autoPlayOnResume === "boolean"
          ? parsed.autoPlayOnResume
          : DEFAULT_PREFS.autoPlayOnResume,
      gaplessEnabled:
        typeof parsed.gaplessEnabled === "boolean"
          ? parsed.gaplessEnabled
          : DEFAULT_PREFS.gaplessEnabled,
      shuffleMode: validMode,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePlaybackPreferences(prefs: PlaybackPreferences): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY_PLAYBACK_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore quota error
  }
}

export function buildQueueItems(tracks: DriveTrack[]): QueueItem[] {
  return tracks.map((t, idx) => ({
    queueItemId: `${t.id}_${idx}`,
    trackId: t.id,
  }));
}

export async function savePlaybackCheckpoint(
  checkpoint: PlaybackCheckpoint
): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(KEY_SESSION_FALLBACK, JSON.stringify(checkpoint));
    } catch {
      // ignore
    }
  }
  if (isIndexedDbAvailable()) {
    try {
      await idbPut(STORE_NAMES.playbackSessions, checkpoint);
    } catch {
      // fallback already stored in localStorage
    }
  }
}

export async function loadLocalPlaybackCheckpoint(
  deviceId: string = getOrCreateDeviceId()
): Promise<PlaybackCheckpoint | null> {
  if (isIndexedDbAvailable()) {
    try {
      const exact = await idbGet<PlaybackCheckpoint>(
        STORE_NAMES.playbackSessions,
        deviceId
      );
      if (exact && exact.trackId) return exact;

      const all = await idbGetAll<PlaybackCheckpoint>(STORE_NAMES.playbackSessions);
      if (all.length > 0) {
        all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        if (all[0].trackId) return all[0];
      }
    } catch {
      // fall through to localStorage
    }
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(KEY_SESSION_FALLBACK);
      if (raw) {
        const parsed = JSON.parse(raw) as PlaybackCheckpoint;
        if (parsed && typeof parsed.trackId === "string") return parsed;
      }
    } catch {
      // fall through to v1 migration
    }
  }

  const legacy = loadLastPlayed();
  if (legacy && legacy.trackId) {
    return {
      deviceId,
      deviceLabel: getDeviceLabel(),
      trackId: legacy.trackId,
      positionSec: legacy.time,
      sourceContext: legacy.filter || "all",
      queue: [{ queueItemId: `${legacy.trackId}_0`, trackId: legacy.trackId }],
      currentQueueItemId: `${legacy.trackId}_0`,
      shuffleEnabled: false,
      shuffleMode: "balanced",
      shuffleSeed: 1,
      playedInCycleIds: [legacy.trackId],
      repeatMode: "off",
      playbackRate: 1,
      updatedAt: new Date(legacy.savedAt || Date.now()).toISOString(),
      revision: 1,
    };
  }

  return null;
}

export interface ResolvedResumeSession {
  track: DriveTrack;
  positionSec: number;
  queue: DriveTrack[];
  missingTrackCount: number;
  skippedMissingCount: number;
  checkpoint: PlaybackCheckpoint;
}

/**
 * Resolves a stored checkpoint against the live track catalog without crashing or dropping
 * the entire queue if one or more tracks were removed from Drive.
 */
export function resolveCheckpointAgainstLibrary(
  checkpoint: PlaybackCheckpoint,
  library: DriveTrack[]
): ResolvedResumeSession | null {
  if (!checkpoint.trackId || library.length === 0) return null;
  const byId = new Map(library.map((t) => [t.id, t]));

  const resolvedQueue: DriveTrack[] = [];
  let missingTrackCount = 0;
  for (const item of checkpoint.queue || []) {
    const found = byId.get(item.trackId);
    if (found) resolvedQueue.push(found);
    else missingTrackCount += 1;
  }

  let track = byId.get(checkpoint.trackId) || null;
  let positionSec = Math.max(0, checkpoint.positionSec || 0);

  if (!track) {
    missingTrackCount += 1;
    if (resolvedQueue.length === 0) return null;
    track = resolvedQueue[0];
    positionSec = 0;
  }

  const finalQueue = resolvedQueue.length > 0 ? resolvedQueue : [track];

  return {
    track,
    positionSec,
    queue: finalQueue,
    missingTrackCount,
    skippedMissingCount: missingTrackCount,
    checkpoint,
  };
}

export interface SessionConflict {
  local: PlaybackCheckpoint;
  remote: PlaybackCheckpoint;
}

/**
 * Detects when a remote device holds a distinct, differing playback session
 * so the UI can offer a choice rather than silently overriding local playback.
 */
export function detectSessionConflict(
  local: PlaybackCheckpoint | null,
  remote: PlaybackCheckpoint | null
): SessionConflict | null {
  if (!local || !remote) return null;
  if (!local.trackId || !remote.trackId) return null;
  if (local.deviceId === remote.deviceId) return null;

  const sameTrack = local.trackId === remote.trackId;
  const closePosition = Math.abs((local.positionSec || 0) - (remote.positionSec || 0)) <= 10;
  if (sameTrack && closePosition) return null;

  return { local, remote };
}
