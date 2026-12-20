import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  deleteBetiDbForTest,
  idbGetAll,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import {
  applyBackupV2,
  buildCurrentBackupV2,
  ensureV1ToV2Migration,
  listSafetySnapshots,
  saveSafetySnapshot,
} from "@/data/repositories/migration";
import {
  parseAndMigrateBackupJson,
  serializeBackupV2,
  type PlaybackCheckpoint,
} from "@/data/schemas/v2";

function installMockLocalStorage(seed: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(seed));
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
  };
  Object.defineProperty(globalThis, "window", {
    value: { localStorage: mockStorage },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, "localStorage", {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return store;
}

describe("backup validation, v1->v2 migration, and safety snapshots (FR-27)", () => {
  beforeEach(async () => {
    await deleteBetiDbForTest();
  });

  it("migrates valid v1 backup JSON into v2 schema preserving playlists and favorites", () => {
    const rawV1 = JSON.stringify({
      version: 1,
      exportedAt: "2026-12-10T10:00:00.000Z",
      favorites: ["track-1", "track-2", "track-1"],
      playlists: [
        {
          id: "late-night",
          name: "Late Night",
          theme: "sage",
          trackIds: ["track-2", "track-1"],
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    });

    const res = parseAndMigrateBackupJson(rawV1);
    expect(res.sourceVersion).toBe(1);
    expect(res.backup.version).toBe(2);
    expect(res.backup.favorites).toEqual(["track-1", "track-2"]);
    expect(res.backup.playlists).toHaveLength(1);
    expect(res.backup.playlists[0].theme).toBe("sage");
    expect(res.warnings).toHaveLength(0);
  });

  it("rejects invalid JSON, unsupported versions, and backups containing secrets", () => {
    expect(() => parseAndMigrateBackupJson("{bad json")).toThrow(/valid JSON/i);
    expect(() =>
      parseAndMigrateBackupJson(JSON.stringify({ version: 99 }))
    ).toThrow(/Unsupported backup version/i);

    const withPin = JSON.stringify({
      version: 2,
      favorites: [],
      playlists: [],
      PLAYER_PIN: "112331",
    });
    expect(() => parseAndMigrateBackupJson(withPin)).toThrow(
      /forbidden secret/i
    );

    const withPrivateKey = JSON.stringify({
      version: 2,
      favorites: [],
      playlists: [],
      sharedSettings: {
        note: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
      },
    });
    expect(() => parseAndMigrateBackupJson(withPrivateKey)).toThrow(
      /forbidden secret/i
    );
  });

  it("migrates v1 localStorage into IndexedDB idempotently without deleting v1 keys", async () => {
    const store = installMockLocalStorage({
      tide_favorites_v1: JSON.stringify(["t1", "t2"]),
      tide_playlists_v1: JSON.stringify([
        {
          id: "poga",
          name: "PoGa",
          theme: "midnight",
          trackIds: ["t1"],
          createdAt: "2026-12-12T00:00:00.000Z",
        },
      ]),
      tide_last_played_v1: JSON.stringify({
        trackId: "t1",
        time: 94.5,
        filter: "poga",
        savedAt: 1_766_000_000_000,
      }),
    });

    const first = await ensureV1ToV2Migration();
    expect(first.ran).toBe(true);
    expect(first.playlistCount).toBe(1);
    expect(first.favoriteCount).toBe(2);
    expect(first.snapshotId).toBeTruthy();

    // Legacy localStorage preserved for safe rollback
    expect(store.has("tide_playlists_v1")).toBe(true);
    expect(store.has("tide_favorites_v1")).toBe(true);

    // IndexedDB populated including playback checkpoint
    const sessions = await idbGetAll<PlaybackCheckpoint>(
      STORE_NAMES.playbackSessions
    );
    expect(sessions).toHaveLength(1);
    expect(sessions[0].trackId).toBe("t1");
    expect(sessions[0].positionSec).toBe(94.5);

    // Running again is idempotent
    const second = await ensureV1ToV2Migration();
    expect(second.ran).toBe(false);
  });

  it("enforces bounded snapshot retention and supports merge/replace backup restore", async () => {
    installMockLocalStorage({
      tide_favorites_v1: JSON.stringify(["orig-1"]),
      tide_playlists_v1: JSON.stringify([
        {
          id: "orig-pl",
          name: "Original",
          theme: "dune",
          trackIds: ["orig-1"],
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ]),
    });

    const payload = buildCurrentBackupV2();
    const json = serializeBackupV2(payload);
    expect(json).toContain('"version": 2');

    for (let i = 0; i < 7; i += 1) {
      await saveSafetySnapshot(`snap-${i}`, payload, 5);
      await new Promise((r) => setTimeout(r, 4));
    }

    const snapshots = await listSafetySnapshots();
    expect(snapshots).toHaveLength(5);
    expect(snapshots[0].reason).toBe("snap-6");
    expect(snapshots[4].reason).toBe("snap-2");

    // Merge restore adds incoming without losing original
    const incoming = parseAndMigrateBackupJson(
      JSON.stringify({
        version: 1,
        favorites: ["new-2"],
        playlists: [
          {
            id: "new-pl",
            name: "Imported",
            theme: "rose",
            trackIds: ["new-2"],
          },
        ],
      })
    ).backup;

    const merged = await applyBackupV2(incoming, "merge");
    expect(merged.favoriteCount).toBe(2);
    expect(merged.playlistCount).toBe(2);

    // Replace restore replaces with incoming and takes a pre-restore safety snapshot
    const replaced = await applyBackupV2(incoming, "replace");
    expect(replaced.favoriteCount).toBe(1);
    expect(replaced.playlistCount).toBe(1);
    expect(replaced.snapshotId).toBeTruthy();
  });
});
