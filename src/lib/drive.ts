import type { DriveTrack } from "@/types/music";

const AUDIO_EXTENSIONS = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm)$/i;
const MAX_DRIVE_PAGES = 100; // Up to 20,000 tracks safely
const DRIVE_FETCH_TIMEOUT_MS = 15000;
const MEMBERSHIP_CACHE_TTL_MS = 300_000; // 5 minutes

interface AuthorizedCacheState {
  folderId: string;
  ids: Set<string>;
  fetchedAt: number;
  expiresAt: number;
}

const globalForDriveCache = globalThis as typeof globalThis & {
  __betiAuthorizedDriveCache?: AuthorizedCacheState | null;
};

interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
  parents?: string[];
  trashed?: boolean;
}

interface GoogleDriveListResponse {
  files?: GoogleDriveFile[];
  nextPageToken?: string;
  error?: { message?: string; code?: number };
}

export interface DriveTrackFetchResult {
  tracks: DriveTrack[];
  truncated: boolean;
  pagesFetched: number;
}

export function parseTrackFilename(filename: string): {
  title: string;
  artist: string;
} {
  const withoutExt = filename.replace(AUDIO_EXTENSIONS, "").trim();
  const clean = withoutExt.replace(/_/g, " ").replace(/\s+/g, " ");
  const separatorMatch = clean.split(/\s+[-–—]\s+/);
  if (separatorMatch.length >= 2) {
    const artist = separatorMatch[0].trim();
    const title = separatorMatch.slice(1).join(" - ").trim();
    if (artist && title) {
      return { title, artist };
    }
  }
  return { title: clean || filename, artist: "Google Drive" };
}

export function extractFolderId(raw: string | undefined): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed.split("?")[0].trim();
}

export function isDriveConfigured(): boolean {
  const key = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  return Boolean(
    key &&
      folderId &&
      key !== "your_google_drive_api_key_here" &&
      folderId !== "your_google_drive_folder_id_here"
  );
}

export async function fetchDriveAudioTracksWithMeta(): Promise<DriveTrackFetchResult> {
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  if (!apiKey || !folderId) {
    return { tracks: [], truncated: false, pagesFetched: 0 };
  }

  const allTracks: DriveTrack[] = [];
  const seenIds = new Set<string>();
  let pageToken: string | undefined;
  let pagesFetched = 0;

  const query = `'${folderId}' in parents and trashed = false`;

  do {
    const params = new URLSearchParams({
      q: query,
      key: apiKey,
      fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime)",
      pageSize: "200",
      orderBy: "name",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });

    if (pageToken) {
      params.set("pageToken", pageToken);
    }

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(DRIVE_FETCH_TIMEOUT_MS),
      }
    );

    const data = (await res.json()) as GoogleDriveListResponse;

    if (!res.ok) {
      throw new Error(
        data.error?.message || `Google Drive API returned status ${res.status}`
      );
    }

    const files = data.files || [];
    for (const file of files) {
      const isAudio =
        file.mimeType?.startsWith("audio/") || AUDIO_EXTENSIONS.test(file.name);
      if (!isAudio || seenIds.has(file.id)) continue;

      seenIds.add(file.id);
      const { title, artist } = parseTrackFilename(file.name);
      allTracks.push({
        id: file.id,
        name: file.name,
        title,
        artist,
        mimeType: file.mimeType || "audio/mpeg",
        size: file.size ? Number(file.size) : undefined,
        modifiedTime: file.modifiedTime,
        createdTime: file.createdTime,
      });
    }

    pageToken = data.nextPageToken;
    pagesFetched += 1;
  } while (pageToken && pagesFetched < MAX_DRIVE_PAGES);

  const now = Date.now();
  globalForDriveCache.__betiAuthorizedDriveCache = {
    folderId,
    ids: seenIds,
    fetchedAt: now,
    expiresAt: now + MEMBERSHIP_CACHE_TTL_MS,
  };

  return {
    tracks: allTracks,
    truncated: Boolean(pageToken),
    pagesFetched,
  };
}

export async function fetchDriveAudioTracks(): Promise<DriveTrack[]> {
  const result = await fetchDriveAudioTracksWithMeta();
  return result.tracks;
}

/**
 * Verifies a Drive file ID is an active audio file inside the configured library folder.
 * Uses the recent catalog cache first, then falls back to a lightweight metadata check.
 */
export async function isTrackAuthorizedInLibrary(
  fileId: string
): Promise<boolean> {
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  if (!apiKey || !folderId) return false;

  const now = Date.now();
  const cached = globalForDriveCache.__betiAuthorizedDriveCache;
  if (cached && cached.folderId === folderId && cached.expiresAt > now) {
    if (cached.ids.has(fileId)) {
      return true;
    }
    // If cache is older than 15s, refresh once in case a new song was just uploaded
    if (now - cached.fetchedAt < 15_000) {
      return false;
    }
  }

  try {
    await fetchDriveAudioTracksWithMeta();
    const refreshed = globalForDriveCache.__betiAuthorizedDriveCache;
    return Boolean(
      refreshed && refreshed.folderId === folderId && refreshed.ids.has(fileId)
    );
  } catch {
    return false;
  }
}

export function clearDriveMembershipCache(): void {
  globalForDriveCache.__betiAuthorizedDriveCache = null;
}
