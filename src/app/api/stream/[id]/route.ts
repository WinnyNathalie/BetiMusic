import { NextResponse } from "next/server";
import { isSessionUnlocked } from "@/lib/auth";
import { isTrackAuthorizedInLibrary } from "@/lib/drive";

const DRIVE_ID_PATTERN = /^[a-zA-Z0-9_-]{10,80}$/;
const STREAM_CONNECT_TIMEOUT_MS = 18_000;

function isAllowedAudioContentType(contentType: string | null): boolean {
  if (!contentType) return true;
  const lower = contentType.toLowerCase();
  return (
    lower.startsWith("audio/") ||
    lower.startsWith("application/octet-stream") ||
    lower.startsWith("video/mp4") ||
    lower.startsWith("video/webm")
  );
}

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
  if (rangeHeader !== null) {
    const range = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!range || (!range[1] && !Number(range[2])) ||
        (range[1] && range[2] && Number(range[1]) > Number(range[2]))) {
      return new Response(null, { status: 416, headers: { "Accept-Ranges": "bytes" } });
    }
    upstreamHeaders.Range = rangeHeader.trim();
  }

  const upstreamUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    id
  )}?alt=media&key=${encodeURIComponent(apiKey)}`;

  const connectController = new AbortController();
  const connectTimer = setTimeout(() => {
    connectController.abort();
  }, STREAM_CONNECT_TIMEOUT_MS);

  try {
    // Launch Drive library membership verification and upstream media connection concurrently
    // so cold starts avoid sequential double round-trips; abort upstream immediately if unauthorized.
    const upstreamPromise = fetch(upstreamUrl, {
      headers: upstreamHeaders,
      cache: "no-store",
      signal: connectController.signal,
    });
    upstreamPromise.catch(() => undefined);

    const authorized = await isTrackAuthorizedInLibrary(id);
    if (!authorized) {
      clearTimeout(connectTimer);
      connectController.abort();
      void upstreamPromise.then((res) => res.body?.cancel().catch(() => undefined));
      return NextResponse.json(
        { error: "Track is not in the configured library." },
        { status: 404 }
      );
    }

    const upstream = await upstreamPromise;
    clearTimeout(connectTimer);

    if (upstream.status === 416) {
      const headers = new Headers();
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) headers.set("Content-Range", contentRange);
      return new Response(null, { status: 416, headers });
    }

    if (!upstream.ok && upstream.status !== 206) {
      return NextResponse.json(
        { error: "Failed to stream audio." },
        { status: upstream.status >= 500 ? 502 : upstream.status }
      );
    }

    const upstreamType = upstream.headers.get("content-type");
    if (!isAllowedAudioContentType(upstreamType)) {
      return NextResponse.json(
        { error: "Unsupported media content type." },
        { status: 415 }
      );
    }

    const responseHeaders = new Headers();
    responseHeaders.set("Content-Type", upstreamType || "audio/mpeg");
    responseHeaders.set("Accept-Ranges", "bytes");
    responseHeaders.set("Cache-Control", "private, no-store");
    responseHeaders.set("X-Content-Type-Options", "nosniff");

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) responseHeaders.set("Content-Length", contentLength);

    const contentRange = upstream.headers.get("content-range");
    if (contentRange) responseHeaders.set("Content-Range", contentRange);

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    clearTimeout(connectTimer);
    return NextResponse.json(
      { error: "Upstream audio stream timed out or failed." },
      { status: 504 }
    );
  }
}
