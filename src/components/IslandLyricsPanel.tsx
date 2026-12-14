"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { DriveTrack } from "@/types/music";
import { loadLyricsPref, saveLyricsPref } from "@/lib/storage";
import { SearchIcon } from "./Icons";

interface LyricsCandidate {
  id: number;
  trackName: string;
  artistName: string;
  duration: number | null;
  syncedLyrics: string | null;
  plainLyrics: string | null;
}

interface LyricsResponse {
  found: boolean;
  trackName?: string;
  artistName?: string;
  duration?: number | null;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  candidates?: LyricsCandidate[];
  error?: string;
}

interface ParsedLine {
  timeSec: number;
  text: string;
}

interface IslandLyricsPanelProps {
  track: DriveTrack | null;
  currentTime: number;
  duration: number;
  onSeek: (sec: number) => void;
}

const sessionLyricsCache = new Map<string, LyricsResponse>();

function formatDur(sec: number | null | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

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

export function IslandLyricsPanel({
  track,
  currentTime,
  duration,
  onSeek,
}: IslandLyricsPanelProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LyricsResponse | null>(null);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [offsetSec, setOffsetSec] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [manualQuery, setManualQuery] = useState("");

  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const roundedDuration = duration > 0 ? Math.round(duration) : 0;

  const resolveInitialIndex = (
    data: LyricsResponse,
    savedCandidateId?: number
  ): number => {
    const list = data.candidates || [];
    if (savedCandidateId && list.length > 0) {
      const idx = list.findIndex((c) => c.id === savedCandidateId);
      if (idx >= 0) return idx;
    }
    return 0;
  };

  useEffect(() => {
    if (!track) {
      setResult(null);
      setOffsetSec(0);
      setCandidateIdx(0);
      return;
    }

    const pref = loadLyricsPref(track.id);
    setOffsetSec(pref.offsetSec);
    setManualQuery(pref.query || "");
    setShowSearch(false);

    const cacheKey = `${track.id}:${roundedDuration}:${pref.query || ""}`;
    const cached = sessionLyricsCache.get(cacheKey);
    if (cached) {
      setResult(cached);
      setCandidateIdx(resolveInitialIndex(cached, pref.candidateId));
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setResult(null);

    const params = pref.query
      ? new URLSearchParams({ q: pref.query })
      : new URLSearchParams({
          title: track.title,
          artist: track.artist,
        });
    if (roundedDuration > 0) {
      params.set("duration", String(roundedDuration));
    }

    fetch(`/api/lyrics?${params.toString()}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data: LyricsResponse) => {
        if (cancelled) return;
        sessionLyricsCache.set(cacheKey, data);
        setResult(data);
        setCandidateIdx(resolveInitialIndex(data, pref.candidateId));
      })
      .catch(() => {
        if (!cancelled) {
          setResult({ found: false, error: "Unable to load lyrics." });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track, roundedDuration]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualQuery.trim();
    if (!q || !track) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ q });
      if (roundedDuration > 0) {
        params.set("duration", String(roundedDuration));
      }
      const res = await fetch(`/api/lyrics?${params.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as LyricsResponse;
      const cacheKey = `${track.id}:${roundedDuration}:${q}`;
      sessionLyricsCache.set(cacheKey, data);
      setResult(data);
      setCandidateIdx(0);
      const firstId = data.candidates?.[0]?.id;
      saveLyricsPref(track.id, { query: q, candidateId: firstId });
      if (data.found) setShowSearch(false);
    } catch {
      setResult({ found: false, error: "Unable to search lyrics." });
    } finally {
      setLoading(false);
    }
  };

  const candidates = result?.candidates || [];
  const activeCandidate =
    candidates[candidateIdx] ||
    (result?.found
      ? {
          id: 0,
          trackName: result.trackName || track?.title || "",
          artistName: result.artistName || track?.artist || "",
          duration: result.duration ?? null,
          syncedLyrics: result.syncedLyrics || null,
          plainLyrics: result.plainLyrics || null,
        }
      : null);

  const syncedLines = useMemo(() => {
    if (!activeCandidate?.syncedLyrics) return [];
    return parseLrc(activeCandidate.syncedLyrics);
  }, [activeCandidate?.syncedLyrics]);

  const activeIndex = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    const effectiveTime = currentTime + offsetSec + 0.15;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i += 1) {
      if (effectiveTime >= syncedLines[i].timeSec) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [syncedLines, currentTime, offsetSec]);

  // Smoothly scroll ONLY inside the Dynamic Island container (never scrolls the page behind it)
  useEffect(() => {
    if (activeIndex < 0) return;
    const box = scrollBoxRef.current;
    const lineEl = activeLineRef.current;
    if (!box || !lineEl) return;
    const targetTop =
      lineEl.offsetTop - box.clientHeight / 2 + lineEl.clientHeight / 2;
    box.scrollTo({
      top: Math.max(0, targetTop),
      behavior: "smooth",
    });
  }, [activeIndex]);

  const cycleVersion = () => {
    if (!track || candidates.length <= 1) return;
    const nextIdx = (candidateIdx + 1) % candidates.length;
    setCandidateIdx(nextIdx);
    const chosen = candidates[nextIdx];
    if (chosen) {
      saveLyricsPref(track.id, { candidateId: chosen.id });
    }
  };

  const nudgeOffset = (delta: number) => {
    if (!track) return;
    setOffsetSec((prev) => {
      const next = Math.max(-60, Math.min(60, Math.round((prev + delta) * 10) / 10));
      saveLyricsPref(track.id, { offsetSec: next });
      return next;
    });
  };

  const resetOffset = () => {
    if (!track) return;
    setOffsetSec(0);
    saveLyricsPref(track.id, { offsetSec: 0 });
  };

  if (!track) {
    return (
      <div className="pt-2 border-t border-white/10 text-center py-4">
        <p className="text-xs text-[var(--island-muted)]">
          Play a track to view lyrics.
        </p>
      </div>
    );
  }

  return (
    <div
      className="pt-2.5 border-t border-white/10 space-y-2"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Compact Controls Row: Version Switcher + Search Toggle + Offset Nudge */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 min-w-0">
          {candidates.length > 1 ? (
            <button
              type="button"
              onClick={cycleVersion}
              aria-label="Switch lyrics version and save as default"
              title="Switch version (saved automatically)"
              className="h-7 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[var(--island-text)] truncate"
            >
              V{candidateIdx + 1}/{candidates.length}
              {activeCandidate?.duration
                ? ` · ${formatDur(activeCandidate.duration)}`
                : ""}
            </button>
          ) : (
            <span className="text-[11px] font-semibold text-[var(--island-muted)]">
              Lyrics
              {activeCandidate?.duration
                ? ` · ${formatDur(activeCandidate.duration)}`
                : ""}
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            aria-label="Search lyrics manually"
            aria-expanded={showSearch}
            title="Search different song title"
            className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-white/10 text-[var(--island-muted)] hover:text-[var(--island-text)] shrink-0"
          >
            <SearchIcon size={12} />
          </button>
        </div>

        {syncedLines.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => nudgeOffset(-0.5)}
              aria-label="Delay lyrics by 0.5 seconds"
              title="Lyrics too early? -0.5s"
              className="h-7 px-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[var(--island-text)] tabular-nums"
            >
              -0.5s
            </button>
            <button
              type="button"
              onClick={resetOffset}
              disabled={offsetSec === 0}
              aria-label="Reset lyric offset"
              title="Reset offset to 0.0s"
              className="h-7 min-w-[38px] px-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[var(--island-text)] tabular-nums"
            >
              {offsetSec > 0 ? `+${offsetSec.toFixed(1)}s` : `${offsetSec.toFixed(1)}s`}
            </button>
            <button
              type="button"
              onClick={() => nudgeOffset(0.5)}
              aria-label="Advance lyrics by 0.5 seconds"
              title="Lyrics too late? +0.5s"
              className="h-7 px-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[var(--island-text)] tabular-nums"
            >
              +0.5s
            </button>
          </div>
        )}
      </div>

      {/* Optional Manual Search Input */}
      {(showSearch || (!loading && !activeCandidate)) && (
        <form
          onSubmit={(e) => void handleManualSearch(e)}
          className="flex items-center gap-1.5"
        >
          <label htmlFor="island-lyrics-search" className="sr-only">
            Search lyrics manually
          </label>
          <input
            id="island-lyrics-search"
            type="text"
            value={manualQuery}
            onChange={(e) => setManualQuery(e.target.value)}
            placeholder="Search song title..."
            className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white/10 border border-white/15 text-[11px] text-[var(--island-text)] placeholder:text-[var(--island-muted)]"
          />
          <button
            type="submit"
            disabled={!manualQuery.trim() || loading}
            className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold text-[var(--island-text)] shrink-0"
          >
            Find
          </button>
        </form>
      )}

      {/* Scrollable Synced / Plain Lyrics View */}
      <div
        ref={scrollBoxRef}
        className="relative max-h-[188px] overflow-y-auto shelf-scroll space-y-1 pr-1"
      >
        {loading ? (
          <p
            className="py-8 text-center text-xs text-[var(--island-muted)]"
            role="status"
          >
            Finding lyrics...
          </p>
        ) : syncedLines.length > 0 ? (
          syncedLines.map((line, i) => {
            const isActive = i === activeIndex;
            const isPast = activeIndex >= 0 && i < activeIndex;
            return (
              <button
                key={`${line.timeSec}-${i}`}
                ref={isActive ? activeLineRef : null}
                type="button"
                onClick={() => onSeek(Math.max(0, line.timeSec - offsetSec))}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-all duration-200 leading-snug ${
                  isActive
                    ? "bg-white/15 text-[var(--island-text)] text-[13px] font-bold"
                    : isPast
                    ? "text-[var(--island-muted)] opacity-50 text-xs font-medium hover:opacity-90"
                    : "text-[var(--island-muted)] opacity-85 text-xs font-medium hover:text-[var(--island-text)] hover:bg-white/10"
                }`}
              >
                {line.text}
              </button>
            );
          })
        ) : activeCandidate?.plainLyrics ? (
          <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--island-text)] opacity-90 px-1 py-1">
            {activeCandidate.plainLyrics}
          </pre>
        ) : (
          <p className="py-5 text-center text-xs text-[var(--island-muted)]">
            {result?.error || "No lyrics found. Try searching above."}
          </p>
        )}
      </div>
    </div>
  );
}
