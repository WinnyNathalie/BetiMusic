import {
  idbDelete,
  idbGetAll,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type { MetadataOverride, MetadataPatch } from "@/data/schemas/v2";
import type { DriveTrack } from "@/types/music";

const OVERRIDES_LS_KEY = "betimusic_metadata_overrides_v2";

export interface EmbeddedMetadata {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  durationSec?: number;
}

export interface EffectiveTrack extends DriveTrack {
  album?: string;
  genre?: string;
  year?: number;
  hasOverride?: boolean;
  originalTitle: string;
  originalArtist: string;
}

export interface MetadataLookupCandidate {
  id: string;
  title: string;
  artist: string;
  album?: string;
  year?: number;
  score: number;
  confidence: "high" | "medium" | "low";
}

/**
 * Normalizes strings for matching while strictly preserving Unicode scripts
 * (Mandarin/CJK, Hangul, Kana, Cyrillic, Latin diacritics, etc.).
 */
export function normalizeUnicodeQuery(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Priority rule (FR-10): valid user override > embedded metadata > Drive filename fallback.
 */
export function resolveEffectiveTrack(
  track: DriveTrack,
  override?: MetadataOverride | null,
  embedded?: EmbeddedMetadata | null
): EffectiveTrack {
  const patch = override?.patch;
  const title =
    patch?.title?.trim() ||
    embedded?.title?.trim() ||
    track.title;
  const artist =
    patch?.artist?.trim() ||
    embedded?.artist?.trim() ||
    track.artist;
  const album = patch?.album?.trim() || embedded?.album?.trim() || undefined;
  const genre = patch?.genre?.trim() || embedded?.genre?.trim() || undefined;
  const year =
    typeof patch?.year === "number" && patch.year >= 1900 && patch.year <= 2100
      ? patch.year
      : typeof embedded?.year === "number"
      ? embedded.year
      : undefined;

  return {
    ...track,
    title,
    artist,
    album,
    genre,
    year,
    hasOverride: Boolean(
      patch &&
        (patch.title || patch.artist || patch.album || patch.genre || patch.year)
    ),
    originalTitle: track.title,
    originalArtist: track.artist,
  };
}

export async function loadAllMetadataOverrides(): Promise<MetadataOverride[]> {
  if (isIndexedDbAvailable()) {
    try {
      return await idbGetAll<MetadataOverride>(STORE_NAMES.metadataOverrides);
    } catch {
      // fall back to localStorage
    }
  }
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(OVERRIDES_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MetadataOverride[]) : [];
  } catch {
    return [];
  }
}

function mirrorOverridesToLocalStorage(all: MetadataOverride[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(OVERRIDES_LS_KEY, JSON.stringify(all));
  } catch {
    // ignore quota error
  }
}

export async function saveMetadataOverride(
  trackId: string,
  patch: MetadataPatch,
  sourceVersion?: string
): Promise<MetadataOverride> {
  const existing = await loadAllMetadataOverrides();
  const prev = existing.find((x) => x.trackId === trackId);

  const cleanPatch: MetadataPatch = {};
  if (patch.title?.trim()) cleanPatch.title = normalizeUnicodeQuery(patch.title);
  if (patch.artist?.trim()) cleanPatch.artist = normalizeUnicodeQuery(patch.artist);
  if (patch.album?.trim()) cleanPatch.album = normalizeUnicodeQuery(patch.album);
  if (patch.genre?.trim()) cleanPatch.genre = normalizeUnicodeQuery(patch.genre);
  if (
    typeof patch.year === "number" &&
    Number.isFinite(patch.year) &&
    patch.year >= 1900 &&
    patch.year <= 2100
  ) {
    cleanPatch.year = Math.floor(patch.year);
  }

  const record: MetadataOverride = {
    trackId,
    patch: cleanPatch,
    sourceVersion,
    revision: (prev?.revision ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  };

  if (isIndexedDbAvailable()) {
    try {
      await idbPut(STORE_NAMES.metadataOverrides, record);
    } catch {
      // fallback below
    }
  }

  const nextAll = [...existing.filter((x) => x.trackId !== trackId), record];
  mirrorOverridesToLocalStorage(nextAll);
  return record;
}

export async function restoreOriginalMetadata(trackId: string): Promise<void> {
  if (isIndexedDbAvailable()) {
    try {
      await idbDelete(STORE_NAMES.metadataOverrides, trackId);
    } catch {
      // ignore
    }
  }
  const existing = await loadAllMetadataOverrides();
  mirrorOverridesToLocalStorage(existing.filter((x) => x.trackId !== trackId));
}

export async function lookupMusicBrainzCandidates(
  title: string,
  artist: string
): Promise<{
  ok: boolean;
  candidates: MetadataLookupCandidate[];
  error?: string;
}> {
  const qTitle = normalizeUnicodeQuery(title);
  const qArtist = normalizeUnicodeQuery(artist);
  if (!qTitle) {
    return { ok: false, candidates: [], error: "Track title is required." };
  }
  try {
    const params = new URLSearchParams({ title: qTitle });
    if (qArtist && qArtist.toLowerCase() !== "google drive") {
      params.set("artist", qArtist);
    }
    const res = await fetch(`/api/metadata/lookup?${params.toString()}`, {
      cache: "no-store",
    });
    const data = (await res.json()) as {
      candidates?: MetadataLookupCandidate[];
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        candidates: [],
        error: data.error || "Metadata lookup unavailable right now.",
      };
    }
    return { ok: true, candidates: data.candidates || [] };
  } catch {
    return {
      ok: false,
      candidates: [],
      error: "Could not reach metadata lookup service.",
    };
  }
}
