import crypto from "crypto";
import type { CustomPlaylist, JacketThemeKey } from "@/types/music";

const LIBRARY_FILENAME = "betimusic-library.json";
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
  version: 1;
  updatedAt: string;
  favorites: string[];
  playlists: CustomPlaylist[];
}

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
  raw = raw.replace(/\\\\n/g, "\n").replace(/\\n/g, "\n").replace(/\r/g, "").trim();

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
  });

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description ||
        tokenData.error ||
        "Failed to authenticate Google Service Account."
    );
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
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Drive search failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { files?: Array<{ id: string }> };
  return data.files?.[0]?.id || null;
}

function sanitizeLibrary(raw: unknown): CloudLibraryPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<CloudLibraryPayload>;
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
          trackIds: p.trackIds.filter((id): id is string => typeof id === "string"),
          coverImage:
            typeof p.coverImage === "string" && p.coverImage.startsWith("data:image/")
              ? p.coverImage
              : undefined,
        }))
    : [];

  return {
    version: 1,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
    favorites,
    playlists,
  };
}

export async function readLibraryFromDrive(): Promise<CloudLibraryPayload | null> {
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  if (!folderId) return null;

  const token = await getServiceAccountAccessToken();
  const fileId = await findLibraryFileId(token, folderId);
  if (!fileId) return null;

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    }
  );

  if (!res.ok) {
    throw new Error(`Failed to read ${LIBRARY_FILENAME} (${res.status}).`);
  }

  const text = (await res.text()).trim();
  if (!text || text === "{}") return null;
  try {
    const json = JSON.parse(text);
    const parsed = sanitizeLibrary(json);
    if (!parsed || (parsed.favorites.length === 0 && parsed.playlists.length === 0)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function writeLibraryToDrive(input: {
  favorites: string[];
  playlists: CustomPlaylist[];
}): Promise<CloudLibraryPayload> {
  const folderId = extractFolderId(process.env.GOOGLE_DRIVE_FOLDER_ID);
  if (!folderId) {
    throw new Error("GOOGLE_DRIVE_FOLDER_ID is not configured.");
  }

  const token = await getServiceAccountAccessToken();
  const payload: CloudLibraryPayload = {
    version: 1,
    updatedAt: new Date().toISOString(),
    favorites: input.favorites,
    playlists: input.playlists,
  };
  const bodyString = JSON.stringify(payload, null, 2);

  const existingId = await findLibraryFileId(token, folderId);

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
      }
    );
    if (!updateRes.ok) {
      const errText = await updateRes.text();
      throw new Error(`Failed to update ${LIBRARY_FILENAME} (${updateRes.status}): ${errText}`);
    }
    return payload;
  }

  // Create betimusic-library.json inside the MUSIC folder using multipart upload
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
    }
  );

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Failed to create ${LIBRARY_FILENAME} (${createRes.status}): ${errText}`);
  }

  return payload;
}
