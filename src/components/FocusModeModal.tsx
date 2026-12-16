"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AmbientMode, DriveTrack, EqPresetKey } from "@/types/music";
import { EQ_PRESET_SPECS } from "@/lib/audioEngine";
import { loadLyricsPref, saveLyricsPref } from "@/lib/storage";
import { formatTrackTitle } from "@/lib/trackDisplay";
import {
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  SearchIcon,
  ShuffleIcon,
} from "./Icons";
import { BetiMascot } from "./BetiMascot";
import { VinylDisc } from "./VinylDisc";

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

interface FocusModeModalProps {
  open: boolean;
  currentTrack: DriveTrack | null;
  quickTracks: DriveTrack[];
  cleanTitles: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  isShuffle: boolean;
  isRepeat: boolean;
  isFavorite: boolean;
  currentTime: number;
  duration: number;
  ambientMode: AmbientMode;
  eqPreset: EqPresetKey;
  playbackRate: number;
  loopA: number | null;
  loopB: number | null;
  onClose: () => void;
  onSelectTrack: (track: DriveTrack) => void;
  onQuickPlay: (shuffle: boolean) => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleFavorite: () => void;
  onChangeAmbientMode: (mode: AmbientMode) => void;
  onSelectArtist: (artist: string) => void;
  onOpenAudioControls: () => void;
  onCycleLoop: () => void;
}

const focusLyricsCache = new Map<string, LyricsResponse>();

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function parseLrc(lrc: string | null | undefined): ParsedLine[] {
  if (!lrc) return [];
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

export function FocusModeModal({
  open,
  currentTrack,
  quickTracks,
  cleanTitles,
  isPlaying,
  isBuffering,
  isShuffle,
  isRepeat,
  isFavorite,
  currentTime,
  duration,
  ambientMode,
  eqPreset,
  playbackRate,
  loopA,
  loopB,
  onClose,
  onSelectTrack,
  onQuickPlay,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onToggleRepeat,
  onToggleFavorite,
  onChangeAmbientMode,
  onSelectArtist,
  onOpenAudioControls,
  onCycleLoop,
}: FocusModeModalProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsResult, setLyricsResult] = useState<LyricsResponse | null>(null);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [offsetSec, setOffsetSec] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [manualQuery, setManualQuery] = useState("");

  const fetchedTrackIdRef = useRef("");
  const fetchedHadDurRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [open, onClose]);

  const toggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Browser may disallow fullscreen in certain embedded contexts
    }
  };

  const fetchLyrics = useCallback(
    async (track: DriveTrack, customQuery?: string) => {
      const pref = loadLyricsPref(track.id);
      const qToUse = customQuery !== undefined ? customQuery : pref.query || "";
      const durSec = duration > 0 ? Math.round(duration) : 0;
      const cacheKey = `${track.id}:${durSec}:${qToUse}`;

      fetchedTrackIdRef.current = track.id;
      fetchedHadDurRef.current = duration > 0;
      setOffsetSec(pref.offsetSec);
      if (qToUse) setManualQuery(qToUse);

      if (customQuery === undefined && focusLyricsCache.has(cacheKey)) {
        const cached = focusLyricsCache.get(cacheKey)!;
        setLyricsResult(cached);
        const savedIdx =
          pref.candidateId !== undefined && cached.candidates
            ? cached.candidates.findIndex((c) => c.id === pref.candidateId)
            : -1;
        setCandidateIdx(savedIdx >= 0 ? savedIdx : 0);
        setLyricsLoading(false);
        return;
      }

      const seq = ++fetchSeqRef.current;
      setLyricsLoading(true);
      setLyricsResult(null);

      try {
        const params = new URLSearchParams();
        if (qToUse) {
          params.set("q", qToUse);
        } else {
          params.set("title", track.title);
          params.set("artist", track.artist);
        }
        if (durSec > 0) params.set("duration", String(durSec));

        const res = await fetch(`/api/lyrics?${params.toString()}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as LyricsResponse;
        if (seq !== fetchSeqRef.current) return;

        focusLyricsCache.set(cacheKey, data);
        setLyricsResult(data);

        if (customQuery !== undefined) {
          setCandidateIdx(0);
          saveLyricsPref(track.id, {
            query: customQuery,
            candidateId: data.candidates?.[0]?.id,
          });
          if (data.found) setShowSearch(false);
        } else {
          const savedIdx =
            pref.candidateId !== undefined && data.candidates
              ? data.candidates.findIndex((c) => c.id === pref.candidateId)
              : -1;
          setCandidateIdx(savedIdx >= 0 ? savedIdx : 0);
        }
      } catch {
        if (seq !== fetchSeqRef.current) return;
        setLyricsResult({ found: false, error: "Could not load lyrics" });
      } finally {
        if (seq === fetchSeqRef.current) setLyricsLoading(false);
      }
    },
    [duration]
  );

  useEffect(() => {
    if (!open || !currentTrack) return;
    const hasDur = duration > 0;
    const needFetch =
      currentTrack.id !== fetchedTrackIdRef.current ||
      (!fetchedHadDurRef.current && hasDur && !lyricsLoading);
    if (needFetch) {
      setShowSearch(false);
      setManualQuery(loadLyricsPref(currentTrack.id).query || "");
      void fetchLyrics(currentTrack);
    }
  }, [open, currentTrack, duration, lyricsLoading, fetchLyrics]);

  const candidates = useMemo(
    () => lyricsResult?.candidates || [],
    [lyricsResult]
  );
  const activeCandidate = useMemo(() => {
    if (candidates.length > 0) return candidates[candidateIdx] || candidates[0];
    if (lyricsResult?.found) {
      return {
        id: 0,
        trackName: currentTrack?.title || "",
        artistName: currentTrack?.artist || "",
        duration: lyricsResult.duration ?? null,
        syncedLyrics: lyricsResult.syncedLyrics ?? null,
        plainLyrics: lyricsResult.plainLyrics ?? null,
      };
    }
    return null;
  }, [candidates, candidateIdx, lyricsResult, currentTrack]);

  const syncedLines = useMemo(
    () => parseLrc(activeCandidate?.syncedLyrics),
    [activeCandidate?.syncedLyrics]
  );

  const activeLineIdx = useMemo(() => {
    if (syncedLines.length === 0) return -1;
    const effective = currentTime + offsetSec + 0.15;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i += 1) {
      if (effective >= syncedLines[i].timeSec) idx = i;
      else break;
    }
    return idx;
  }, [syncedLines, currentTime, offsetSec]);

  useEffect(() => {
    if (!open || activeLineIdx < 0) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [open, activeLineIdx]);

  if (!open) return null;

  const shownTitle = currentTrack
    ? formatTrackTitle(currentTrack.title, cleanTitles)
    : "No track selected";
  const remaining = duration > 0 ? Math.max(0, duration - currentTime) : 0;

  const cycleVersion = () => {
    if (!currentTrack || candidates.length <= 1) return;
    const nextIdx = (candidateIdx + 1) % candidates.length;
    setCandidateIdx(nextIdx);
    const chosen = candidates[nextIdx];
    if (chosen) saveLyricsPref(currentTrack.id, { candidateId: chosen.id });
  };

  const nudgeOffset = (delta: number) => {
    if (!currentTrack) return;
    setOffsetSec((prev) => {
      const next = Math.max(-60, Math.min(60, Math.round((prev + delta) * 10) / 10));
      saveLyricsPref(currentTrack.id, { offsetSec: next });
      return next;
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Focus mode"
      style={{ backgroundColor: "var(--bg-backdrop)" }}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden"
    >
      {/* Atmospheric theme glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 20% 25%, var(--bg-glow-1), transparent 55%), radial-gradient(circle at 80% 75%, var(--bg-glow-2), transparent 55%)",
        }}
      />

      {/* Top Bar */}
      <header className="relative z-10 flex items-center justify-between gap-3 px-5 sm:px-8 py-4 border-b border-[var(--hairline)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            style={{
              backgroundColor: "var(--nav-active-bg)",
              color: "var(--nav-active-text)",
            }}
            className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider shrink-0"
          >
            Focus
          </span>
          <span className="text-xs font-medium text-[var(--text-secondary)] truncate hidden sm:inline">
            Distraction-free lyrics &amp; listening stage
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Quick Ambient Switcher */}
          <div className="hidden sm:flex items-center gap-1 p-1 rounded-full border border-[var(--hairline)] bg-[var(--surface-subtle)]">
            {(["off", "rain", "waves"] as const).map((m) => {
              const active = ambientMode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChangeAmbientMode(m)}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--nav-active-bg)",
                          color: "var(--nav-active-text)",
                        }
                      : undefined
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold capitalize transition-colors ${
                    active ? "" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void toggleBrowserFullscreen()}
            className="min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
          >
            {isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close focus mode"
            className="min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-bold text-[var(--text-primary)]"
          >
            &times; Close
          </button>
        </div>
      </header>

      {/* Main Split Stage: Left Vinyl Identity + Right Large Synced Lyrics */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-5 sm:px-10 py-6 grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-8 items-center overflow-y-auto lg:overflow-hidden">
        {/* Left: Vinyl Artwork + Track Info + Quick Audio Chips */}
        <div className="flex flex-col items-center lg:items-start text-center lg:text-left gap-5">
          <div className="relative flex items-center justify-center">
            <div className="w-40 h-40 sm:w-48 sm:h-48 rounded-3xl bg-gradient-to-br from-[#274160] via-[#172A40] to-[#0D1A2B] border border-white/20 shadow-[0_24px_48px_-14px_rgba(0,0,0,0.65)] relative z-10 overflow-hidden flex items-center justify-center text-[#F4F1EC]">
              <BetiMascot pose={isPlaying ? "sparkle" : "wave"} width={116} height={96} />
              <div className="jacket-spine" style={{ left: "10px" }} />
              <div className="jacket-sheen" />
            </div>
            <div className="w-40 h-40 sm:w-48 sm:h-48 -ml-20 rounded-full relative z-0">
              <VinylDisc
                labelColor="#D8CBB2"
                spinning={isPlaying}
                className="vinyl-disc-inline"
              />
            </div>
          </div>

          <div className="min-w-0 w-full space-y-1">
            <h2 className="heading-tight text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] leading-tight">
              {shownTitle}
            </h2>
            {currentTrack ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSelectArtist(currentTrack.artist);
                }}
                className="text-sm sm:text-base font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
              >
                {isBuffering ? "Loading audio..." : currentTrack.artist}
              </button>
            ) : (
              <div className="pt-2 flex flex-wrap justify-center lg:justify-start gap-2">
                <button
                  type="button"
                  disabled={quickTracks.length === 0}
                  onClick={() => onQuickPlay(false)}
                  style={{
                    backgroundColor: "var(--nav-active-bg)",
                    color: "var(--nav-active-text)",
                  }}
                  className="min-h-[38px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:opacity-90 disabled:opacity-40"
                >
                  <PlayIcon size={12} />
                  <span>Play Now</span>
                </button>
                <button
                  type="button"
                  disabled={quickTracks.length === 0}
                  onClick={() => onQuickPlay(true)}
                  className="min-h-[38px] px-3.5 rounded-xl subtle-btn text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <ShuffleIcon size={13} />
                  <span>Shuffle</span>
                </button>
              </div>
            )}
          </div>

          {/* Quick Audio Chips: EQ, Speed, A-B Loop */}
          <div className="flex flex-wrap justify-center lg:justify-start gap-2">
            <button
              type="button"
              onClick={onOpenAudioControls}
              className="min-h-[34px] px-3 rounded-full subtle-btn text-xs font-semibold text-[var(--text-primary)]"
            >
              EQ: {EQ_PRESET_SPECS[eqPreset].label}
            </button>
            <button
              type="button"
              onClick={onOpenAudioControls}
              className="min-h-[34px] px-3 rounded-full subtle-btn text-xs font-semibold text-[var(--text-primary)] tabular-nums"
            >
              Speed: {playbackRate}x
            </button>
            <button
              type="button"
              disabled={!currentTrack || duration <= 0}
              onClick={onCycleLoop}
              style={
                loopA !== null
                  ? {
                      backgroundColor: "var(--nav-active-bg)",
                      color: "var(--nav-active-text)",
                    }
                  : undefined
              }
              className={`min-h-[34px] px-3 rounded-full text-xs font-bold tabular-nums disabled:opacity-40 ${
                loopA !== null ? "" : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              {loopA !== null && loopB !== null
                ? `Loop ${formatClock(loopA)}-${formatClock(loopB)}`
                : loopA !== null
                ? `Set B (A=${formatClock(loopA)})`
                : "A-B Loop"}
            </button>
          </div>
        </div>

        {/* Right: Large Cinema Synced Lyrics Panel */}
        <div className="h-[340px] lg:h-full lg:max-h-[62dvh] rounded-3xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-5 sm:p-6 flex flex-col min-h-0">
          {/* Lyrics Tools Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--hairline)] shrink-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                Synced Lyrics
              </span>
              {candidates.length > 1 && (
                <button
                  type="button"
                  onClick={cycleVersion}
                  className="px-2 py-0.5 rounded-lg subtle-btn text-[11px] font-bold text-[var(--text-primary)]"
                >
                  V{candidateIdx + 1}/{candidates.length}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSearch((v) => !v)}
                className="px-2 py-0.5 rounded-lg subtle-btn text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
              >
                <SearchIcon size={11} />
                <span>Find</span>
              </button>
            </div>

            {syncedLines.length > 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => nudgeOffset(-0.5)}
                  className="px-2 py-0.5 rounded-lg subtle-btn text-[11px] font-bold tabular-nums"
                >
                  -0.5s
                </button>
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums px-1">
                  {offsetSec > 0 ? `+${offsetSec.toFixed(1)}s` : `${offsetSec.toFixed(1)}s`}
                </span>
                <button
                  type="button"
                  onClick={() => nudgeOffset(0.5)}
                  className="px-2 py-0.5 rounded-lg subtle-btn text-[11px] font-bold tabular-nums"
                >
                  +0.5s
                </button>
              </div>
            )}
          </div>

          {showSearch && currentTrack && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = manualQuery.trim();
                if (q) void fetchLyrics(currentTrack, q);
              }}
              className="flex items-center gap-2 mb-3 shrink-0"
            >
              <input
                type="text"
                value={manualQuery}
                onChange={(e) => setManualQuery(e.target.value)}
                placeholder="Search song title or artist..."
                className="flex-1 min-h-[36px] px-3 rounded-xl subtle-btn text-xs text-[var(--text-primary)]"
              />
              <button
                type="submit"
                style={{
                  backgroundColor: "var(--nav-active-bg)",
                  color: "var(--nav-active-text)",
                }}
                className="min-h-[36px] px-3.5 rounded-xl text-xs font-bold"
              >
                Search
              </button>
            </form>
          )}

          {/* Lyrics Scroll Canvas */}
          <div className="flex-1 min-h-0 overflow-y-auto shelf-scroll pr-2">
            {!currentTrack ? (
              <div className="space-y-3 py-2">
                <p className="text-xs font-semibold text-[var(--text-secondary)]">
                  Pick a song below to start Focus Mode &amp; synced lyrics:
                </p>
                {quickTracks.length === 0 ? (
                  <p className="text-sm text-[var(--text-secondary)] py-6 text-center">
                    No tracks loaded yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5" role="list">
                    {quickTracks.slice(0, 10).map((t, idx) => (
                      <li key={t.id}>
                        <button
                          type="button"
                          onClick={() => onSelectTrack(t)}
                          className="w-full px-3 py-2 rounded-xl subtle-btn flex items-center justify-between gap-2 text-left"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className="text-[11px] font-bold text-[var(--text-secondary)] w-5 tabular-nums">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs font-bold text-[var(--text-primary)] truncate">
                                {formatTrackTitle(t.title, cleanTitles)}
                              </span>
                              <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                                {t.artist}
                              </span>
                            </span>
                          </span>
                          <PlayIcon size={11} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : lyricsLoading ? (
              <div className="h-full flex items-center justify-center text-sm font-medium text-[var(--text-secondary)]">
                Finding lyrics...
              </div>
            ) : syncedLines.length > 0 ? (
              <div className="py-12 space-y-3">
                {syncedLines.map((line, idx) => {
                  const isActive = idx === activeLineIdx;
                  const isPast = idx < activeLineIdx;
                  return (
                    <button
                      key={`${line.timeSec}-${idx}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      onClick={() => onSeek(Math.max(0, line.timeSec - offsetSec))}
                      className={`block w-full text-left rounded-xl px-2 py-1 transition-all duration-200 ${
                        isActive
                          ? "text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] scale-[1.01] origin-left"
                          : isPast
                          ? "text-sm sm:text-base font-medium text-[var(--text-secondary)] opacity-45 hover:opacity-80"
                          : "text-sm sm:text-base font-semibold text-[var(--text-secondary)] opacity-75 hover:opacity-100"
                      }`}
                    >
                      {line.text}
                    </button>
                  );
                })}
              </div>
            ) : activeCandidate?.plainLyrics ? (
              <pre className="whitespace-pre-wrap font-sans text-sm sm:text-base leading-relaxed text-[var(--text-primary)] opacity-90">
                {activeCandidate.plainLyrics}
              </pre>
            ) : (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-center">
                <p className="text-sm font-semibold text-[var(--text-secondary)]">
                  {lyricsResult?.error || "No lyrics found for this track."}
                </p>
                <button
                  type="button"
                  onClick={() => setShowSearch(true)}
                  className="px-3 py-1.5 rounded-xl subtle-btn text-xs font-bold text-[var(--text-primary)]"
                >
                  Search Manually
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Minimal Transport Bar */}
      <footer className="relative z-10 border-t border-[var(--hairline)] px-5 sm:px-10 py-4 bg-[var(--header-bg)] backdrop-blur-md">
        <div className="max-w-3xl mx-auto space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold tabular-nums text-[var(--text-secondary)] w-11">
              {formatClock(currentTime)}
            </span>
            <input
              type="range"
              aria-label="Seek track"
              min={0}
              max={duration > 0 ? Math.floor(duration) : 100}
              value={duration > 0 ? Math.min(Math.floor(currentTime), Math.floor(duration)) : 0}
              disabled={!currentTrack || duration <= 0}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="nai-seek flex-1"
            />
            <span className="text-xs font-semibold tabular-nums text-[var(--text-secondary)] w-12 text-right">
              -{formatClock(remaining)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Toggle shuffle"
              style={
                isShuffle
                  ? {
                      backgroundColor: "var(--nav-active-bg)",
                      color: "var(--nav-active-text)",
                    }
                  : undefined
              }
              className={`min-h-[38px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                isShuffle ? "" : "subtle-btn text-[var(--text-secondary)]"
              }`}
            >
              <ShuffleIcon size={13} />
              <span className="hidden sm:inline">Shuffle</span>
            </button>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={!currentTrack}
                onClick={onPrev}
                aria-label="Previous track"
                className="w-10 h-10 rounded-full subtle-btn flex items-center justify-center text-[var(--text-primary)]"
              >
                <PrevIcon size={16} />
              </button>
              <button
                type="button"
                disabled={!currentTrack}
                onClick={onTogglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                style={{
                  backgroundColor: "var(--nav-active-bg)",
                  color: "var(--nav-active-text)",
                }}
                className="w-12 h-12 rounded-full flex items-center justify-center shadow-md hover:opacity-90 transition-opacity"
              >
                {isPlaying ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
              </button>
              <button
                type="button"
                disabled={!currentTrack}
                onClick={onNext}
                aria-label="Next track"
                className="w-10 h-10 rounded-full subtle-btn flex items-center justify-center text-[var(--text-primary)]"
              >
                <NextIcon size={16} />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleRepeat}
                aria-label="Toggle repeat"
                style={
                  isRepeat
                    ? {
                        backgroundColor: "var(--nav-active-bg)",
                        color: "var(--nav-active-text)",
                      }
                    : undefined
                }
                className={`min-h-[38px] px-3 rounded-xl text-xs font-bold ${
                  isRepeat ? "" : "subtle-btn text-[var(--text-secondary)]"
                }`}
              >
                Repeat
              </button>
              <button
                type="button"
                disabled={!currentTrack}
                onClick={onToggleFavorite}
                aria-label="Toggle favorite"
                className={`w-10 h-10 rounded-xl subtle-btn flex items-center justify-center ${
                  isFavorite ? "text-[#6F9FC8]" : "text-[var(--text-secondary)]"
                }`}
              >
                <HeartIcon filled={isFavorite} />
              </button>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
