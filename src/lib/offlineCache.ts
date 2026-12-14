import type { DriveTrack } from "@/types/music";
import { loadOfflineTracksMeta, saveOfflineTracksMeta } from "./storage";

const OFFLINE_CACHE_NAME = "betimusic-offline-v1";
const KEY_PREFIX = "/offline-audio/";

export function isOfflineCacheSupported(): boolean {
  return typeof window !== "undefined" && "caches" in window;
}

function getCacheUrl(trackId: string): string {
  return `${window.location.origin}${KEY_PREFIX}${encodeURIComponent(trackId)}`;
}

export async function listOfflineTrackIds(): Promise<string[]> {
  if (!isOfflineCacheSupported()) return [];
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const keys = await cache.keys();
    const ids: string[] = [];
    for (const req of keys) {
      const url = new URL(req.url);
      if (url.pathname.startsWith(KEY_PREFIX)) {
        ids.push(decodeURIComponent(url.pathname.slice(KEY_PREFIX.length)));
      }
    }
    return ids;
  } catch {
    return [];
  }
}

export async function saveTrackOffline(track: DriveTrack): Promise<void> {
  if (!isOfflineCacheSupported()) {
    throw new Error("Offline storage is not supported on this browser.");
  }

  const res = await fetch(`/api/stream/${encodeURIComponent(track.id)}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Could not download audio (${res.status}).`);
  }

  const blob = await res.blob();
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
}

export async function removeTrackOffline(trackId: string): Promise<void> {
  if (isOfflineCacheSupported()) {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    await cache.delete(getCacheUrl(trackId));
  }
  const next = loadOfflineTracksMeta().filter((t) => t.id !== trackId);
  saveOfflineTracksMeta(next);
}

export async function clearAllOfflineTracks(): Promise<void> {
  if (isOfflineCacheSupported()) {
    await caches.delete(OFFLINE_CACHE_NAME);
  }
  saveOfflineTracksMeta([]);
}

export async function getOfflineTrackBlobUrl(
  trackId: string
): Promise<string | null> {
  if (!isOfflineCacheSupported()) return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const matched = await cache.match(getCacheUrl(trackId));
    if (!matched) return null;
    const blob = await matched.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
