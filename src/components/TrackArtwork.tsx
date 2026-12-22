"use client";

import { coverFor } from "@/lib/offlineCache";
import React, { useEffect, useRef, useState } from "react";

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
  const target = useRef<HTMLSpanElement>(null);
  const [source, setSource] = useState("");
  useEffect(() => {
    let active = true;
    let url = "";
    const observer = new IntersectionObserver(records => {
      if (!records.some(r => r.isIntersecting)) return;
      observer.disconnect();
      void coverFor(trackId).then(blob => {
        if (!active) return;
        url = blob ? URL.createObjectURL(blob) : "";
        setLoaded(false);
        setFailed(!blob);
        setSource(url);
      });
    });
    if (target.current) observer.observe(target.current);
    return () => {
      active = false;
      observer.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [trackId]);
  const monogram = getMonogram(artist, title);

  return (
    <span ref={target}
      className="relative w-9 h-9 rounded-lg shrink-0 overflow-hidden border border-white/15 shadow-sm flex items-center justify-center"
      style={{ background: swatch }}
      aria-hidden="true"
    >
      {(!loaded || failed) && (
        <span className="text-[11px] font-extrabold tracking-tight text-white/95 drop-shadow-sm select-none">
          {monogram}
        </span>
      )}
      {source && !failed && (
        <img
          src={source}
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
