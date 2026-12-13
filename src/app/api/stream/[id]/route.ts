import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";

const DRIVE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,80}$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unlocked = await isSessionUnlocked();
  if (!unlocked) {
    return NextResponse.json({ error: "Locked" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!DRIVE_ID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Invalid file ID" }, { status: 400 });
  }

  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: "Google Drive API key is not configured." },
      { status: 500 }
    );
  }

  const rangeHeader = request.headers.get("range");
  const upstreamHeaders: Record<string, string> = {};
  if (rangeHeader) {
    upstreamHeaders.Range = rangeHeader;
  }

  const upstreamUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    id
  )}?alt=media&key=${encodeURIComponent(apiKey)}`;

  const upstream = await fetch(upstreamUrl, {
    headers: upstreamHeaders,
    cache: "no-store",
  });

  if (!upstream.ok && upstream.status !== 206) {
    return NextResponse.json(
      { error: `Failed to stream audio (${upstream.status}).` },
      { status: upstream.status }
    );
  }

  const responseHeaders = new Headers();
  responseHeaders.set(
    "Content-Type",
    upstream.headers.get("content-type") || "audio/mpeg"
  );
  responseHeaders.set("Accept-Ranges", "bytes");
  responseHeaders.set("Cache-Control", "private, max-age=3600");

  const contentLength = upstream.headers.get("content-length");
  if (contentLength) responseHeaders.set("Content-Length", contentLength);

  const contentRange = upstream.headers.get("content-range");
  if (contentRange) responseHeaders.set("Content-Range", contentRange);

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}
