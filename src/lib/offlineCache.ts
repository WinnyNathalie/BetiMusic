import type { DriveTrack } from "@/types/music";
import { loadOfflineTracksMeta } from "./storage";
import { extractId3Cover } from "./id3";
import { audioType, completeLength, count, MiB, preferences } from "./mediaPolicy";
import { invalidateTemporary, entries, latest, local, removeSaved, revision, storeMedia } from "./mediaStore";

export function isOfflineCacheSupported() {
  return typeof window !== "undefined" && "caches" in window;
}
export async function listOfflineTrackIds() {
  try { return (await entries()).filter(e => e.kind === "permanent").map(e => e.trackId); }
  catch { return loadOfflineTracksMeta().map(t => t.id); }
}
export const removeTrackOffline = (id: string) => removeSaved(id);
export const clearAllOfflineTracks = () => removeSaved();
const identity = (t: DriveTrack) => t.id + ":" + revision(t);
const stream = (t: DriveTrack) => "/api/stream/" + encodeURIComponent(t.id);
const jobs = new Map<string, Promise<Blob>>();
type Flight = { track: DriveTrack; token: string; result: Promise<Blob | null>;
  finish: (b: Blob | null) => void; timer: number; receivingFull?: boolean };
const flights = new Map<string, Flight>();
// Keep only metadata for late worker replies. A timed-out waiter must never
// discard a complete response that is still moving through the media element.
const captures = new Map<string, DriveTrack>();
const sourceKinds = new Map<string, "Offline" | "Cached">();
export type PlaybackSource = "Offline" | "Cached" | "Streaming";

function blobSource(blob: Blob, kind: "Offline" | "Cached") {
  const url = URL.createObjectURL(blob);
  // Preload and crossfade pass the URL between elements. Never retain the Blob.
  if (sourceKinds.size >= 64) sourceKinds.delete(sourceKinds.keys().next().value!);
  sourceKinds.set(url, kind);
  return url;
}

export function playbackSource(url: string): PlaybackSource | null {
  if (!url) return null;
  if (!url.startsWith("blob:")) return "Streaming";
  return sourceKinds.get(url) ?? null;
}

const artwork = new Map<string, Promise<Blob | null>>();
const missing = new Map<string, number>();

async function embedded(t: DriveTrack, blob: Blob) {
  if (missing.has(identity(t)) && missing.get(identity(t))! > Date.now()) return;
  if (await local(t, true)) return;
  const image = extractId3Cover(new Uint8Array(await blob.slice(0, 1024 * 1024).arrayBuffer()));
  if (!image) { missing.set(identity(t), Date.now() + 300000); return; }
  const data = new Blob([new Uint8Array(image.data)], { type: image.mimeType });
  if (await storeMedia(t, data, "cover")) {
    window.dispatchEvent(new CustomEvent("beti-art", { detail: t.id }));
  }
}

export function coverFor(id: string, network = true) {
  const t = latest({ id } as DriveTrack);
  const key = identity(t);
  const pending = artwork.get(key);
  if (pending) return pending;
  const job = (async () => {
    const hit = await local(t, true);
    if (hit) return hit.blob;
    if (!network || ["Offline Only", "Data Saver"].includes(preferences().mode) ||
        (missing.get(key) || 0) > Date.now()) return null;
    const res = await fetch("/api/cover/" + encodeURIComponent(id) + "?v=" + encodeURIComponent(revision(t)), {cache:"no-store"});
    if (res.status !== 200 || Number(res.headers.get("content-length")) > MiB) {
      if (res.status === 404) missing.set(key, Date.now() + 300000);
      return null;
    }
    const blob = await res.blob();
    count({ cover: blob.size });
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(blob.type) || blob.size > MiB) return null;
    await storeMedia(t, blob, "cover").catch(() => count({ failures: 1 }));
    return blob;
  })().catch(() => null).finally(() => artwork.delete(key));
  artwork.set(key, job);
  return job;
}

export function discardSource(src: string) {
  if (!src) return;
  if (src.startsWith("blob:")) { sourceKinds.delete(src); URL.revokeObjectURL(src); return; }
  const token = new URL(src, location.origin).searchParams.get("beti");
  if (token) captures.delete(token);
  for (const [key, flight] of flights) {
    if (flight.token !== token) continue;
    clearTimeout(flight.timer);
    flights.delete(key);
    flight.finish(null);
  }
}

function observe(t: DriveTrack) {
  const key = identity(t);
  const token = crypto.randomUUID();
  let finish!: Flight["finish"];
  const result = new Promise<Blob | null>(resolve => { finish = resolve; });
  const flight = { track: t, result, finish, token, timer: 0 };
  flights.set(key, flight);
  renewWait(flight);
  if (captures.size >= 128) captures.delete(captures.keys().next().value!);
  captures.set(token, t);
  const capture = preferences().automatic && (!t.size || t.size <= 50 * MiB);
  return stream(t) + "?beti=" + token + "&size=" + (t.size || 0) + (capture ? "&capture=1" : "");
}

// 60 seconds of inactivity only releases callers waiting to reuse the bytes.
function renewWait(flight: Flight) {
  clearTimeout(flight.timer);
  flight.timer = window.setTimeout(() => {
    const key = identity(flight.track);
    if (flights.get(key) === flight) flights.delete(key);
    flight.finish(null);
  }, 60_000);
}

if (typeof window !== "undefined" && navigator.serviceWorker) {
  navigator.serviceWorker.addEventListener("message", async event => {
    const msg = event.data;
    if (msg?.type !== "beti-media" && msg?.type !== "beti-media-progress") return;
    const track = captures.get(msg.token);
    const key = track && identity(track);
    const pending = key ? flights.get(key) : undefined;
    const flight = pending?.token === msg.token ? pending : undefined;
    if (msg.type === "beti-media-progress") {
      if (flight) { flight.receivingFull = true; renewWait(flight); }
      return;
    }
    count({ audio: msg.bytes });
    if (!track || !key) return;
    // A seek can finish a partial request for the same URL before the full one.
    const blob = msg.blob;
    const valid = msg.full && blob instanceof Blob && blob.size > 0 &&
      blob.size === msg.bytes && blob.size <= 50 * MiB && audioType.test(blob.type) &&
      (!track.size || track.size === blob.size);
    if (valid) captures.delete(msg.token);
    if (!valid && !msg.full && flight?.receivingFull) return;
    if (flight) clearTimeout(flight.timer);
    try {
      if (valid && preferences().automatic) {
        if (!await storeMedia(track, blob, "temporary")) count({ failures: 1 });
        void embedded(track, blob).catch(() => {});
      }
    } catch { count({ failures: 1 }); }
    finally {
      if (flight && flights.get(key) === flight) flights.delete(key);
      flight?.finish(valid ? blob : null);
    }
  });
}

type Progress = (received: number, expected: number | null) => void;
export async function saveTrackOffline(input: DriveTrack, signal: AbortSignal, progress: Progress) {
  const t = latest(input);
  const key = identity(t);
  let job = jobs.get(key);
  if (!job) {
    job = (async () => {
      const hit = await local(t);
      let blob = hit?.blob || await flights.get(key)?.result;
      signal.throwIfAborted();
      if (!blob) {
        if (preferences().mode === "Offline Only") throw new Error("Unavailable in Offline Only mode");
        const res = await fetch(stream(t), { cache: "no-store", signal });
        const size = completeLength(res.status, res.headers, t.size);
        const type = res.headers.get("content-type") || "";
        if (!size || !audioType.test(type) || !res.body) {
          await res.body?.cancel();
          throw new Error("Invalid or partial audio response");
        }
        let received = 0;
        const meter = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            received += chunk.byteLength;
            if (received > size) throw new Error("Unexpected audio length");
            progress(received, size);
            controller.enqueue(chunk);
          }
        });
        try {
          blob = await new Response(res.body.pipeThrough(meter), {headers: {"Content-Type": type}}).blob();
        } finally { count({ audio: received }); }
        if (blob.size !== size) throw new Error("Incomplete audio");
      }
      signal.throwIfAborted();
      if (!await storeMedia(t, blob, "permanent", signal)) throw new Error("Check available storage or refresh the library");
      progress(blob.size, blob.size);
      void embedded(t, blob).catch(() => {});
      return blob;
    })().finally(() => jobs.delete(key));
    jobs.set(key, job);
  }
  return { bytes: (await job).size };
}

export async function sourceFor(input: DriveTrack, purpose: "play" | "preload" | "analysis" | "resume" | "recovery" = "play") {
  const t = latest(input);
  const key = identity(t);
  const mode = preferences().mode;
  const offline = mode === "Offline Only" || !navigator.onLine;
  if (purpose === "recovery") await invalidateTemporary(t.id).catch(() => {});
  const hit = purpose === "recovery" ? null : await local(t, false, offline);
  if (hit) {
    if (purpose === "play" && !hit.entry.mime.startsWith("video/")) {
      void embedded(t, hit.blob).catch(() => {});
    }
    if (purpose === "play") count({ [hit.entry.kind]: 1, avoided: hit.blob.size });
    return blobSource(hit.blob, hit.entry.kind === "permanent" ? "Offline" : "Cached");
  }
  if (offline || preferences().mode === "Offline Only") return "";
  if (purpose === "preload" && (mode !== "Normal" || !preferences().automatic || !t.size || t.size > 50 * MiB)) return "";
  if (purpose === "resume") return "";
  if (purpose === "play") count({ misses: 1 });
  const saving = jobs.get(key);
  const pending = saving || flights.get(key)?.result;
  if (pending) {
    const blob = await pending.catch(() => null);
    if (blob) return blobSource(blob, saving ? "Offline" : "Cached");
  }
  if (preferences().mode === "Offline Only") return "";
  if (purpose === "analysis") return stream(t);
  if (navigator.serviceWorker?.controller && typeof crypto.randomUUID === "function") return observe(t);
  return purpose === "preload" ? "" : stream(t);
}
