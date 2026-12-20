import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";
import { isTrackAuthorizedInLibrary } from "@/lib/drive";
import { extractId3Cover } from "@/lib/id3";

const DRIVE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,80}$/;
const MAX_COVER_BYTES = 512 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unlocked = await isSessionUnlocked();
  if (!unlocked) {
    return new NextResponse(null, { status: 401 });
  }

  const { id } = await context.params;
  if (!DRIVE_ID_PATTERN.test(id)) {
    return new NextResponse(null, { status: 400 });
  }

  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  if (!apiKey) {
    return new NextResponse(null, { status: 500 });
  }

  const authorized = await isTrackAuthorizedInLibrary(id);
  if (!authorized) {
    return new NextResponse(null, { status: 404 });
  }

  try {
    // Fetch only the first 320KB to read the ID3v2 APIC album cover tag quickly
    const upstreamUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      id
    )}?alt=media&key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(upstreamUrl, {
      headers: { Range: "bytes=0-327679" },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    if (!upstream.ok && upstream.status !== 206) {
      return new NextResponse(null, {
        status: 404,
        headers: { "Cache-Control": "private, max-age=3600" },
      });
    }

    const arrayBuf = await upstream.arrayBuffer();
    const cover = extractId3Cover(new Uint8Array(arrayBuf));

    if (
      !cover ||
      cover.data.byteLength > MAX_COVER_BYTES ||
      !ALLOWED_IMAGE_TYPES.has(cover.mimeType.toLowerCase())
    ) {
      return new NextResponse(null, {
        status: 404,
        headers: { "Cache-Control": "private, max-age=86400" },
      });
    }

    return new Response(Buffer.from(cover.data), {
      status: 200,
      headers: {
        "Content-Type": cover.mimeType,
        "Cache-Control": "private, max-age=604800, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
