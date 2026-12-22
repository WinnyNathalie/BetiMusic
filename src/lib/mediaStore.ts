import type { DriveTrack } from "@/types/music";
import { loadOfflineTracksMeta, saveOfflineTracksMeta } from "./storage";
import { audioType, count, evictionPlan, MiB, preferences, quota, type Entry } from "./mediaPolicy";

const audioCache = "betimusic-offline-v1";
const coverCache = "betimusic-art-v1";
const prefix = "/offline-audio/";
const keyFor = (id: string, cover = false) => (cover ? "/local-cover/" : prefix) + encodeURIComponent(id);
const container = (cover: boolean) => caches.open(cover ? coverCache : audioCache);
export const revision = (t: DriveTrack) => (t.modifiedTime || "unknown") + "_" + (t.size || 0);
const library = new Map<string, DriveTrack>();
export const latest = (t: DriveTrack) => library.get(t.id) || t;
export const protectedIds = new Set<string>();
let needsTrim = false;
export function protectPlayback(id?: string) {
  protectedIds.clear();
  if (id) protectedIds.add(id);
  if (needsTrim) void cleanup().catch(() => {});
}
let db: Promise<IDBDatabase> | undefined;
function index<T>(action: (s: IDBObjectStore) => IDBRequest<T>, write = false): Promise<T> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("betimusic_media_v1", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("entries", { keyPath: "key" });
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); db = undefined; };
      resolve(req.result);
    };
    req.onerror = () => { db = undefined; reject(req.error); };
  });
  return db.then(database => new Promise<T>((resolve, reject) => {
    const tx = database.transaction("entries", write ? "readwrite" : "readonly");
    const req = action(tx.objectStore("entries"));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  }));
}
export const entries = (): Promise<Entry[]> => index(s => s.getAll());
const put = (e: Entry) => index(s => s.put(e), true);
const get = (key: string): Promise<Entry | undefined> => index(s => s.get(key));
const forget = (key: string) => index(s => s.delete(key), true);
let tail = Promise.resolve();
async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (navigator.locks) return await navigator.locks.request("beti-media-write", fn);
  const task = tail.then(fn);
  tail = task.then(() => {}, () => {});
  return task;
}
async function drop(e: Entry) {
  await (await container(e.kind === "cover")).delete(e.key);
  await forget(e.key);
}
async function trim(kind: "temporary" | "cover", incoming = 0) {
  const limit = (kind === "cover" ? 50 : preferences().limit) * MiB;
  const plan = evictionPlan(await entries(), kind, limit - incoming, protectedIds);
  if (!plan.fits && incoming) return false;
  for (const e of plan.remove) await drop(e);
  if (plan.remove.length) count({ evictions: plan.remove.length, cleanup: 1 });
  return plan.fits;
}

export function cleanup(clear = false) {
  return exclusive(async () => {
    let reclaimed = 0;
    needsTrim = false;
    for (const e of await entries()) {
      if (e.kind === "permanent" || (!clear && !e.deferred)) continue;
      if (e.kind === "temporary" && protectedIds.has(e.trackId)) {
        needsTrim = true;
        await put({ ...e, deferred: true });
      } else {
        await drop(e);
        reclaimed += e.size;
      }
    }
    if (!await trim("temporary")) needsTrim = true;
    await trim("cover");
    count({ cleanup: 1 });
    return reclaimed;
  });
}

// Binary responses retain enough information to rebuild an interrupted index.
// Untagged v1 audio is always treated as user-owned.
async function recover(id: string, response: Response, saved?: DriveTrack): Promise<Entry | undefined> {
  const h = response.headers;
  const blob = await response.blob();
  const size = blob.size;
  if (h.has("content-length") && Number(h.get("content-length")) !== size) return;
  if (saved?.size && saved.size !== size && !h.has("x-beti-version")) return;
  const mime = h.get("content-type") || "";
  if (response.status !== 200 || !size || !audioType.test(mime)) return;
  const now = Date.now();
  const e: Entry = { trackId: id, key: keyFor(id), size, mime, complete: true,
    version: h.get("x-beti-version") || (saved ? revision(saved) : "legacy"),
    kind: saved || h.get("x-beti-kind") !== "temporary" ? "permanent" : "temporary",
    cachedAt: now, accessed: now };
  await put(e);
  return e;
}

export function reconcile(tracks: DriveTrack[], complete = true) {
  library.clear();
  for (const t of tracks) library.set(t.id, t);
  return exclusive(async () => {
    const saved = new Map(loadOfflineTracksMeta().map(t => [t.id, t]));
    const existing = new Map((await entries()).map(e => [e.key, e]));
    for (const cover of [false, true]) {
      const cache = await container(cover);
      for (const req of await cache.keys()) {
        const key = new URL(req.url).pathname;
        if (!key.startsWith(cover ? "/local-cover/" : prefix)) continue;
        const id = decodeURIComponent(key.slice(key.lastIndexOf("/") + 1));
        let e = existing.get(key);
        existing.delete(key);
        if (!e) {
          if (cover) { await cache.delete(req); continue; }
          const response = await cache.match(req);
          if (response) e = await recover(id, response, saved.get(id));
        }
        if (!e) continue;
        const t = library.get(id);
        if (e.kind === "permanent") {
          if (!saved.has(id) && t) saved.set(id, t);
          continue;
        }
        if (e.deferred || (t ? revision(t) !== e.version : complete)) {
          if (cover || !protectedIds.has(id)) await drop(e);
          else { needsTrim = true; await put({ ...e, deferred: true }); }
        }
      }
    }
    for (const e of existing.values()) await forget(e.key);
    const permanent = (await entries()).filter(e => e.kind === "permanent");
    const ids = new Set(permanent.map(e => e.trackId));
    saveOfflineTracksMeta([...saved.values()].filter(t => ids.has(t.id)));
    if (!await trim("temporary")) needsTrim = true;
    await trim("cover");
  });
}

export function local(t: DriveTrack, cover = false, allowOld = false) {
  return exclusive(async () => {
    const key = keyFor(t.id, cover);
    const cache = await container(cover);
    let e = await get(key);
    const response = await cache.match(key);
    if (!response) { if (e) await forget(key); return null; }
    if (!e && !cover) e = await recover(t.id, response.clone(), loadOfflineTracksMeta().find(x => x.id === t.id));
    if (e && response.headers.has("x-beti-version") &&
        response.headers.get("x-beti-version") !== e.version && !cover) {
      e = await recover(t.id, response.clone(), loadOfflineTracksMeta().find(x => x.id === t.id));
    }
    if (!e || !e.complete || (e.deferred && !protectedIds.has(t.id))) return null;
    if (e.version !== revision(t) && e.version !== "legacy" && !(e.kind === "permanent" && allowOld)) return null;
    const blob = await response.blob();
    if (response.status !== 200 || !blob.size || blob.size !== e.size ||
        (cover ? !blob.type.startsWith("image/") : !audioType.test(blob.type)) ||
        (t.size && !cover && !allowOld && blob.size !== t.size)) {
      if (e.kind !== "permanent") await drop(e);
      return null;
    }
    e.accessed = Date.now();
    await put(e).catch(() => {});
    return { blob, entry: e };
  }).catch(() => null);
}

function remember(t: DriveTrack) {
  saveOfflineTracksMeta([t, ...loadOfflineTracksMeta().filter(x => x.id !== t.id)]);
}

export function storeMedia(t: DriveTrack, blob: Blob, kind: Entry["kind"], signal?: AbortSignal) {
  return exclusive(async () => {
    const cover = kind === "cover";
    const key = keyFor(t.id, cover);
    const version = revision(t);
    const cache = await container(cover);
    const prev = await get(key);
    if (revision(latest(t)) !== version || !blob.size ||
        (cover ? !/^image\/(jpeg|jpg|png|webp)$/i.test(blob.type) || blob.size > MiB :
          !audioType.test(blob.type) || (t.size && t.size !== blob.size))) return false;
    signal?.throwIfAborted();
    const existing = prev && prev.version === version && prev.size === blob.size
      ? await cache.match(key) : null;
    if (prev && existing && existing.status === 200 &&
        existing.headers.get("content-type") === blob.type && (await existing.blob()).size === blob.size) {
      if (kind === "permanent") {
        await put({ ...prev, kind, deferred: false, accessed: Date.now() });
        remember(t);
      }
      return true;
    }
    if (kind === "temporary" && (prev?.kind === "permanent" || !preferences().automatic ||
        blob.size > 50 * MiB || (!prev && await cache.match(key)))) return false;
    const { free, reserve } = await quota();
    if (free !== null && free < blob.size + (kind === "permanent" ? 0 : reserve)) return false;
    if (kind !== "permanent" && !await trim(kind, blob.size)) return false;
    if (version !== revision(latest(t)) || (kind === "temporary" && !preferences().automatic)) return false;
    const now = Date.now();
    signal?.throwIfAborted();
    await cache.put(key, new Response(blob, { headers: {
      "Content-Length": String(blob.size), "Content-Type": blob.type,
      "X-Beti-Version": version, "X-Beti-Kind": kind,
    }}));
    await put({ key, trackId: t.id, kind, version, size: blob.size, mime: blob.type,
      cachedAt: now, accessed: now, complete: true });
    if (kind === "permanent") remember(t);
    count({ writes: 1 });
    return true;
  });
}

export function invalidateTemporary(id: string) {
  return exclusive(async () => {
    const e = await get(keyFor(id));
    if (e?.kind === "temporary") await drop(e);
  });
}

export function removeSaved(id?: string) {
  return exclusive(async () => {
    for (const e of await entries()) {
      if (e.kind === "permanent" && (!id || id === e.trackId)) await drop(e);
    }
    saveOfflineTracksMeta(id ? loadOfflineTracksMeta().filter(t => t.id !== id) : []);
  });
}
