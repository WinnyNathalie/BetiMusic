import { describe, expect, it, vi } from "vitest";
import {
  OfflineDownloadManager,
  type DownloadBackendAdapter,
} from "@/features/downloads/downloadManager";
import type { DriveTrack } from "@/types/music";

function makeTrack(id: string, size = 1024 * 1024, modifiedTime = "2026-12-19T00:00:00Z"): DriveTrack {
  return {
    id,
    name: `${id}.mp3`,
    title: `Song ${id}`,
    artist: "Artist",
    mimeType: "audio/mpeg",
    size,
    createdTime: "2026-12-18T00:00:00Z",
    modifiedTime,
  };
}

describe("FR-25 Offline Download Manager", () => {
  it("keeps the saved revision available after a failed refresh, then replaces it on success", async () => {
    let attempts = 0;
    const adapter: DownloadBackendAdapter = {
      isSupported: () => true,
      listCachedIds: async () => ["saved"],
      async downloadTrackBytes(t) {
        if (++attempts === 1) throw new Error("Interrupted");
        return { bytes: t.size! };
      },
      removeCachedTrack: async () => {},
      clearAllCachedTracks: async () => {},
      estimateBrowserStorage: async () => ({ usage: 10, quota: 10000 }),
    };
    const mgr = new OfflineDownloadManager({ adapter });
    await mgr.initialize([makeTrack("saved", 10, "old")]);
    mgr.setTrackCatalog([makeTrack("saved", 20, "new")]);
    const refresh = () => new Promise<void>(resolve => {
      mgr.retryTrack("saved");
      const stop = mgr.subscribe(snapshot => {
        if (!snapshot.activeCount && !snapshot.queuedCount) {
          queueMicrotask(() => { stop(); resolve(); });
        }
      });
    });
    await refresh();
    expect(mgr.getSnapshot().completedTrackIds).toContain("saved");
    expect(mgr.getSnapshot().staleTrackIds).toContain("saved");
    expect(mgr.getSnapshot().storage.offlineAudioBytes).toBe(10);
    await refresh();
    expect(mgr.getSnapshot().staleTrackIds).toEqual([]);
    expect(mgr.getSnapshot().storage.offlineAudioBytes).toBe(20);
    expect(attempts).toBe(2);
  });

  it("enforces bounded concurrency=2, deduplicates, and marks completed tracks", async () => {
    const cached = new Set<string>();
    let activeNow = 0;
    let maxConcurrent = 0;

    const adapter: DownloadBackendAdapter = {
      isSupported: () => true,
      listCachedIds: async () => Array.from(cached),
      async downloadTrackBytes(track, signal, onProgress) {
        const size = track.size ?? 0;
        activeNow += 1;
        maxConcurrent = Math.max(maxConcurrent, activeNow);
        onProgress(size / 2, size);
        await new Promise((r) => setTimeout(r, 20));
        activeNow -= 1;
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        cached.add(track.id);
        onProgress(size, size);
        return { bytes: size };
      },
      removeCachedTrack: async (id) => {
        cached.delete(id);
      },
      clearAllCachedTracks: async () => {
        cached.clear();
      },
      estimateBrowserStorage: async () => ({ usage: 0, quota: 1_000_000_000 }),
    };

    const mgr = new OfflineDownloadManager({ concurrency: 2, adapter });
    const tracks = [makeTrack("a"), makeTrack("b"), makeTrack("c"), makeTrack("d")];
    await mgr.initialize(tracks);

    const res1 = mgr.enqueueTracks(tracks);
    expect(res1.enqueued).toBe(4);
    // Duplicate enqueue while queued/downloading should be skipped
    const resDup = mgr.enqueueTracks([tracks[0]]);
    expect(resDup.skipped).toBe(1);

    await vi.waitFor(() => {
      const { activeCount, queuedCount } = mgr.getSnapshot();
      expect(activeCount + queuedCount).toBe(0);
    }, { timeout: 3000 });

    const snap = mgr.getSnapshot();
    expect(maxConcurrent).toBeLessThanOrEqual(2);
    expect(snap.completedTrackIds).toHaveLength(4);
    expect(snap.failedCount).toBe(0);

    // Stale detection when modifiedTime changes on Drive
    mgr.setTrackCatalog([makeTrack("a", 1024 * 1024, "2026-12-20T00:00:00Z"), tracks[1], tracks[2], tracks[3]]);
    expect(mgr.getSnapshot().staleTrackIds).toContain("a");

    // Removing local copy only updates local cache
    await mgr.removeLocalTrack("a");
    expect(cached.has("a")).toBe(false);
    expect(mgr.getSnapshot().completedTrackIds).not.toContain("a");
  });

  it("never marks canceled or failed downloads as completed", async () => {
    const adapter: DownloadBackendAdapter = {
      isSupported: () => true,
      listCachedIds: async () => [],
      async downloadTrackBytes(track, signal) {
        if (track.id === "fail") {
          throw new Error("Network timeout");
        }
        await new Promise((r) => setTimeout(r, 40));
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        return { bytes: track.size ?? 0 };
      },
      removeCachedTrack: async () => {},
      clearAllCachedTracks: async () => {},
      estimateBrowserStorage: async () => ({ usage: 0, quota: 1_000_000_000 }),
    };

    const mgr = new OfflineDownloadManager({ concurrency: 2, adapter });
    const tracks = [makeTrack("fail"), makeTrack("cancelme")];
    await mgr.initialize(tracks);
    mgr.enqueueTracks(tracks);
    mgr.cancelTrack("cancelme");

    await vi.waitFor(() => {
      const { activeCount, queuedCount } = mgr.getSnapshot();
      expect(activeCount + queuedCount).toBe(0);
    }, { timeout: 3000 });

    const snap = mgr.getSnapshot();
    expect(snap.completedTrackIds).toHaveLength(0);
    expect(mgr.getJobForTrack("fail")?.status).toBe("failed");
    expect(mgr.getJobForTrack("cancelme")?.status).toBe("canceled");
  });
});
