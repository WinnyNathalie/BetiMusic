import { describe, expect, it } from "vitest";
import {
  createQueueItems,
  insertTrackNextInQueue,
  removeQueueItemById,
  reorderQueueItems,
  resolveQueueTracks,
} from "@/features/playback/queue";
import {
  generateShuffleOrder,
  pickNextInShuffleCycle,
} from "@/features/playback/shuffle";
import type { DriveTrack } from "@/types/music";

function makeTrack(id: string, artist: string): DriveTrack {
  return {
    id,
    name: `${artist} - ${id}.mp3`,
    title: id,
    artist,
    mimeType: "audio/mpeg",
  };
}

const SAMPLE_TRACKS: DriveTrack[] = [
  makeTrack("t1", "Bernadya"),
  makeTrack("t2", "Bernadya"),
  makeTrack("t3", "Bernadya"),
  makeTrack("t4", "Lewis Capaldi"),
  makeTrack("t5", "Lewis Capaldi"),
  makeTrack("t6", "Tulus"),
  makeTrack("t7", "Raisa"),
  makeTrack("t8", "NIKI"),
];

describe("Smart Shuffle Engine (FR-09)", () => {
  it("plays every eligible track exactly once per cycle before starting a new cycle", () => {
    let seed = 42;
    let played: string[] = [];
    let currentId: string | null = null;
    const cycleHits: string[] = [];

    for (let i = 0; i < SAMPLE_TRACKS.length; i += 1) {
      const pick = pickNextInShuffleCycle({
        queue: SAMPLE_TRACKS,
        currentTrackId: currentId,
        mode: "random",
        seed,
        playedInCycleIds: played,
      });
      expect(pick).not.toBeNull();
      cycleHits.push(pick!.track.id);
      played = pick!.nextPlayedInCycleIds;
      seed = pick!.nextSeed;
      currentId = pick!.track.id;
      expect(pick!.startedNewCycle).toBe(false);
    }

    expect(new Set(cycleHits).size).toBe(SAMPLE_TRACKS.length);

    // Next pick rolls over to a new cycle cleanly
    const rollover = pickNextInShuffleCycle({
      queue: SAMPLE_TRACKS,
      currentTrackId: currentId,
      mode: "random",
      seed,
      playedInCycleIds: played,
    });
    expect(rollover?.startedNewCycle).toBe(true);
    expect(rollover?.track.id).not.toBe(currentId);
  });

  it("Balanced mode avoids consecutive tracks by the same artist when alternatives exist", () => {
    const order = generateShuffleOrder({
      tracks: SAMPLE_TRACKS,
      mode: "balanced",
      seed: 1337,
    });
    expect(order).toHaveLength(SAMPLE_TRACKS.length);

    let adjacentSameArtist = 0;
    for (let i = 1; i < order.length; i += 1) {
      if (order[i].artist === order[i - 1].artist) adjacentSameArtist += 1;
    }
    expect(adjacentSameArtist).toBe(0);
  });

  it("Favorites First weights favorites earlier without starving non-favorites", () => {
    const favs = new Set(["t6", "t7", "t8"]);
    const order = generateShuffleOrder({
      tracks: SAMPLE_TRACKS,
      mode: "favorites_first",
      seed: 99,
      favoriteIds: favs,
    });

    expect(order).toHaveLength(SAMPLE_TRACKS.length);
    const firstFourFavCount = order.slice(0, 4).filter((t) => favs.has(t.id)).length;
    expect(firstFourFavCount).toBeGreaterThanOrEqual(2);
    // All non-favorites still present once
    const nonFavIds = order.filter((t) => !favs.has(t.id)).map((t) => t.id);
    expect(new Set(nonFavIds).size).toBe(5);
  });

  it("restores the exact same order given the same seed and cycle state", () => {
    const a = generateShuffleOrder({
      tracks: SAMPLE_TRACKS,
      mode: "balanced",
      seed: 2026,
      currentTrackId: "t1",
    });
    const b = generateShuffleOrder({
      tracks: SAMPLE_TRACKS,
      mode: "balanced",
      seed: 2026,
      currentTrackId: "t1",
    });
    expect(a.map((t) => t.id)).toEqual(b.map((t) => t.id));
  });
});

describe("Queue Manager (FR-09)", () => {
  it("supports unique queueItemIds for intentional duplicates, reorder, and safe removal", () => {
    const base = createQueueItems(SAMPLE_TRACKS.slice(0, 3));
    const currentId = base[0].queueItemId;

    // Insert duplicate of t1 right after current item
    const { queue: withDup, inserted } = insertTrackNextInQueue(
      base,
      currentId,
      "t1"
    );
    expect(withDup).toHaveLength(4);
    expect(withDup[1].queueItemId).toBe(inserted.queueItemId);
    expect(withDup[1].queueItemId).not.toBe(withDup[0].queueItemId);

    // Reorder inserted item to the end
    const reordered = reorderQueueItems(withDup, 1, 3);
    expect(reordered[3].queueItemId).toBe(inserted.queueItemId);

    // Cannot remove the currently playing item, can remove others
    const unchanged = removeQueueItemById(reordered, currentId, currentId);
    expect(unchanged).toHaveLength(4);

    const removed = removeQueueItemById(reordered, inserted.queueItemId, currentId);
    expect(removed).toHaveLength(3);

    // Resolve tracks cleanly reports missing IDs without throwing
    const byId = new Map(SAMPLE_TRACKS.slice(0, 2).map((t) => [t.id, t]));
    const { resolved, missingIds } = resolveQueueTracks(removed, byId);
    expect(resolved).toHaveLength(2);
    expect(missingIds).toEqual(["t3"]);
  });
});
