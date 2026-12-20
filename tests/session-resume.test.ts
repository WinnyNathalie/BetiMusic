import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetBetiDbConnection } from "@/data/indexedDb/betiDb";
import type { PlaybackCheckpoint } from "@/data/schemas/v2";
import {
  detectSessionConflict,
  loadLocalPlaybackCheckpoint,
  resolveCheckpointAgainstLibrary,
  savePlaybackCheckpoint,
} from "@/features/playback/session";
import type { DriveTrack } from "@/types/music";

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, "window", {
    value: { localStorage: mockStorage, innerWidth: 1280 },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
}

const LIB: DriveTrack[] = [
  { id: "a", name: "A.mp3", title: "Track A", artist: "Artist 1", mimeType: "audio/mpeg" },
  { id: "b", name: "B.mp3", title: "Track B", artist: "Artist 2", mimeType: "audio/mpeg" },
  { id: "c", name: "C.mp3", title: "Track C", artist: "Artist 3", mimeType: "audio/mpeg" },
];

describe("Smart Resume Session Checkpoint (FR-01)", () => {
  beforeEach(async () => {
    installMemoryLocalStorage();
    resetBetiDbConnection();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("betimusic_v2");
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it("persists and restores playback checkpoint with queue, position, shuffle, and repeat", async () => {
    const checkpoint: PlaybackCheckpoint = {
      deviceId: "dev_laptop_1",
      deviceLabel: "Windows Desktop",
      trackId: "b",
      positionSec: 155,
      sourceContext: "late-night",
      queue: [
        { queueItemId: "q1", trackId: "a" },
        { queueItemId: "q2", trackId: "b" },
        { queueItemId: "q3", trackId: "c" },
      ],
      currentQueueItemId: "q2",
      shuffleEnabled: true,
      shuffleMode: "balanced",
      shuffleSeed: 777,
      playedInCycleIds: ["a", "b"],
      repeatMode: "all",
      playbackRate: 1.1,
      updatedAt: "2026-12-19T09:00:00.000Z",
      revision: 3,
    };

    await savePlaybackCheckpoint(checkpoint);
    const loaded = await loadLocalPlaybackCheckpoint("dev_laptop_1");
    expect(loaded).not.toBeNull();
    expect(loaded!.positionSec).toBe(155);
    expect(loaded!.shuffleMode).toBe("balanced");
    expect(loaded!.queue).toHaveLength(3);

    const resolved = resolveCheckpointAgainstLibrary(loaded!, LIB);
    expect(resolved?.track.id).toBe("b");
    expect(resolved?.positionSec).toBe(155);
    expect(resolved?.queue.map((t) => t.id)).toEqual(["a", "b", "c"]);
  });

  it("gracefully skips missing tracks without crashing or wiping the surviving queue", () => {
    const checkpoint: PlaybackCheckpoint = {
      deviceId: "dev_1",
      trackId: "deleted-song",
      positionSec: 88,
      sourceContext: "all",
      queue: [
        { queueItemId: "q1", trackId: "deleted-song" },
        { queueItemId: "q2", trackId: "b" },
        { queueItemId: "q3", trackId: "c" },
      ],
      currentQueueItemId: "q1",
      shuffleEnabled: false,
      shuffleMode: "random",
      shuffleSeed: 1,
      playedInCycleIds: [],
      repeatMode: "off",
      playbackRate: 1,
      updatedAt: "2026-12-19T09:00:00.000Z",
      revision: 1,
    };

    const resolved = resolveCheckpointAgainstLibrary(checkpoint, LIB);
    expect(resolved).not.toBeNull();
    expect(resolved!.track.id).toBe("b");
    expect(resolved!.positionSec).toBe(0);
    expect(resolved!.queue.map((t) => t.id)).toEqual(["b", "c"]);
    expect(resolved!.skippedMissingCount).toBeGreaterThan(0);
  });

  it("detects cross-device session conflicts instead of silently overriding local playback", () => {
    const local: PlaybackCheckpoint = {
      deviceId: "dev_laptop",
      deviceLabel: "Windows Desktop",
      trackId: "a",
      positionSec: 45,
      sourceContext: "all",
      queue: [],
      currentQueueItemId: null,
      shuffleEnabled: false,
      shuffleMode: "balanced",
      shuffleSeed: 1,
      playedInCycleIds: [],
      repeatMode: "off",
      playbackRate: 1,
      updatedAt: "2026-12-19T09:10:00.000Z",
      revision: 2,
    };
    const remote: PlaybackCheckpoint = {
      ...local,
      deviceId: "dev_phone",
      deviceLabel: "Mobile Web",
      trackId: "c",
      positionSec: 120,
      updatedAt: "2026-12-19T09:12:00.000Z",
    };

    expect(detectSessionConflict(local, remote)).not.toBeNull();
    expect(detectSessionConflict(local, local)).toBeNull();
  });
});
