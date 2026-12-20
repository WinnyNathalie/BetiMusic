import {
  idbDelete,
  idbGetAll,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type { DownloadJob, DownloadJobStatus } from "@/data/schemas/v2";
import {
  clearAllOfflineTracks,
  isOfflineCacheSupported,
  listOfflineTrackIds,
  removeTrackOffline,
} from "@/lib/offlineCache";
import { loadOfflineTracksMeta, saveOfflineTracksMeta } from "@/lib/storage";
import type { DriveTrack } from "@/types/music";

const OFFLINE_CACHE_NAME = "betimusic-offline-v1";
const KEY_PREFIX = "/offline-audio/";
const SOFT_LIMIT_LS_KEY = "betimusic_offline_limit_mb_v2";
const AUTO_FAV_LS_KEY = "betimusic_auto_download_fav_v2";

export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number | null;
  offlineAudioBytes: number;
  softLimitMb: number;
  overSoftLimit: boolean;
}

export interface DownloadManagerSnapshot {
  jobs: DownloadJob[];
  completedTrackIds: string[];
  staleTrackIds: string[];
  activeCount: number;
  queuedCount: number;
  failedCount: number;
  storage: StorageEstimateInfo;
  autoDownloadFavorites: boolean;
}

export type DownloadListener = (snapshot: DownloadManagerSnapshot) => void;

export interface DownloadBackendAdapter {
  isSupported: () => boolean;
  listCachedIds: () => Promise<string[]>;
  downloadTrackBytes: (
    track: DriveTrack,
    signal: AbortSignal,
    onProgress: (downloaded: number, total: number | null) => void
  ) => Promise<{ bytes: number }>;
  removeCachedTrack: (trackId: string) => Promise<void>;
  clearAllCachedTracks: () => Promise<void>;
  estimateBrowserStorage: () => Promise<{ usage: number; quota: number | null }>;
}

function getCacheUrl(trackId: string): string {
  return `${window.location.origin}${KEY_PREFIX}${encodeURIComponent(trackId)}`;
}

const defaultBrowserAdapter: DownloadBackendAdapter = {
  isSupported: () => isOfflineCacheSupported(),
  listCachedIds: () => listOfflineTrackIds(),
  async downloadTrackBytes(track, signal, onProgress) {
    if (!isOfflineCacheSupported()) {
      throw new Error("Offline storage is not supported on this browser.");
    }
    const res = await fetch(`/api/stream/${encodeURIComponent(track.id)}`, {
      cache: "no-store",
      signal,
    });
    if (!res.ok) {
      throw new Error(`Download failed (HTTP ${res.status}).`);
    }

    const headerLen = Number(res.headers.get("content-length"));
    const trackSize = track.size ?? 0;
    const totalBytes: number | null =
      Number.isFinite(headerLen) && headerLen > 0
        ? headerLen
        : trackSize > 0
        ? trackSize
        : null;

    let blob: Blob;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          onProgress(received, totalBytes);
        }
      }
      blob = new Blob(chunks as BlobPart[], {
        type:
          res.headers.get("content-type") || track.mimeType || "audio/mpeg",
      });
    } else {
      blob = await res.blob();
      onProgress(blob.size, totalBytes ?? blob.size);
    }

    if (signal.aborted) {
      throw new DOMException("Download canceled", "AbortError");
    }

    const cache = await caches.open(OFFLINE_CACHE_NAME);
    await cache.put(
      getCacheUrl(track.id),
      new Response(blob, {
        status: 200,
        headers: {
          "Content-Type": blob.type || track.mimeType || "audio/mpeg",
          "Content-Length": String(blob.size),
        },
      })
    );

    const existing = loadOfflineTracksMeta().filter((t) => t.id !== track.id);
    saveOfflineTracksMeta([track, ...existing]);
    return { bytes: blob.size };
  },
  removeCachedTrack: (trackId) => removeTrackOffline(trackId),
  clearAllCachedTracks: () => clearAllOfflineTracks(),
  async estimateBrowserStorage() {
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.estimate === "function"
    ) {
      try {
        const est = await navigator.storage.estimate();
        return {
          usage: typeof est.usage === "number" ? est.usage : 0,
          quota: typeof est.quota === "number" ? est.quota : null,
        };
      } catch {
        // ignore
      }
    }
    return { usage: 0, quota: null };
  },
};

export function loadOfflineSoftLimitMb(): number {
  if (typeof window === "undefined") return 500;
  const raw = Number(localStorage.getItem(SOFT_LIMIT_LS_KEY));
  return Number.isFinite(raw) && raw >= 50 && raw <= 10_000 ? raw : 500;
}

export function saveOfflineSoftLimitMb(mb: number): void {
  if (typeof window === "undefined") return;
  const clamped = Math.max(50, Math.min(10_000, Math.round(mb)));
  try {
    localStorage.setItem(SOFT_LIMIT_LS_KEY, String(clamped));
  } catch {
    // ignore
  }
}

export function loadAutoDownloadFavorites(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(AUTO_FAV_LS_KEY) === "1";
}

export function saveAutoDownloadFavorites(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(AUTO_FAV_LS_KEY, enabled ? "1" : "0");
  } catch {
    // ignore
  }
}

function getSourceVersion(track: DriveTrack): string {
  return `${track.modifiedTime || "unknown"}_${track.size || 0}`;
}

/**
 * Bounded Offline Download Manager (FR-25).
 * - Concurrency limit = 2 (default)
 * - Deduplicates by trackId + sourceVersion
 * - Never marks partial/canceled/failed jobs as completed
 * - Reconciles metadata with actual Cache API bytes on startup
 * - Removing local copy ONLY deletes local Cache API bytes (never Drive files)
 */
export class OfflineDownloadManager {
  private readonly concurrency: number;
  private readonly adapter: DownloadBackendAdapter;
  private jobs = new Map<string, DownloadJob>(); // keyed by trackId
  private trackLookup = new Map<string, DriveTrack>();
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<DownloadListener>();
  private runningCount = 0;
  private softLimitMb = 500;
  private autoDownloadFavorites = false;
  private lastBrowserEstimate: { usage: number; quota: number | null } = {
    usage: 0,
    quota: null,
  };

  constructor(options?: {
    concurrency?: number;
    adapter?: DownloadBackendAdapter;
  }) {
    this.concurrency = Math.max(1, Math.min(4, options?.concurrency ?? 2));
    this.adapter = options?.adapter ?? defaultBrowserAdapter;
    this.softLimitMb = loadOfflineSoftLimitMb();
    this.autoDownloadFavorites = loadAutoDownloadFavorites();
  }

  subscribe(listener: DownloadListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  setTrackCatalog(tracks: DriveTrack[]): void {
    this.trackLookup.clear();
    for (const t of tracks) {
      this.trackLookup.set(t.id, t);
    }
    this.emit();
  }

  setSoftLimitMb(mb: number): void {
    this.softLimitMb = Math.max(50, Math.min(10_000, Math.round(mb)));
    saveOfflineSoftLimitMb(this.softLimitMb);
    this.emit();
  }

  setAutoDownloadFavorites(enabled: boolean): void {
    this.autoDownloadFavorites = enabled;
    saveAutoDownloadFavorites(enabled);
    this.emit();
  }

  async initialize(tracks: DriveTrack[]): Promise<DownloadManagerSnapshot> {
    this.setTrackCatalog(tracks);

    const [persistedJobs, cachedIds, estimate] = await Promise.all([
      this.loadPersistedJobs(),
      this.adapter.listCachedIds(),
      this.adapter.estimateBrowserStorage(),
    ]);

    this.lastBrowserEstimate = estimate;
    const cachedSet = new Set(cachedIds);
    this.jobs.clear();

    for (const job of persistedJobs) {
      if (job.status === "completed") {
        if (cachedSet.has(job.trackId)) {
          this.jobs.set(job.trackId, job);
        } else {
          // Cache bytes missing -> reconcile so UI never claims offline availability falsely
          await this.deletePersistedJob(job.id);
        }
      } else if (job.status === "downloading" || job.status === "queued") {
        // Interrupted across restart: reset cleanly to failed/retryable without fake partial resume
        const recovered: DownloadJob = {
          ...job,
          status: "failed",
          bytesDownloaded: 0,
          error: "Download interrupted before completion. Tap Retry to restart.",
          updatedAt: new Date().toISOString(),
        };
        this.jobs.set(job.trackId, recovered);
        await this.persistJob(recovered);
      } else {
        this.jobs.set(job.trackId, job);
      }
    }

    // Also include legacy v1 cached tracks that didn't have a v2 DownloadJob yet
    for (const trackId of cachedIds) {
      if (!this.jobs.has(trackId)) {
        const matched = this.trackLookup.get(trackId);
        const now = new Date().toISOString();
        const legacyJob: DownloadJob = {
          id: `dl_${trackId}`,
          trackId,
          sourceVersion: matched ? getSourceVersion(matched) : "legacy",
          status: "completed",
          bytesDownloaded: matched?.size || 0,
          bytesTotal: matched?.size || null,
          pinned: true,
          createdAt: now,
          updatedAt: now,
        };
        this.jobs.set(trackId, legacyJob);
        await this.persistJob(legacyJob);
      }
    }

    this.emit();
    return this.getSnapshot();
  }

  getSnapshot(): DownloadManagerSnapshot {
    const allJobs = Array.from(this.jobs.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    const completedTrackIds: string[] = [];
    const staleTrackIds: string[] = [];
    let offlineAudioBytes = 0;
    let activeCount = 0;
    let queuedCount = 0;
    let failedCount = 0;

    for (const job of allJobs) {
      if (job.status === "completed") {
        completedTrackIds.push(job.trackId);
        offlineAudioBytes += job.bytesDownloaded || job.bytesTotal || 0;
        const catalogTrack = this.trackLookup.get(job.trackId);
        if (
          catalogTrack &&
          job.sourceVersion !== "legacy" &&
          job.sourceVersion !== getSourceVersion(catalogTrack)
        ) {
          staleTrackIds.push(job.trackId);
        }
      } else if (job.status === "downloading") {
        activeCount += 1;
      } else if (job.status === "queued") {
        queuedCount += 1;
      } else if (job.status === "failed") {
        failedCount += 1;
      }
    }

    const softLimitBytes = this.softLimitMb * 1024 * 1024;
    return {
      jobs: allJobs,
      completedTrackIds,
      staleTrackIds,
      activeCount,
      queuedCount,
      failedCount,
      storage: {
        usageBytes: this.lastBrowserEstimate.usage,
        quotaBytes: this.lastBrowserEstimate.quota,
        offlineAudioBytes,
        softLimitMb: this.softLimitMb,
        overSoftLimit: offlineAudioBytes >= softLimitBytes,
      },
      autoDownloadFavorites: this.autoDownloadFavorites,
    };
  }

  getJobForTrack(trackId: string): DownloadJob | null {
    return this.jobs.get(trackId) ?? null;
  }

  enqueueTracks(tracks: DriveTrack[]): { enqueued: number; skipped: number; quotaBlocked: number } {
    if (!this.adapter.isSupported()) {
      return { enqueued: 0, skipped: tracks.length, quotaBlocked: 0 };
    }

    let enqueued = 0;
    let skipped = 0;
    let quotaBlocked = 0;
    const snap = this.getSnapshot();
    let projectedBytes = snap.storage.offlineAudioBytes;
    const softLimitBytes = this.softLimitMb * 1024 * 1024;

    for (const track of tracks) {
      this.trackLookup.set(track.id, track);
      const version = getSourceVersion(track);
      const existing = this.jobs.get(track.id);

      // Deduplicate already queued/downloading or up-to-date completed
      if (
        existing &&
        (existing.status === "queued" ||
          existing.status === "downloading" ||
          (existing.status === "completed" && existing.sourceVersion === version))
      ) {
        skipped += 1;
        continue;
      }

      const trackSize = track.size ?? 0;
      const estTrackBytes = trackSize > 0 ? trackSize : 4 * 1024 * 1024;
      if (projectedBytes + estTrackBytes > softLimitBytes) {
        const failedQuota: DownloadJob = {
          id: `dl_${track.id}`,
          trackId: track.id,
          sourceVersion: version,
          status: "failed",
          bytesDownloaded: 0,
          bytesTotal: track.size || null,
          pinned: true,
          error: `Soft offline storage limit (${this.softLimitMb} MB) reached.`,
          createdAt: existing?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        this.jobs.set(track.id, failedQuota);
        void this.persistJob(failedQuota);
        quotaBlocked += 1;
        continue;
      }

      projectedBytes += estTrackBytes;
      const now = new Date().toISOString();
      const job: DownloadJob = {
        id: `dl_${track.id}`,
        trackId: track.id,
        sourceVersion: version,
        status: "queued",
        bytesDownloaded: 0,
        bytesTotal: track.size || null,
        pinned: true,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      this.jobs.set(track.id, job);
      void this.persistJob(job);
      enqueued += 1;
    }

    this.emit();
    this.pumpQueue();
    return { enqueued, skipped, quotaBlocked };
  }

  cancelTrack(trackId: string): void {
    const controller = this.controllers.get(trackId);
    if (controller) {
      controller.abort();
      this.controllers.delete(trackId);
    }
    const existing = this.jobs.get(trackId);
    if (
      existing &&
      (existing.status === "queued" || existing.status === "downloading")
    ) {
      const canceled: DownloadJob = {
        ...existing,
        status: "canceled",
        bytesDownloaded: 0,
        error: undefined,
        updatedAt: new Date().toISOString(),
      };
      this.jobs.set(trackId, canceled);
      void this.persistJob(canceled);
      this.emit();
    }
  }

  retryTrack(trackId: string): void {
    const track = this.trackLookup.get(trackId);
    if (!track) return;
    const existing = this.jobs.get(trackId);
    if (existing && existing.status === "completed") return;

    const now = new Date().toISOString();
    const job: DownloadJob = {
      id: `dl_${trackId}`,
      trackId,
      sourceVersion: getSourceVersion(track),
      status: "queued",
      bytesDownloaded: 0,
      bytesTotal: track.size || null,
      pinned: true,
      error: undefined,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    this.jobs.set(trackId, job);
    void this.persistJob(job);
    this.emit();
    this.pumpQueue();
  }

  async removeLocalTrack(trackId: string): Promise<void> {
    this.cancelTrack(trackId);
    await this.adapter.removeCachedTrack(trackId);
    const existing = this.jobs.get(trackId);
    this.jobs.delete(trackId);
    if (existing) {
      await this.deletePersistedJob(existing.id);
    }
    this.lastBrowserEstimate = await this.adapter.estimateBrowserStorage();
    this.emit();
  }

  async clearAllLocalDownloads(): Promise<void> {
    for (const [trackId, controller] of this.controllers.entries()) {
      controller.abort();
      this.controllers.delete(trackId);
    }
    await this.adapter.clearAllCachedTracks();
    for (const job of this.jobs.values()) {
      await this.deletePersistedJob(job.id);
    }
    this.jobs.clear();
    this.lastBrowserEstimate = await this.adapter.estimateBrowserStorage();
    this.emit();
  }

  private pumpQueue(): void {
    while (this.runningCount < this.concurrency) {
      const nextJob = Array.from(this.jobs.values()).find(
        (j) => j.status === "queued"
      );
      if (!nextJob) break;
      void this.runJob(nextJob);
    }
  }

  private async runJob(job: DownloadJob): Promise<void> {
    const track = this.trackLookup.get(job.trackId);
    if (!track) {
      const failed: DownloadJob = {
        ...job,
        status: "failed",
        error: "Track metadata unavailable.",
        updatedAt: new Date().toISOString(),
      };
      this.jobs.set(job.trackId, failed);
      await this.persistJob(failed);
      this.emit();
      return;
    }

    this.runningCount += 1;
    const controller = new AbortController();
    this.controllers.set(job.trackId, controller);

    const activeJob: DownloadJob = {
      ...job,
      status: "downloading",
      bytesDownloaded: 0,
      error: undefined,
      updatedAt: new Date().toISOString(),
    };
    this.jobs.set(job.trackId, activeJob);
    await this.persistJob(activeJob);
    this.emit();

    let lastProgressEmit = 0;

    try {
      const result = await this.adapter.downloadTrackBytes(
        track,
        controller.signal,
        (downloaded, total) => {
          const cur = this.jobs.get(job.trackId);
          if (!cur || cur.status !== "downloading") return;
          cur.bytesDownloaded = downloaded;
          cur.bytesTotal = total;
          const now = Date.now();
          if (now - lastProgressEmit >= 120) {
            lastProgressEmit = now;
            this.emit();
          }
        }
      );

      if (controller.signal.aborted) {
        throw new DOMException("Download canceled", "AbortError");
      }

      const completed: DownloadJob = {
        ...activeJob,
        status: "completed",
        bytesDownloaded: result.bytes,
        bytesTotal: result.bytes,
        error: undefined,
        updatedAt: new Date().toISOString(),
      };
      this.jobs.set(job.trackId, completed);
      await this.persistJob(completed);
      this.lastBrowserEstimate = await this.adapter.estimateBrowserStorage();
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError");
      const status: DownloadJobStatus = isAbort ? "canceled" : "failed";
      const current = this.jobs.get(job.trackId);
      if (current) {
        const updated: DownloadJob = {
          ...current,
          status,
          bytesDownloaded: 0,
          error: isAbort
            ? undefined
            : err instanceof Error
            ? err.message
            : "Download failed.",
          updatedAt: new Date().toISOString(),
        };
        this.jobs.set(job.trackId, updated);
        await this.persistJob(updated);
      }
    } finally {
      this.controllers.delete(job.trackId);
      this.runningCount = Math.max(0, this.runningCount - 1);
      this.emit();
      this.pumpQueue();
    }
  }

  private async loadPersistedJobs(): Promise<DownloadJob[]> {
    if (!isIndexedDbAvailable()) return [];
    try {
      return await idbGetAll<DownloadJob>(STORE_NAMES.downloadJobs);
    } catch {
      return [];
    }
  }

  private async persistJob(job: DownloadJob): Promise<void> {
    if (!isIndexedDbAvailable()) return;
    try {
      await idbPut(STORE_NAMES.downloadJobs, job);
    } catch {
      // ignore
    }
  }

  private async deletePersistedJob(id: string): Promise<void> {
    if (!isIndexedDbAvailable()) return;
    try {
      await idbDelete(STORE_NAMES.downloadJobs, id);
    } catch {
      // ignore
    }
  }
}

export const downloadManager = new OfflineDownloadManager({ concurrency: 2 });
