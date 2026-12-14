import type { DriveTrack } from "@/types/music";

const AUDIO_EXTENSIONS = /\.(mp3|m4a|wav|ogg|flac|aac|opus|webm)$/i;

interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  createdTime?: string;
}

interface GoogleDriveListResponse {
  files?: GoogleDriveFile[];
  nextPageToken?: string;
  error?: { message?: string; code?: number };
}

export function parseTrackFilename(filename: string): {
  title: string;
  artist: string;
} {
  const withoutExt = filename.replace(AUDIO_EXTENSIONS, "").trim();
  const clean = withoutExt.replace(/_/g, " ").replace(/\s+/g, " ");
  const separatorMatch = clean.split(/\s+-\s+/);
  if (separatorMatch.length >= 2) {
    const artist = separatorMatch[0].trim();
    const title = separatorMatch.slice(1).join(" - ").trim();
    if (artist && title) {
      return { title, artist };
    }
  }
  return { title: clean || filename, artist: "Google Drive" };
}

function extractFolderId(raw: string | undefined): string {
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

export async function fetchDriveAudioTracks(): Promise<DriveTrack[]> {
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  if (!apiKey || !folderId) {
    return [];
  }

  const allTracks: DriveTrack[] = [];
  let pageToken: string | undefined;
  let safetyPages = 0;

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
      { cache: "no-store" }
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
      if (!isAudio) continue;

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
    safetyPages += 1;
  } while (pageToken && safetyPages < 10);

  return allTracks;
}
