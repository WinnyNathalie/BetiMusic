const DB_NAME = "betimusic_v2";
const DB_VERSION = 1;

export const STORE_NAMES = {
  meta: "meta",
  playlists: "playlists",
  favorites: "favorites",
  metadataOverrides: "metadataOverrides",
  playbackSessions: "playbackSessions",
  loudness: "loudness",
  loudnessAnalysis: "loudness",
  listeningEvents: "listeningEvents",
  focusProfiles: "focusProfiles",
  focusSessions: "focusSessions",
  smartPlaylists: "smartPlaylists",
  downloadJobs: "downloadJobs",
  syncOutbox: "syncOutbox",
  snapshots: "snapshots",
} as const;

export type BetiStoreName = (typeof STORE_NAMES)[keyof typeof STORE_NAMES];

let dbPromise: Promise<IDBDatabase> | null = null;

export function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

export function openBetiDb(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error("IndexedDB is not available in this environment."));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      const createIfMissing = (name: string, keyPath: string) => {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath });
        }
      };

      createIfMissing(STORE_NAMES.meta, "key");
      createIfMissing(STORE_NAMES.playlists, "id");
      createIfMissing(STORE_NAMES.favorites, "trackId");
      createIfMissing(STORE_NAMES.metadataOverrides, "trackId");
      createIfMissing(STORE_NAMES.playbackSessions, "deviceId");
      createIfMissing(STORE_NAMES.loudness, "trackId");
      createIfMissing(STORE_NAMES.listeningEvents, "eventId");
      createIfMissing(STORE_NAMES.focusProfiles, "id");
      createIfMissing(STORE_NAMES.focusSessions, "sessionId");
      createIfMissing(STORE_NAMES.smartPlaylists, "id");
      createIfMissing(STORE_NAMES.downloadJobs, "id");
      createIfMissing(STORE_NAMES.syncOutbox, "opId");
      createIfMissing(STORE_NAMES.snapshots, "snapshotId");
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error("Failed to open IndexedDB."));
    };
  });

  return dbPromise;
}

export function resetBetiDbConnection(): void {
  if (!dbPromise) return;
  void dbPromise.then((db) => db.close()).catch(() => {});
  dbPromise = null;
}

export async function deleteBetiDbForTest(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // ignore
    }
    dbPromise = null;
  }
  if (!isIndexedDbAvailable()) return;
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

export async function idbGet<T>(
  storeName: BetiStoreName,
  key: IDBValidKey
): Promise<T | undefined> {
  const db = await openBetiDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGetAll<T>(storeName: BetiStoreName): Promise<T[]> {
  const db = await openBetiDb();
  return new Promise<T[]>((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function idbPut<T>(
  storeName: BetiStoreName,
  value: T
): Promise<void> {
  const db = await openBetiDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbDelete(
  storeName: BetiStoreName,
  key: IDBValidKey
): Promise<void> {
  const db = await openBetiDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function idbClearAndPutMany<T>(
  storeName: BetiStoreName,
  items: T[]
): Promise<void> {
  const db = await openBetiDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
