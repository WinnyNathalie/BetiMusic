import { describe, expect, it } from "vitest";
import {
  applyConflictResolution,
  computeSyncBackoffMs,
  mergeSyncStates,
  type SyncableLibraryState,
} from "@/features/sync/syncEngine";
import { sanitizeLibraryPayload } from "@/lib/driveSync";

function baseState(overrides?: Partial<SyncableLibraryState>): SyncableLibraryState {
  return {
    revision: 1,
    updatedAt: "2026-12-19T10:00:00.000Z",
    favorites: [],
    favoriteTombstones: {},
    playlists: [],
    playlistTombstones: {},
    metadataOverrides: [],
    focusProfiles: [],
    lastCheckpoint: null,
    listeningEvents: [],
    ...overrides,
  };
}

describe("FR-26 Sync Merge & Conflict Resolution", () => {
  it("preserves concurrent edits made to different playlists on two devices", () => {
    const deviceA = baseState({
      revision: 3,
      updatedAt: "2026-12-19T10:05:00.000Z",
      favorites: ["t1", "t2"],
      playlists: [
        {
          id: "pl-1",
          name: "Chill",
          theme: "coastal",
          trackIds: ["t1", "t2"],
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-19T10:05:00.000Z",
        },
        {
          id: "pl-2",
          name: "Study",
          theme: "dune",
          trackIds: ["t3"],
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z",
        },
      ],
    });

    const deviceB = baseState({
      revision: 4,
      updatedAt: "2026-12-19T10:06:00.000Z",
      favorites: ["t1", "t9"],
      playlists: [
        {
          id: "pl-1",
          name: "Chill",
          theme: "coastal",
          trackIds: ["t1"],
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-18T00:00:00.000Z",
        },
        {
          id: "pl-2",
          name: "Study",
          theme: "dune",
          trackIds: ["t3", "t4"],
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-19T10:06:00.000Z",
        },
      ],
    });

    const { merged, conflicts } = mergeSyncStates(deviceA, deviceB);
    expect(conflicts).toHaveLength(0);
    expect(merged.favorites).toEqual(expect.arrayContaining(["t1", "t2", "t9"]));

    const chill = merged.playlists.find((p) => p.id === "pl-1");
    const study = merged.playlists.find((p) => p.id === "pl-2");
    expect(chill?.trackIds).toEqual(expect.arrayContaining(["t1", "t2"]));
    expect(study?.trackIds).toEqual(expect.arrayContaining(["t3", "t4"]));
    expect(merged.revision).toBe(5);
  });

  it("raises an explicit conflict for concurrent rename and resolves with Keep Both", () => {
    const local = baseState({
      playlists: [
        {
          id: "pl-1",
          name: "Night Drive",
          theme: "midnight",
          trackIds: ["t1", "t2"],
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-19T10:05:00.000Z",
        },
      ],
    });
    const remote = baseState({
      playlists: [
        {
          id: "pl-1",
          name: "Midnight Rain",
          theme: "midnight",
          trackIds: ["t1", "t3"],
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-19T10:04:00.000Z",
        },
      ],
    });

    const { merged, conflicts } = mergeSyncStates(local, remote);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].kind).toBe("edit_vs_edit");

    const resolved = applyConflictResolution(
      merged.playlists,
      merged.playlistTombstones,
      conflicts[0],
      "keep_both"
    );
    expect(resolved.playlists).toHaveLength(2);
    expect(resolved.playlists.map((p) => p.name)).toContain("Night Drive");
    expect(resolved.playlists.map((p) => p.name)).toContain("Midnight Rain (Copy)");
  });

  it("surfaces edit_vs_delete conflict instead of silently dropping newer edits", () => {
    const local = baseState({
      playlists: [
        {
          id: "pl-del",
          name: "Keep Me",
          theme: "sage",
          trackIds: ["t1"],
          createdAt: "2026-12-18T00:00:00.000Z",
          updatedAt: "2026-12-19T10:10:00.000Z",
        },
      ],
    });
    const remote = baseState({
      playlists: [],
      playlistTombstones: {
        "pl-del": "2026-12-19T10:05:00.000Z",
      },
    });

    const { merged, conflicts } = mergeSyncStates(local, remote);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].kind).toBe("edit_vs_delete");
    expect(merged.playlists.find((p) => p.id === "pl-del")).toBeTruthy();
  });

  it("distinguishes valid empty library from invalid corrupt JSON and deduplicates listening events", () => {
    const validEmpty = sanitizeLibraryPayload({
      version: 2,
      revision: 3,
      updatedAt: "2026-12-19T10:00:00.000Z",
      favorites: [],
      playlists: [],
    });
    expect(validEmpty).not.toBeNull();
    expect(validEmpty?.playlists).toEqual([]);
    expect(validEmpty?.revision).toBe(3);

    expect(sanitizeLibraryPayload({ randomJunk: true })).toBeNull();
    expect(sanitizeLibraryPayload("corrupt")).toBeNull();

    const ev = {
      eventId: "evt_1",
      deviceId: "devA",
      trackId: "t1",
      startedAt: "2026-12-19T10:00:00.000Z",
      endedAt: "2026-12-19T10:03:00.000Z",
      listenedMs: 180_000,
      qualifyingPlay: true,
      completed: true,
      result: "completed" as const,
      sourceContext: "all",
    };
    const { merged } = mergeSyncStates(
      baseState({ listeningEvents: [ev] }),
      baseState({ listeningEvents: [ev] })
    );
    expect(merged.listeningEvents).toHaveLength(1);
    expect(computeSyncBackoffMs(0)).toBe(1500);
    expect(computeSyncBackoffMs(10)).toBeLessThanOrEqual(60_000);
  });
});
