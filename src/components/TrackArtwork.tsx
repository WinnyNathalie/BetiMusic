"use client";

import React, { useState } from "react";

interface TrackArtworkProps {
  trackId: string;
  title: string;
  artist: string;
  swatch: string;
}

function getMonogram(artist: string, title: string): string {
  const source =
    artist && artist.toLowerCase() !== "google drive" ? artist : title;
  const words = source
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return (words[0]?.slice(0, 2) || "BM").toUpperCase();
}

export function TrackArtwork({
  trackId,
  title,
  artist,
  swatch,
}: TrackArtworkProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const monogram = getMonogram(artist, title);

  return (
    <span
      className="relative w-9 h-9 rounded-lg shrink-0 overflow-hidden border border-white/15 shadow-sm flex items-center justify-center"
      style={{ background: swatch }}
      aria-hidden="true"
    >
      {(!loaded || failed) && (
        <span className="text-[11px] font-extrabold tracking-tight text-white/95 drop-shadow-sm select-none">
          {monogram}
        </span>
      )}
      {!failed && (
        <img
          src={`/api/cover/${encodeURIComponent(trackId)}`}
          alt=""
          width={36}
          height={36}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </span>
  );
}
