import {
  idbGetAll,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type { ListeningEvent } from "@/data/schemas/v2";

export interface TrackAttemptInput {
  id: string;
  title: string;
  artist: string;
  durationSec?: number;
}

interface ActiveAttemptState {
  eventId: string;
  deviceId: string;
  trackId: string;
  trackTitleSnapshot: string;
  trackArtistSnapshot: string;
  sourceContext: string;
  startedAtMs: number;
  listenedMs: number;
  trackDurationMs: number;
  isPlaying: boolean;
  isBuffering: boolean;
  lastTickWallMs: number | null;
  lastMediaSec: number;
}

export function isQualifyingPlay(
  listenedMs: number,
  trackDurationMs?: number
): boolean {
  if (listenedMs >= 30_000) return true;
  if (trackDurationMs && trackDurationMs > 0 && trackDurationMs < 60_000) {
    return listenedMs >= trackDurationMs * 0.5;
  }
  return false;
}

export function isCompletedPlay(
  listenedMs: number,
  trackDurationMs: number | undefined,
  endedNaturally: boolean
): boolean {
  if (endedNaturally && isQualifyingPlay(listenedMs, trackDurationMs)) {
    return true;
  }
  if (trackDurationMs && trackDurationMs > 0) {
    return listenedMs >= trackDurationMs * 0.9;
  }
  return false;
}

/**
 * Pure playback event recorder (FR-21):
 * - Counts ONLY wall-clock time while actively playing and not buffering.
 * - Pause, buffering, and seek jumps NEVER inflate listenedMs.
 */
export class PlaybackEventRecorder {
  private readonly deviceId: string;
  private active: ActiveAttemptState | null = null;

  constructor(deviceId: string) {
    this.deviceId = deviceId;
  }

  hasActiveTrack(): boolean {
    return this.active !== null;
  }

  startAttempt(
    track: TrackAttemptInput,
    sourceContext: string,
    nowMs: number = Date.now()
  ): ListeningEvent | null {
    const previous = this.finalize("skipped", nowMs);
    this.active = {
      eventId: `evt_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      deviceId: this.deviceId,
      trackId: track.id,
      trackTitleSnapshot: track.title,
      trackArtistSnapshot: track.artist,
      sourceContext,
      startedAtMs: nowMs,
      listenedMs: 0,
      trackDurationMs:
        track.durationSec && track.durationSec > 0
          ? Math.round(track.durationSec * 1000)
          : 0,
      isPlaying: true,
      isBuffering: false,
      lastTickWallMs: nowMs,
      lastMediaSec: 0,
    };
    return previous;
  }

  startTrack(
    track: TrackAttemptInput,
    sourceContext: string,
    nowMs: number = Date.now()
  ): ListeningEvent | null {
    return this.startAttempt(track, sourceContext, nowMs);
  }

  private flushWallTime(nowMs: number): void {
    if (
      !this.active ||
      !this.active.isPlaying ||
      this.active.isBuffering ||
      this.active.lastTickWallMs === null
    ) {
      return;
    }
    const delta = nowMs - this.active.lastTickWallMs;
    if (delta > 0 && delta < 5 * 60 * 1000) {
      this.active.listenedMs += delta;
    }
    this.active.lastTickWallMs = nowMs;
  }

  setPlaying(
    playing: boolean,
    mediaSec?: number,
    nowMs: number = Date.now()
  ): void {
    if (!this.active) return;
    this.flushWallTime(nowMs);
    this.active.isPlaying = playing;
    if (typeof mediaSec === "number" && Number.isFinite(mediaSec)) {
      this.active.lastMediaSec = mediaSec;
    }
    this.active.lastTickWallMs =
      playing && !this.active.isBuffering ? nowMs : null;
  }

  onResume(nowMs: number = Date.now()): void {
    this.setPlaying(true, undefined, nowMs);
  }

  onPause(nowMs: number = Date.now()): void {
    this.setPlaying(false, undefined, nowMs);
  }

  setBuffering(
    buffering: boolean,
    mediaSec?: number,
    nowMs: number = Date.now()
  ): void {
    if (!this.active) return;
    this.flushWallTime(nowMs);
    this.active.isBuffering = buffering;
    if (typeof mediaSec === "number" && Number.isFinite(mediaSec)) {
      this.active.lastMediaSec = mediaSec;
    }
    this.active.lastTickWallMs =
      this.active.isPlaying && !buffering ? nowMs : null;
  }

  onBufferingStart(nowMs: number = Date.now()): void {
    this.setBuffering(true, undefined, nowMs);
  }

  onBufferingEnd(nowMs: number = Date.now()): void {
    this.setBuffering(false, undefined, nowMs);
  }

  onSeek(newMediaSec?: number, nowMs: number = Date.now()): void {
    if (!this.active) return;
    this.flushWallTime(nowMs);
    if (typeof newMediaSec === "number" && Number.isFinite(newMediaSec)) {
      this.active.lastMediaSec = newMediaSec;
    }
    if (this.active.isPlaying && !this.active.isBuffering) {
      this.active.lastTickWallMs = nowMs;
    }
  }

  onProgress(
    mediaSec: number,
    nowMs: number = Date.now(),
    durationSec?: number
  ): void {
    if (!this.active) return;
    if (durationSec && Number.isFinite(durationSec) && durationSec > 0) {
      this.active.trackDurationMs = Math.round(durationSec * 1000);
    }
    this.flushWallTime(nowMs);
    if (Number.isFinite(mediaSec)) {
      this.active.lastMediaSec = mediaSec;
    }
  }

  onTimeProgress(
    mediaSec: number,
    durationSec?: number,
    nowMs: number = Date.now()
  ): void {
    if (!this.active) return;
    if (durationSec && Number.isFinite(durationSec) && durationSec > 0) {
      this.active.trackDurationMs = Math.round(durationSec * 1000);
    }
    this.onProgress(mediaSec, nowMs);
  }

  finalize(
    reason: "completed" | "skipped" | "stopped" | "error",
    nowMs: number = Date.now()
  ): ListeningEvent | null {
    if (!this.active) return null;
    this.flushWallTime(nowMs);
    const attempt = this.active;
    this.active = null;

    if (attempt.listenedMs < 1000 && reason !== "error") {
      return null;
    }

    const durationMs = attempt.trackDurationMs || undefined;
    const endedNaturally = reason === "completed";
    const qualifyingPlay = isQualifyingPlay(attempt.listenedMs, durationMs);
    const completed = isCompletedPlay(
      attempt.listenedMs,
      durationMs,
      endedNaturally
    );

    return {
      eventId: attempt.eventId,
      deviceId: attempt.deviceId,
      trackId: attempt.trackId,
      trackTitleSnapshot: attempt.trackTitleSnapshot,
      trackArtistSnapshot: attempt.trackArtistSnapshot,
      startedAt: new Date(attempt.startedAtMs).toISOString(),
      endedAt: new Date(nowMs).toISOString(),
      listenedMs: Math.round(attempt.listenedMs),
      trackDurationMs: durationMs,
      qualifyingPlay,
      completed,
      result: completed ? "completed" : reason,
      sourceContext: attempt.sourceContext,
    };
  }
}

export async function recordListeningEvent(
  event: ListeningEvent
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    await idbPut(STORE_NAMES.listeningEvents, event);
  } catch {
    // non-fatal
  }
}

export const persistListeningEvent = recordListeningEvent;

export async function listPersistedListeningEvents(): Promise<ListeningEvent[]> {
  if (!isIndexedDbAvailable()) return [];
  try {
    const all = await idbGetAll<ListeningEvent>(STORE_NAMES.listeningEvents);
    return all.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  } catch {
    return [];
  }
}
