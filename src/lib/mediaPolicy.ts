export const MiB = 1024 ** 2;
export const modes = ["Normal", "Balanced", "Data Saver", "Offline Only"] as const;
export const limits = [512, 1024, 2048, 5120];
export type Preferences = { automatic: boolean; limit: number; mode: typeof modes[number] };
const defaults: Preferences = { automatic: true, limit: 1024, mode: "Balanced" };
const prefKey = "betimusic_media_preferences_v1";
const statsKey = "betimusic_media_stats_v1";

export function preferences(): Preferences {
  try {
    const p = JSON.parse(localStorage.getItem(prefKey) || "{}");
    return {
      automatic: p.automatic !== false,
      mode: modes.includes(p.mode) ? p.mode : defaults.mode,
      limit: limits.includes(p.limit) ? p.limit : defaults.limit,
    };
  } catch { return defaults; }
}

export function configure(p: Preferences) {
  localStorage.setItem(prefKey, JSON.stringify(p));
  window.dispatchEvent(new Event("beti-media-policy"));
}

const empty = { temporary: 0, permanent: 0, misses: 0, audio: 0, cover: 0,
  avoided: 0, writes: 0, failures: 0, evictions: 0, cleanup: 0 };
export function diagnostics(): typeof empty {
  try { return { ...empty, ...JSON.parse(localStorage.getItem(statsKey) || "{}") }; }
  catch { return { ...empty }; }
}
export function count(delta: Partial<typeof empty>) {
  const stats = diagnostics();
  for (const k of Object.keys(delta) as (keyof typeof empty)[]) {
    stats[k] = k === "cleanup" ? Date.now() : stats[k] + (delta[k] || 0);
  }
  try { localStorage.setItem(statsKey, JSON.stringify(stats)); } catch { /* optional */ }
}
export function resetStats() { localStorage.removeItem(statsKey); }

export type Entry = {
  key: string; trackId: string; version: string; size: number; mime: string;
  kind: "temporary" | "permanent" | "cover"; cachedAt: number; accessed: number;
  complete: true; deferred?: boolean;
};
export function evictionPlan(entries: Entry[], kind: "temporary" | "cover",
  available: number, protectedIds: Set<string>) {
  const group = entries.filter(e => e.kind === kind);
  let excess = group.reduce((n, e) => n + e.size, 0) - available;
  const remove: Entry[] = [];
  for (const e of group.sort((a, b) => a.accessed - b.accessed)) {
    if (excess <= 0) break;
    if (kind === "temporary" && protectedIds.has(e.trackId)) continue;
    remove.push(e);
    excess -= e.size;
  }
  return { remove, fits: excess <= 0 };
}

export function completeLength(status: number, headers: Headers, expected?: number) {
  const length = Number(headers.get("content-length"));
  const range = headers.get("content-range");
  const match = range?.match(/^bytes 0-(\d+)\/(\d+)$/i);
  const total = status === 206 && match && Number(match[1]) + 1 === Number(match[2])
    ? Number(match[2]) : status === 200 && !range ? length || expected : 0;
  return total && Number.isSafeInteger(total) && total > 0 &&
    (!headers.has("content-length") || length === total) && (!expected || expected === total) ? total : 0;
}

export const audioType = /^(audio\/[^;]+|application\/octet-stream|video\/(mp4|webm))(;|$)/i;
export async function quota() {
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  const free = est?.quota ? est.quota - (est.usage || 0) : null;
  // Origin quota is not free disk space. Reserve 10% up to 5 GiB.
  const reserve = Math.min(5120 * MiB, (est?.quota || 0) * .1);
  return { free, reserve };
}
