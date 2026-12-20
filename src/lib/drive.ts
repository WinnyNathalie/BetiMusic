import type { DriveTrack } from "@/types/music";

const AUDIO_EXTENSIONS = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm)$/i;
const MAX_DRIVE_PAGES = 100; // Up to 20,000 tracks safely
const DRIVE_FETCH_TIMEOUT_MS = 15000;
const MEMBERSHIP_CACHE_TTL_MS = 60_000;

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

let cachedAuthorizedIds: {
  folderId: string;
  ids: Set<string>;
  expiresAt: number;
} | null = null;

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

  cachedAuthorizedIds = {
    folderId,
    ids: seenIds,
    expiresAt: Date.now() + MEMBERSHIP_CACHE_TTL_MS,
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

  if (
    cachedAuthorizedIds &&
    cachedAuthorizedIds.folderId === folderId &&
    cachedAuthorizedIds.expiresAt > Date.now() &&
    cachedAuthorizedIds.ids.has(fileId)
  ) {
    return true;
  }

  try {
    const params = new URLSearchParams({
      key: apiKey,
      fields: "id,name,mimeType,parents,trashed",
      supportsAllDrives: "true",
    });
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        fileId
      )}?${params.toString()}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return false;

    const file = (await res.json()) as GoogleDriveFile;
    if (file.trashed) return false;
    const inConfiguredFolder =
      Array.isArray(file.parents) && file.parents.includes(folderId);
    const isAudio =
      Boolean(file.mimeType?.startsWith("audio/")) ||
      AUDIO_EXTENSIONS.test(file.name || "");

    if (inConfiguredFolder && isAudio) {
      if (
        cachedAuthorizedIds &&
        cachedAuthorizedIds.folderId === folderId &&
        cachedAuthorizedIds.expiresAt > Date.now()
      ) {
        cachedAuthorizedIds.ids.add(fileId);
      }
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function clearDriveMembershipCache(): void {
  cachedAuthorizedIds = null;
}
