import type { ShuffleMode } from "@/data/schemas/v2";
import type { DriveTrack } from "@/types/music";

/**
 * Mulberry32 deterministic PRNG so shuffle cycles restore identically across restarts.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateShuffleSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff) || 1;
}

function fisherYates<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normArtist(track: DriveTrack): string {
  return (track.artist || "").trim().toLowerCase();
}

function toSet(ids?: Iterable<string>): ReadonlySet<string> {
  if (!ids) return new Set<string>();
  return ids instanceof Set ? ids : new Set(ids);
}

/**
 * Minimizes back-to-back tracks by the same artist while preserving deterministic order.
 */
function buildBalancedOrder(
  tracks: DriveTrack[],
  rng: () => number,
  initialArtist?: string
): DriveTrack[] {
  const pool = fisherYates(tracks, rng);
  const result: DriveTrack[] = [];
  let lastArtist = (initialArtist || "").trim().toLowerCase();

  while (pool.length > 0) {
    // Prefer candidate from an artist with highest remaining count that differs from lastArtist
    const counts = new Map<string, number>();
    for (const t of pool) {
      const a = normArtist(t);
      counts.set(a, (counts.get(a) || 0) + 1);
    }

    let bestIdx = -1;
    let bestCount = -1;
    for (let i = 0; i < pool.length; i += 1) {
      const a = normArtist(pool[i]);
      if (a === lastArtist) continue;
      const c = counts.get(a) || 0;
      if (c > bestCount) {
        bestCount = c;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) bestIdx = 0;
    const [chosen] = pool.splice(bestIdx, 1);
    result.push(chosen);
    lastArtist = normArtist(chosen);
  }

  return result;
}

/**
 * Weights favorites earlier in the cycle while guaranteeing every non-favorite
 * still appears once per cycle (never starved).
 */
function buildFavoritesFirstOrder(
  tracks: DriveTrack[],
  favoritesSet: ReadonlySet<string>,
  rng: () => number
): DriveTrack[] {
  const favs = fisherYates(
    tracks.filter((t) => favoritesSet.has(t.id)),
    rng
  );
  const others = fisherYates(
    tracks.filter((t) => !favoritesSet.has(t.id)),
    rng
  );

  if (favs.length === 0) return others;
  if (others.length === 0) return favs;

  const result: DriveTrack[] = [];
  let fi = 0;
  let oi = 0;
  while (fi < favs.length || oi < others.length) {
    if (fi < favs.length) result.push(favs[fi++]);
    if (fi < favs.length) result.push(favs[fi++]);
    if (oi < others.length) result.push(others[oi++]);
  }
  return result;
}

export interface GenerateShuffleOrderParams {
  tracks: DriveTrack[];
  mode: ShuffleMode;
  seed: number;
  favoriteIds?: Iterable<string>;
  currentTrackId?: string | null;
}

export function generateShuffleOrder(
  params: GenerateShuffleOrderParams
): DriveTrack[] {
  const { tracks, mode, seed, favoriteIds, currentTrackId } = params;
  if (tracks.length <= 1) return [...tracks];
  const rng = createSeededRng(seed);
  const current = currentTrackId
    ? tracks.find((t) => t.id === currentTrackId)
    : undefined;

  if (mode === "balanced") {
    return buildBalancedOrder(tracks, rng, current?.artist);
  }
  if (mode === "favorites_first") {
    return buildFavoritesFirstOrder(tracks, toSet(favoriteIds), rng);
  }
  return fisherYates(tracks, rng);
}

export interface NextShufflePick {
  track: DriveTrack;
  nextTrack: DriveTrack;
  nextPlayedInCycleIds: string[];
  nextSeed: number;
  startedNewCycle: boolean;
  cycleReset: boolean;
}

export interface PickNextShuffleParams {
  queue?: DriveTrack[];
  tracks?: DriveTrack[];
  currentTrackId?: string | null;
  playedInCycleIds?: string[];
  playedIds?: string[];
  mode: ShuffleMode;
  seed: number;
  favoriteIds?: Iterable<string>;
}

/**
 * Picks the next track in a fair cycle: every eligible track plays once before repeating.
 */
export function pickNextInShuffleCycle(
  params: PickNextShuffleParams
): NextShufflePick | null {
  const list = params.queue ?? params.tracks ?? [];
  if (list.length === 0) return null;

  if (list.length === 1) {
    return {
      track: list[0],
      nextTrack: list[0],
      nextPlayedInCycleIds: [list[0].id],
      nextSeed: params.seed,
      startedNewCycle: true,
      cycleReset: true,
    };
  }

  const currentTrackId = params.currentTrackId ?? null;
  const validIds = new Set(list.map((t) => t.id));
  const rawPlayed = params.playedInCycleIds ?? params.playedIds ?? [];
  const played = new Set(rawPlayed.filter((id) => validIds.has(id)));
  if (currentTrackId && validIds.has(currentTrackId)) {
    played.add(currentTrackId);
  }

  const ordered = generateShuffleOrder({
    tracks: list,
    mode: params.mode,
    seed: params.seed,
    favoriteIds: params.favoriteIds,
    currentTrackId,
  });

  const nextUnplayed = ordered.find(
    (t) => !played.has(t.id) && t.id !== currentTrackId
  );

  if (nextUnplayed) {
    played.add(nextUnplayed.id);
    return {
      track: nextUnplayed,
      nextTrack: nextUnplayed,
      nextPlayedInCycleIds: Array.from(played),
      nextSeed: params.seed,
      startedNewCycle: false,
      cycleReset: false,
    };
  }

  // Cycle completed — start a fresh deterministic cycle with a new seed
  const nextSeed = ((params.seed * 1664525 + 1013904223) >>> 0) || 1;
  const freshOrder = generateShuffleOrder({
    tracks: list,
    mode: params.mode,
    seed: nextSeed,
    favoriteIds: params.favoriteIds,
    currentTrackId,
  });
  const firstFresh =
    freshOrder.find((t) => t.id !== currentTrackId) || freshOrder[0];

  return {
    track: firstFresh,
    nextTrack: firstFresh,
    nextPlayedInCycleIds: [firstFresh.id],
    nextSeed,
    startedNewCycle: true,
    cycleReset: true,
  };
}
