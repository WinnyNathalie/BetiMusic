"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { DriveTrack } from "@/types/music";

interface LyricsResponse {
  found: boolean;
  trackName?: string;
  artistName?: string;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  error?: string;
}

interface ParsedLine {
  timeSec: number;
  text: string;
}

interface LyricsModalProps {
  open: boolean;
  track: DriveTrack | null;
  currentTime: number;
  onSeek: (sec: number) => void;
  onClose: () => void;
}

const sessionLyricsCache = new Map<string, LyricsResponse>();

function parseLrc(lrc: string): ParsedLine[] {
  const lines: ParsedLine[] = [];
  const regex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    regex.lastIndex = 0;
    while ((match = regex.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] || "0";
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      timestamps.push(mins * 60 + secs + frac);
    }
    const text = rawLine.replace(regex, "").trim();
    if (timestamps.length === 0) continue;
    for (const timeSec of timestamps) {
      lines.push({ timeSec, text: text || "..." });
    }
  }

  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

export function LyricsModal({
  open,
  track,
  currentTime,
  onSeek,
  onClose,
}: LyricsModalProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LyricsResponse | null>(null);
  const [manualQuery, setManualQuery] = useState("");
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !track) return;
    setManualQuery("");

    const cached = sessionLyricsCache.get(track.id);
    if (cached) {
      setResult(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setResult(null);

    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
    });

    fetch(`/api/lyrics?${params.toString()}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data: LyricsResponse) => {
        if (cancelled) return;
        sessionLyricsCache.set(track.id, data);
        setResult(data);
      })
      .catch(() => {
        if (!cancelled) {
          setResult({ found: false, error: "Unable to load lyrics right now." });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, track]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualQuery.trim();
    if (!q || !track) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/lyrics?q=${encodeURIComponent(q)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as LyricsResponse;
      sessionLyricsCache.set(track.id, data);
      setResult(data);
    } catch {
      setResult({ found: false, error: "Unable to search lyrics right now." });
    } finally {
      setLoading(false);
    }
  };

  const syncedLines = useMemo(() => {
    if (!result?.syncedLyrics) return [];
    return parseLrc(result.syncedLyrics);
  }, [result?.syncedLyrics]);

  const activeIndex = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i += 1) {
      if (currentTime + 0.25 >= syncedLines[i].timeSec) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [syncedLines, currentTime]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [open, activeIndex]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lyrics-modal-title"
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-glass rounded-3xl p-5 sm:p-6 w-full max-w-md max-h-[82dvh] flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--hairline)] shrink-0">
          <div className="min-w-0">
            <h2
              id="lyrics-modal-title"
              className="heading-tight text-base font-bold text-[var(--text-primary)] truncate"
            >
              {track ? track.title : "Lyrics"}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
              {track ? track.artist : "Select a track to view lyrics"}
              {syncedLines.length > 0 ? " • Synced" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lyrics"
            className="min-h-[36px] min-w-[36px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] shrink-0"
          >
            &times;
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto shelf-scroll pr-1">
          {!track ? (
            <p className="py-12 text-center text-sm text-[var(--text-secondary)]">
              Play a track first to load lyrics.
            </p>
          ) : loading ? (
            <p
              className="py-12 text-center text-sm font-medium text-[var(--text-secondary)]"
              role="status"
            >
              Finding lyrics...
            </p>
          ) : syncedLines.length > 0 ? (
            <div className="space-y-1.5 py-2">
              {syncedLines.map((line, i) => {
                const isActive = i === activeIndex;
                const isPast = activeIndex >= 0 && i < activeIndex;
                return (
                  <button
                    key={`${line.timeSec}-${i}`}
                    ref={isActive ? activeLineRef : null}
                    type="button"
                    onClick={() => onSeek(line.timeSec)}
                    className={`w-full text-left px-3 py-2 rounded-xl transition-all duration-200 ${
                      isActive
                        ? "bg-[var(--surface-hover)] text-[var(--text-primary)] text-base font-bold"
                        : isPast
                        ? "text-[var(--text-secondary)] opacity-60 text-sm font-medium hover:opacity-100"
                        : "text-[var(--text-secondary)] text-sm font-medium hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]"
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
          ) : result?.plainLyrics ? (
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-[var(--text-primary)] py-1">
              {result.plainLyrics}
            </pre>
          ) : (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {result?.error || "No lyrics found for this track."}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Try searching by exact song title below.
              </p>
            </div>
          )}
        </div>

        {track && (
          <form
            onSubmit={(e) => void handleManualSearch(e)}
            className="pt-3 border-t border-[var(--hairline)] flex items-center gap-2 shrink-0"
          >
            <label htmlFor="lyrics-manual-search" className="sr-only">
              Search lyrics manually
            </label>
            <input
              id="lyrics-manual-search"
              type="text"
              value={manualQuery}
              onChange={(e) => setManualQuery(e.target.value)}
              placeholder="Wrong match? Search song title..."
              className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--input-bg)] border border-[var(--hairline)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
            />
            <button
              type="submit"
              disabled={!manualQuery.trim() || loading}
              className="min-h-[40px] px-3.5 rounded-xl subtle-btn text-xs font-bold shrink-0"
            >
              Find
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
