import crypto from "crypto";
import type {
  FocusProfile,
  ListeningEvent,
  MetadataOverride,
  PlaybackCheckpoint,
} from "@/data/schemas/v2";
import type { CustomPlaylist, JacketThemeKey } from "@/types/music";

const LIBRARY_FILENAME = "betimusic-library.json";
const MAX_PAYLOAD_BYTES = 4 * 1024 * 1024;
const VALID_THEMES: JacketThemeKey[] = [
  "midnight",
  "coastal",
  "dune",
  "clay",
  "harbor",
  "sage",
  "rose",
  "terracotta",
  "lavender",
  "amber",
];

export interface CloudLibraryPayload {
  version: 1 | 2;
  revision: number;
  updatedAt: string;
  favorites: string[];
  favoriteTombstones?: Record<string, string>;
  playlists: CustomPlaylist[];
  playlistTombstones?: Record<string, string>;
  metadataOverrides?: MetadataOverride[];
  focusProfiles?: FocusProfile[];
  lastCheckpoint?: PlaybackCheckpoint | null;
  listeningEvents?: ListeningEvent[];
}

export type CloudLibraryReadResult =
  | { status: "missing"; library: null }
  | { status: "corrupt"; library: null; error: string }
  | { status: "ok"; library: CloudLibraryPayload };

let cachedToken: { accessToken: string; expiresAt: number } | null = null;

function extractFolderId(raw: string | undefined): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed.split("?")[0].trim();
}

function getNormalizedPrivateKey(): string {
  let raw = (process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "").trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1);
  }
  raw = raw
    .replace(/\\\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\r/g, "")
    .trim();

  const match = raw.match(
    /-----BEGIN ([A-Z ]+)-----([\s\S]+?)-----END \1-----/
  );
  if (match) {
    const label = match[1].trim();
    const body = match[2].replace(/\s+/g, "");
    const wrapped = body.match(/.{1,64}/g)?.join("\n") || body;
    return `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----\n`;
  }
  return raw;
}

export function isCloudSyncConfigured(): boolean {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const key = getNormalizedPrivateKey();
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  return Boolean(
    email &&
      key &&
      folderId &&
      key.includes("BEGIN PRIVATE KEY") &&
      !email.includes("your_service_account")
  );
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

async function getServiceAccountAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt > now + 60) {
    return cachedToken.accessToken;
  }

  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const privateKey = getNormalizedPrivateKey();
  if (!email || !privateKey) {
    throw new Error("Google Service Account credentials are not configured.");
  }

  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: email,
      scope: "https://www.googleapis.com/auth/drive",
      aud: "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
    })
  );

  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = base64Url(signer.sign(privateKey));
  const assertion = `${unsigned}.${signature}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error("Failed to authenticate Google Service Account.");
  }

  cachedToken = {
    accessToken: tokenData.access_token,
    expiresAt: now + (tokenData.expires_in || 3600),
  };

  return cachedToken.accessToken;
}

async function findLibraryFileId(
  accessToken: string,
  folderId: string
): Promise<string | null> {
  const q = `'${folderId}' in parents and name = '${LIBRARY_FILENAME}' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: "files(id,name)",
    pageSize: "1",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    }
  );

  if (!res.ok) {
    throw new Error(`Drive search failed (${res.status}).`);
  }

  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id || null;
}

function sanitizeTombstones(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === "string" && typeof v === "string" && k.length < 128) {
      out[k] = v;
    }
  }
  return out;
}

export function sanitizeLibraryPayload(raw: unknown): CloudLibraryPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Partial<CloudLibraryPayload>;
  const hasKnownKey =
    "favorites" in obj || "playlists" in obj || "version" in obj;
  if (!hasKnownKey) return null;

  const favorites = Array.isArray(obj.favorites)
    ? obj.favorites.filter((x): x is string => typeof x === "string")
    : [];
  const playlists = Array.isArray(obj.playlists)
    ? obj.playlists
        .filter(
          (p): p is CustomPlaylist =>
            Boolean(p) &&
            typeof p.id === "string" &&
            typeof p.name === "string" &&
            Array.isArray(p.trackIds)
        )
        .map((p) => ({
          ...p,
          theme: VALID_THEMES.includes(p.theme) ? p.theme : "dune",
          trackIds: p.trackIds.filter(
            (id): id is string => typeof id === "string"
          ),
          coverImage:
            typeof p.coverImage === "string" &&
            p.coverImage.startsWith("data:image/") &&
            p.coverImage.length <= 600_000
              ? p.coverImage
              : undefined,
        }))
    : [];

  const revision =
    typeof obj.revision === "number" && Number.isFinite(obj.revision) && obj.revision >= 0
      ? Math.floor(obj.revision)
      : 1;

  return {
    version: obj.version === 2 ? 2 : 1,
    revision,
    updatedAt:
      typeof obj.updatedAt === "string"
        ? obj.updatedAt
        : new Date().toISOString(),
    favorites,
    favoriteTombstones: sanitizeTombstones(obj.favoriteTombstones),
    playlists,
    playlistTombstones: sanitizeTombstones(obj.playlistTombstones),
    metadataOverrides: Array.isArray(obj.metadataOverrides)
      ? (obj.metadataOverrides as MetadataOverride[]).slice(0, 2000)
      : [],
    focusProfiles: Array.isArray(obj.focusProfiles)
      ? (obj.focusProfiles as FocusProfile[]).slice(0, 100)
      : [],
    lastCheckpoint:
      obj.lastCheckpoint && typeof obj.lastCheckpoint === "object"
        ? (obj.lastCheckpoint as PlaybackCheckpoint)
        : null,
    listeningEvents: Array.isArray(obj.listeningEvents)
      ? (obj.listeningEvents as ListeningEvent[]).slice(-500)
      : [],
  };
}

export async function readLibraryStatusFromDrive(): Promise<CloudLibraryReadResult> {
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  if (!folderId) return { status: "missing", library: null };

  const token = await getServiceAccountAccessToken();
  const fileId = await findLibraryFileId(token, folderId);
  if (!fileId) return { status: "missing", library: null };

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    }
  );

  if (!res.ok) {
    throw new Error(`Failed to read ${LIBRARY_FILENAME} (${res.status}).`);
  }

  const text = (await res.text()).trim();
  if (!text) {
    return {
      status: "corrupt",
      library: null,
      error: "Cloud library file is empty/corrupted.",
    };
  }
  try {
    const json = JSON.parse(text);
    const parsed = sanitizeLibraryPayload(json);
    if (!parsed) {
      return {
        status: "corrupt",
        library: null,
        error: "Cloud library schema is invalid.",
      };
    }
    return { status: "ok", library: parsed };
  } catch {
    return {
      status: "corrupt",
      library: null,
      error: "Cloud library JSON could not be parsed.",
    };
  }
}

export async function readLibraryFromDrive(): Promise<CloudLibraryPayload | null> {
  const res = await readLibraryStatusFromDrive();
  return res.status === "ok" ? res.library : null;
}

export type WriteLibraryResult =
  | { ok: true; library: CloudLibraryPayload }
  | { ok: false; conflict: true; remoteLibrary: CloudLibraryPayload }
  | { ok: false; conflict: false; error: string };

export async function writeLibraryToDrive(input: {
  expectedRevision?: number;
  force?: boolean;
  favorites: string[];
  favoriteTombstones?: Record<string, string>;
  playlists: CustomPlaylist[];
  playlistTombstones?: Record<string, string>;
  metadataOverrides?: MetadataOverride[];
  focusProfiles?: FocusProfile[];
  lastCheckpoint?: PlaybackCheckpoint | null;
  listeningEvents?: ListeningEvent[];
}): Promise<WriteLibraryResult> {
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  if (!folderId) {
    return {
      ok: false,
      conflict: false,
      error: "GOOGLE_DRIVE_FOLDER_ID is not configured.",
    };
  }

  const token = await getServiceAccountAccessToken();
  const existingId = await findLibraryFileId(token, folderId);

  let currentRemoteRevision = 0;
  if (existingId) {
    const current = await readLibraryStatusFromDrive();
    if (current.status === "corrupt" && !input.force) {
      return {
        ok: false,
        conflict: false,
        error:
          "Cloud library file appears corrupted. Refusing automatic overwrite.",
      };
    }
    if (current.status === "ok") {
      currentRemoteRevision = current.library.revision;
      if (
        typeof input.expectedRevision === "number" &&
        !input.force &&
        input.expectedRevision < currentRemoteRevision
      ) {
        return {
          ok: false,
          conflict: true,
          remoteLibrary: current.library,
        };
      }
    }
  }

  const nextRevision = Math.max(currentRemoteRevision, input.expectedRevision ?? 0) + 1;
  const payload: CloudLibraryPayload = {
    version: 2,
    revision: nextRevision,
    updatedAt: new Date().toISOString(),
    favorites: input.favorites,
    favoriteTombstones: sanitizeTombstones(input.favoriteTombstones),
    playlists: input.playlists,
    playlistTombstones: sanitizeTombstones(input.playlistTombstones),
    metadataOverrides: (input.metadataOverrides ?? []).slice(0, 2000),
    focusProfiles: (input.focusProfiles ?? []).slice(0, 100),
    lastCheckpoint: input.lastCheckpoint ?? null,
    listeningEvents: (input.listeningEvents ?? []).slice(-500),
  };

  const bodyString = JSON.stringify(payload, null, 2);
  if (Buffer.byteLength(bodyString, "utf8") > MAX_PAYLOAD_BYTES) {
    return {
      ok: false,
      conflict: false,
      error: "Sync payload exceeds maximum size limit (4 MB).",
    };
  }

  if (existingId) {
    const updateRes = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingId
      )}?uploadType=media&supportsAllDrives=true`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: bodyString,
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      }
    );
    if (!updateRes.ok) {
      return {
        ok: false,
        conflict: false,
        error: `Failed to update cloud library (${updateRes.status}).`,
      };
    }
    return { ok: true, library: payload };
  }

  const boundary = `betimusic_${Date.now()}`;
  const metadata = JSON.stringify({
    name: LIBRARY_FILENAME,
    mimeType: "application/json",
    parents: [folderId],
  });

  const multipartBody = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    metadata,
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    bodyString,
    `--${boundary}--`,
  ].join("\r\n");

  const createRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    }
  );

  if (!createRes.ok) {
    return {
      ok: false,
      conflict: false,
      error: `Failed to create cloud library (${createRes.status}).`,
    };
  }

  return { ok: true, library: payload };
}
