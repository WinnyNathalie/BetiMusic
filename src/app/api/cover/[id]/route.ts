import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";
import { extractId3Cover } from "@/lib/id3";

const DRIVE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,80}$/;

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

  try {
    // Fetch only the first 320KB to read the ID3v2 APIC album cover tag quickly
    const upstreamUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      id
    )}?alt=media&key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(upstreamUrl, {
      headers: { Range: "bytes=0-327679" },
      cache: "no-store",
    });

    if (!upstream.ok && upstream.status !== 206) {
      return new NextResponse(null, {
        status: 404,
        headers: { "Cache-Control": "private, max-age=3600" },
      });
    }

    const arrayBuf = await upstream.arrayBuffer();
    const cover = extractId3Cover(new Uint8Array(arrayBuf));

    if (!cover) {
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
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
