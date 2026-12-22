"use client";

import { PlaybackBadge } from "./PlaybackBadge";
import type { PlaybackSource } from "@/lib/offlineCache";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AmbientMode, DriveTrack } from "@/types/music";
import type { IslandSizeScale, MiniPlayerPresetKey } from "@/types/bridge";
import {
  loadIslandPos,
  loadLyricsPref,
  saveIslandPos,
  saveLyricsPref,
} from "@/lib/storage";
import { formatTrackTitle } from "@/lib/trackDisplay";
import {
  ChevronUpIcon,
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PopoutIcon,
  PrevIcon,
  SearchIcon,
} from "./Icons";

type IslandMode = "compact" | "expanded" | "hidden";
const TOTAL_PAGES = 4;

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

const sessionLyricsCache = new Map<string, LyricsResponse>();

interface DynamicIslandProps {
  audioSource: PlaybackSource | null;
  currentTrack: DriveTrack | null;
  queue: DriveTrack[];
  isPlaying: boolean;
  isBuffering: boolean;
  isShuffle: boolean;
  isRepeat: boolean;
  isFavorite: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  sleepRemainingSec: number | null;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleFavorite: () => void;
  onSetSleepTimer: (minutes: number | null) => void;
  onSelectFromQueue: (track: DriveTrack) => void;
  onReorderQueue?: (fromIdx: number, toIdx: number) => void;
  onRemoveFromQueue?: (trackId: string) => void;
  onSaveQueueAsPlaylist?: () => void;
  cleanTitles?: boolean;
  pipSupported?: boolean;
  pipActive?: boolean;
  onTogglePip?: () => void;
  ambientMode?: AmbientMode;
  ambientVolume?: number;
  onChangeAmbientMode?: (mode: AmbientMode) => void;
  onChangeAmbientVolume?: (vol: number) => void;
  offlineSupported?: boolean;
  isTrackOffline?: boolean;
  isSavingOffline?: boolean;
  onToggleTrackOffline?: () => void;
  focusCountdown?: string | null;
  islandPreset?: MiniPlayerPresetKey;
  islandOpacity?: number;
  islandSize?: IslandSizeScale;
  resetPosToken?: number;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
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

function QuoteBubbleIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg width={16} height={15} viewBox="0 0 17 16" fill="none" aria-hidden="true">
      <path
        d="M3 1.8h11a1.8 1.8 0 0 1 1.8 1.8v6.8A1.8 1.8 0 0 1 14 12.2H8.2L4.2 15v-2.8H3A1.8 1.8 0 0 1 1.2 10.4V3.6A1.8 1.8 0 0 1 3 1.8Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M6.2 5.4v2.1c0 .6-.4 1.1-1 1.3M10.4 5.4v2.1c0 .6-.4 1.1-1 1.3"
        stroke={filled ? "#09111C" : "currentColor"}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function DynamicIsland({
  audioSource,
  currentTrack,
  queue,
  isPlaying,
  isBuffering,
  isShuffle,
  isRepeat,
  isFavorite,
  currentTime,
  duration,
  volume,
  sleepRemainingSec,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onToggleRepeat,
  onToggleFavorite,
  onSetSleepTimer,
  onSelectFromQueue,
  onReorderQueue,
  onRemoveFromQueue,
  onSaveQueueAsPlaylist,
  cleanTitles = true,
  pipSupported = false,
  pipActive = false,
  onTogglePip,
  ambientMode = "off",
  ambientVolume = 0.25,
  onChangeAmbientMode,
  onChangeAmbientVolume,
  offlineSupported = false,
  isTrackOffline = false,
  isSavingOffline = false,
  onToggleTrackOffline,
  focusCountdown = null,
  islandPreset = "control_bar",
  islandOpacity = 1,
  islandSize = "normal",
  resetPosToken = 0,
}: DynamicIslandProps) {
  const [mode, setMode] = useState<IslandMode>("compact");
  const [pageIdx, setPageIdx] = useState(0); // 0=Player, 1=Sound/Ambient, 2=Queue, 3=Sleep
  const [slideDir, setSlideDir] = useState<"next" | "prev">("next");
  const [lyricsOn, setLyricsOn] = useState(false); // Default OFF (optional!)
  const [hiddenSide, setHiddenSide] = useState<"left" | "right">("right");
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [willDock, setWillDock] = useState(false);
  const [lastNonZeroVol, setLastNonZeroVol] = useState(0.85);

  // Lyrics state (anti-glitch VBR guard + async sequence guard + saved prefs)
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsResult, setLyricsResult] = useState<LyricsResponse | null>(null);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [offsetSec, setOffsetSec] = useState(0);
  const [showLyrSearch, setShowLyrSearch] = useState(false);
  const [manualQuery, setManualQuery] = useState("");
  const [queueDragIdx, setQueueDragIdx] = useState<number | null>(null);
  const [queueOverIdx, setQueueOverIdx] = useState<number | null>(null);

  const fetchedTrackIdRef = useRef("");
  const fetchedHadDurationRef = useRef(false);
  const fetchedQueryRef = useRef("");
  const fetchSeqRef = useRef(0);

  const islandRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const touchSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    id: number;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
    dockSide: "left" | "right" | null;
  } | null>(null);

  const clampPoint = useCallback(
    (x: number, y: number, elWidth: number, elHeight: number) => {
      const pad = 12;
      const isMobile = window.innerWidth < 1024;
      const bottomReserve = isMobile ? 74 : 68;
      const maxX = Math.max(pad, window.innerWidth - elWidth - pad);
      const maxY = Math.max(pad, window.innerHeight - elHeight - bottomReserve);
      return {
        x: Math.min(Math.max(pad, x), maxX),
        y: Math.min(Math.max(pad, y), maxY),
      };
    },
    []
  );

  useEffect(() => {
    const saved = loadIslandPos();
    if (saved) {
      if (window.innerWidth >= 1024) {
        const clamped = clampPoint(saved.x, saved.y, 360, 52);
        setCoords(clamped);
      }
      if (saved.hiddenSide) setHiddenSide(saved.hiddenSide);
    }
  }, [clampPoint]);

  useEffect(() => {
    if (islandPreset === "album_card") {
      setMode("expanded");
      setPageIdx(0);
      setLyricsOn(false);
    } else if (islandPreset === "lyrics_widget") {
      setLyricsOn(true);
      setMode((prev) => (prev === "hidden" ? "compact" : prev));
    } else {
      setLyricsOn(false);
      setMode((prev) => (prev === "expanded" ? "compact" : prev));
    }
  }, [islandPreset]);

  useEffect(() => {
    if (resetPosToken <= 0) return;
    saveIslandPos(null);
    setCoords(null);
    setMode(islandPreset === "album_card" ? "expanded" : "compact");
  }, [resetPosToken, islandPreset]);

  const clampCoords = useCallback(() => {
    const el = islandRef.current;
    if (!el) return;
    if (window.innerWidth < 1024) {
      setCoords(null);
      return;
    }
    setCoords((prev) => {
      if (!prev) return null;
      const r = el.getBoundingClientRect();
      return clampPoint(prev.x, prev.y, r.width, r.height);
    });
  }, [clampPoint]);

  useEffect(() => {
    window.addEventListener("resize", clampCoords);
    return () => window.removeEventListener("resize", clampCoords);
  }, [clampCoords]);

  useEffect(() => {
    if (mode === "hidden") return;
    const raf = window.requestAnimationFrame(() => clampCoords());
    return () => window.cancelAnimationFrame(raf);
  }, [mode, pageIdx, lyricsOn, showLyrSearch, clampCoords]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "h" || e.key === "H") {
        setMode((prev) => (prev === "hidden" ? "compact" : "hidden"));
      } else if (e.key === "Escape" && mode === "expanded") {
        setMode("compact");
        setShowLyrSearch(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode]);

  // ==================== SYNCED LYRICS LOADER (SHARED BY COMPACT PILL & EXPANDED) ====================
  const fetchLyrics = useCallback(
    async (track: DriveTrack, forceManualQuery?: string) => {
      const pref = loadLyricsPref(track.id);
      setOffsetSec(pref.offsetSec);
      const hasDur = duration > 0;
      const durKey = hasDur ? Math.round(duration) : 0;
      const qToUse =
        typeof forceManualQuery === "string"
          ? forceManualQuery
          : pref.query || "";

      const sameReady =
        typeof forceManualQuery !== "string" &&
        track.id === fetchedTrackIdRef.current &&
        qToUse === fetchedQueryRef.current &&
        (fetchedHadDurationRef.current || !hasDur);

      if (sameReady) return;

      fetchedTrackIdRef.current = track.id;
      fetchedHadDurationRef.current = hasDur;
      fetchedQueryRef.current = qToUse;

      const cacheKey = `${track.id}:${durKey}:${qToUse}`;
      if (qToUse) setManualQuery(qToUse);
      else setManualQuery("");

      const pickSavedIdx = (resp: LyricsResponse, savedId?: number): number => {
        const list = resp.candidates || [];
        if (savedId && list.length > 0) {
          const foundIdx = list.findIndex((c) => c.id === savedId);
          if (foundIdx >= 0) return foundIdx;
        }
        return 0;
      };

      if (typeof forceManualQuery !== "string" && sessionLyricsCache.has(cacheKey)) {
        fetchSeqRef.current += 1;
        const cached = sessionLyricsCache.get(cacheKey)!;
        setLyricsResult(cached);
        setCandidateIdx(pickSavedIdx(cached, pref.candidateId));
        setLyricsLoading(false);
        return;
      }

      const seq = ++fetchSeqRef.current;
      setLyricsLoading(true);
      setLyricsResult(null);

      const params = qToUse
        ? new URLSearchParams({ q: qToUse })
        : new URLSearchParams({
            title: track.title,
            artist: track.artist,
          });
      if (durKey > 0) params.set("duration", String(durKey));

      try {
        const res = await fetch(`/api/lyrics?${params.toString()}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as LyricsResponse;
        if (seq !== fetchSeqRef.current) return;

        sessionLyricsCache.set(cacheKey, data);
        setLyricsResult(data);

        if (typeof forceManualQuery === "string") {
          setCandidateIdx(0);
          const firstId = data.candidates?.[0]?.id;
          saveLyricsPref(track.id, { query: forceManualQuery, candidateId: firstId });
          if (data.found) setShowLyrSearch(false);
        } else {
          setCandidateIdx(pickSavedIdx(data, pref.candidateId));
        }
      } catch {
        if (seq !== fetchSeqRef.current) return;
        setLyricsResult({ found: false, error: "Unable to load lyrics." });
      } finally {
        if (seq === fetchSeqRef.current) setLyricsLoading(false);
      }
    },
    [duration]
  );

  useEffect(() => {
    if (!lyricsOn) return;
    if (!currentTrack) {
      fetchSeqRef.current += 1;
      fetchedTrackIdRef.current = "";
      fetchedHadDurationRef.current = false;
      setLyricsResult(null);
      setLyricsLoading(false);
      return;
    }

    const hasDur = duration > 0;
    const needFetch =
      currentTrack.id !== fetchedTrackIdRef.current ||
      (!fetchedHadDurationRef.current && hasDur);

    if (needFetch) {
      void fetchLyrics(currentTrack);
    }
  }, [lyricsOn, currentTrack, duration, fetchLyrics]);

  const candidates = useMemo(
    () => lyricsResult?.candidates || [],
    [lyricsResult]
  );
  const activeCandidate = useMemo(() => {
    if (candidates[candidateIdx]) return candidates[candidateIdx];
    if (lyricsResult?.found) {
      return {
        id: 0,
        trackName: lyricsResult.trackName || currentTrack?.title || "",
        artistName: lyricsResult.artistName || currentTrack?.artist || "",
        duration: lyricsResult.duration ?? null,
        syncedLyrics: lyricsResult.syncedLyrics || null,
        plainLyrics: lyricsResult.plainLyrics || null,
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

  const prevLyricLine = activeLineIdx > 0 ? syncedLines[activeLineIdx - 1] : null;
  const activeLyricLine =
    syncedLines.length > 0
      ? syncedLines[activeLineIdx >= 0 ? activeLineIdx : 0]
      : null;
  const nextLyricLine =
    syncedLines.length > 0
      ? syncedLines[activeLineIdx >= 0 ? activeLineIdx + 1 : 1] || null
      : null;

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

  const resetOffset = () => {
    if (!currentTrack) return;
    setOffsetSec(0);
    saveLyricsPref(currentTrack.id, { offsetSec: 0 });
  };

  const handleManualLyricsSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = manualQuery.trim();
    if (!q || !currentTrack) return;
    void fetchLyrics(currentTrack, q);
  };

  // ==================== DRAG & EDGE AUTO-HIDE ====================
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // On mobile expanded mode, reserve touch gestures for horizontal carousel swiping
    if (mode === "expanded" && e.pointerType === "touch") return;
    const target = e.target as HTMLElement;
    if (target.closest("input, select, textarea, a")) return;
    const btn = target.closest("button");
    if (btn && !btn.dataset.dragHandle) return;
    const el = islandRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    dragRef.current = {
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      ox: r.left,
      oy: r.top,
      moved: false,
      dockSide: null,
    };
  };

  useEffect(() => {
    const EDGE_THRESHOLD = 26;

    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const el = islandRef.current;
      if (!drag || !el || e.pointerId !== drag.id) return;

      const dx = e.clientX - drag.sx;
      const dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) > 6) {
        drag.moved = true;
        setIsDragging(true);
      }
      if (!drag.moved) return;

      const r = el.getBoundingClientRect();
      const rawX = drag.ox + dx;
      const bottomReserve = window.innerWidth < 1024 ? 74 : 12;
      const nextY = Math.min(
        Math.max(12, drag.oy + dy),
        Math.max(12, window.innerHeight - r.height - bottomReserve)
      );

      if (mode === "hidden") {
        const x = hiddenSide === "left" ? 0 : window.innerWidth - r.width;
        setCoords({ x, y: nextY });
        return;
      }

      const clampedX = Math.min(Math.max(0, rawX), window.innerWidth - r.width);
      setCoords({ x: clampedX, y: nextY });

      const nearLeft = rawX <= EDGE_THRESHOLD || e.clientX <= 34;
      const nearRight =
        rawX + r.width >= window.innerWidth - EDGE_THRESHOLD ||
        e.clientX >= window.innerWidth - 34;

      if (nearLeft) {
        drag.dockSide = "left";
        setWillDock(true);
      } else if (nearRight) {
        drag.dockSide = "right";
        setWillDock(true);
      } else {
        drag.dockSide = null;
        setWillDock(false);
      }
    };

    const onEnd = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.id) return;

      if (drag.moved) {
        setIsDragging(false);
        setWillDock(false);
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 140);

        if (drag.dockSide && mode !== "hidden") {
          const side = drag.dockSide;
          setHiddenSide(side);
          setMode("hidden");
          saveIslandPos({
            x: side === "left" ? 28 : Math.max(28, window.innerWidth - 384),
            y: Math.min(
              Math.max(56, drag.oy + (e.clientY - drag.sy)),
              window.innerHeight - 104
            ),
            hiddenSide: side,
          });
        } else {
          const el = islandRef.current;
          if (el) {
            const r = el.getBoundingClientRect();
            saveIslandPos({ x: r.left, y: r.top, hiddenSide });
          }
        }
      }
      dragRef.current = null;
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
  }, [mode, hiddenSide]);

  // Mobile horizontal touch swipe between carousel pages
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (mode !== "expanded" || e.touches.length !== 1) return;
    const target = e.target as HTMLElement;
    if (target.closest("input[type='range'], input[type='text']")) return;
    touchSwipeRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchSwipeRef.current;
    touchSwipeRef.current = null;
    if (!start || mode !== "expanded" || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      if (dx < 0) goNextPage();
      else goPrevPage();
    }
  };

  const goPrevPage = () => {
    setSlideDir("prev");
    setPageIdx((p) => (p - 1 + TOTAL_PAGES) % TOTAL_PAGES);
  };

  const goNextPage = () => {
    setSlideDir("next");
    setPageIdx((p) => (p + 1) % TOTAL_PAGES);
  };

  const goToPage = (idx: number) => {
    if (idx === pageIdx) return;
    setSlideDir(idx > pageIdx ? "next" : "prev");
    setPageIdx(idx);
  };

  const restoreFromEdge = () => {
    if (suppressClickRef.current) return;
    setMode("compact");
    if (window.innerWidth < 1024) {
      setCoords(null);
      return;
    }
    const compactW = Math.min(window.innerWidth * 0.94, 356);
    const nextX =
      hiddenSide === "left"
        ? 24
        : Math.max(24, window.innerWidth - compactW - 24);
    setCoords((prev) => ({
      x: nextX,
      y: prev ? Math.min(Math.max(16, prev.y), window.innerHeight - 96) : 16,
    }));
  };

  const handleToggleMute = () => {
    if (volume > 0) {
      setLastNonZeroVol(volume);
      onVolumeChange(0);
    } else {
      onVolumeChange(lastNonZeroVol || 0.8);
    }
  };

  const title = currentTrack
    ? formatTrackTitle(currentTrack.title, cleanTitles)
    : "No track selected";
  const artist = currentTrack
    ? isBuffering
      ? "Loading audio..."
      : currentTrack.artist
    : "Choose a track to play";

  const remainingSec = duration > 0 ? Math.max(0, duration - currentTime) : 0;
  const showCompactLiveLyric =
    mode === "compact" && lyricsOn && Boolean(activeLyricLine?.text);
  const isSplitDesktopLyrics = mode === "expanded" && lyricsOn && pageIdx === 0;
  const slideAnimClass =
    slideDir === "next" ? "island-slide-next" : "island-slide-prev";

  const hiddenStyle: React.CSSProperties =
    mode === "hidden" && coords
      ? {
          top: `${Math.min(
            Math.max(56, coords.y),
            typeof window !== "undefined" ? window.innerHeight - 104 : 300
          )}px`,
          transform: "none",
        }
      : {};

  const scaleFactor =
    islandSize === "compact" ? "0.92" : islandSize === "large" ? "1.08" : undefined;
  const clampedOpacity = Math.max(0.5, Math.min(1, islandOpacity));

  const customStyle: React.CSSProperties = {
    ...(mode !== "hidden" && coords
      ? { left: `${coords.x}px`, top: `${coords.y}px` }
      : {}),
    ...(clampedOpacity < 0.995 ? { opacity: clampedOpacity } : {}),
    ...(scaleFactor ? { scale: scaleFactor } : {}),
  };

  if (mode === "hidden") {
    return (
      <div
        ref={islandRef}
        role="region"
        aria-label="Hidden music player handle"
        onPointerDown={handlePointerDown}
        style={hiddenStyle}
        className={`nai-island on-dark nai-hidden-bar ${
          hiddenSide === "left" ? "nai-hidden-left" : "nai-hidden-right"
        }`}
      >
        <button
          type="button"
          data-drag-handle="true"
          onClick={restoreFromEdge}
          aria-label="Show Dynamic Island player"
          title="Show player (H)"
          className="nai-line-btn"
        >
          <span className="nai-line-pill" aria-hidden="true" />
        </button>
      </div>
    );
  }

  const renderCinemaLyricsContent = () => (
    <div className="space-y-1.5" onPointerDown={(e) => e.stopPropagation()}>
      {/* Compact sync tools bar */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 min-w-0">
          {candidates.length > 1 ? (
            <button
              type="button"
              onClick={cycleVersion}
              aria-label="Switch lyrics version"
              className="h-6 px-2 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[#F4F1EC] truncate"
            >
              V{candidateIdx + 1}/{candidates.length}
              {activeCandidate?.duration
                ? ` · ${formatClock(activeCandidate.duration)}`
                : ""}
            </button>
          ) : (
            <span className="text-[10px] font-semibold text-[#6F9FC8]">
              Synced Lyrics
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowLyrSearch((v) => !v)}
            aria-label="Search lyrics manually"
            className="w-6 h-6 rounded-md flex items-center justify-center hover:bg-white/15 text-[#A9BCCF] hover:text-white shrink-0"
          >
            <SearchIcon size={11} />
          </button>
        </div>

        {syncedLines.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => nudgeOffset(-0.5)}
              aria-label="Delay lyrics 0.5 seconds"
              className="h-6 px-1.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[#F4F1EC] tabular-nums"
            >
              -0.5s
            </button>
            <button
              type="button"
              onClick={resetOffset}
              disabled={offsetSec === 0}
              aria-label="Reset lyrics offset"
              className="h-6 min-w-[34px] px-1 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[#F4F1EC] tabular-nums"
            >
              {offsetSec > 0 ? `+${offsetSec.toFixed(1)}s` : `${offsetSec.toFixed(1)}s`}
            </button>
            <button
              type="button"
              onClick={() => nudgeOffset(0.5)}
              aria-label="Advance lyrics 0.5 seconds"
              className="h-6 px-1.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[#F4F1EC] tabular-nums"
            >
              +0.5s
            </button>
          </div>
        )}
      </div>

      {/* Optional manual search bar */}
      {(showLyrSearch || (!lyricsLoading && !activeCandidate)) && (
        <form onSubmit={handleManualLyricsSearch} className="flex items-center gap-1.5">
          <label htmlFor="mobile-lyrics-search" className="sr-only">
            Search lyrics manually
          </label>
          <input
            id="mobile-lyrics-search"
            type="text"
            value={manualQuery}
            onChange={(e) => setManualQuery(e.target.value)}
            placeholder="Search song title..."
            className="flex-1 min-w-0 h-7 px-2 rounded-md bg-white/10 border border-white/15 text-[11px] text-white placeholder:text-[#A9BCCF]"
          />
          <button
            type="submit"
            disabled={!manualQuery.trim() || lyricsLoading}
            className="h-7 px-2.5 rounded-md bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white shrink-0"
          >
            Find
          </button>
        </form>
      )}

      {/* Cinema 3-line view */}
      {lyricsLoading ? (
        <p className="py-3 text-center text-xs text-[#A9BCCF]" role="status">
          Finding lyrics...
        </p>
      ) : syncedLines.length > 0 && activeLyricLine ? (
        <div key={activeLineIdx} className="lyric-glide space-y-0.5 py-0.5">
          {prevLyricLine && (
            <button
              type="button"
              onClick={() => onSeek(Math.max(0, prevLyricLine.timeSec - offsetSec))}
              className="block w-full text-left text-[11px] font-medium text-[#A9BCCF]/50 truncate hover:text-[#A9BCCF]"
            >
              {prevLyricLine.text}
            </button>
          )}
          <p className="text-[13px] font-bold text-white leading-snug line-clamp-2">
            {activeLyricLine.text}
          </p>
          {nextLyricLine && (
            <button
              type="button"
              onClick={() => onSeek(Math.max(0, nextLyricLine.timeSec - offsetSec))}
              className="block w-full text-left text-[11.5px] font-medium text-[#A9BCCF] truncate hover:text-white"
            >
              {nextLyricLine.text}
            </button>
          )}
        </div>
      ) : activeCandidate?.plainLyrics ? (
        <pre className="max-h-[96px] overflow-y-auto shelf-scroll whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-[#E2E8F0]">
          {activeCandidate.plainLyrics}
        </pre>
      ) : (
        <p className="py-2 text-center text-xs text-[#A9BCCF]">
          {lyricsResult?.error || "No lyrics found. Try searching above."}
        </p>
      )}
    </div>
  );

  return (
    <div
      ref={islandRef}
      role="region"
      aria-label="Dynamic Island music player"
      onPointerDown={handlePointerDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      style={customStyle}
      className={`nai-island on-dark ${
        coords ? "island-custom-pos" : "island-default-pos"
      } ${isDragging ? "is-dragging" : ""} ${willDock ? "will-dock" : ""} ${
        mode === "compact"
          ? "rounded-full px-3 py-1.5 w-[min(94vw,356px)]"
          : isSplitDesktopLyrics
          ? "rounded-[24px] px-3 py-2.5 w-[min(94vw,368px)] sm:w-[min(94vw,596px)]"
          : "rounded-[24px] px-2.5 py-2.5 w-[min(94vw,368px)] sm:w-[min(94vw,436px)]"
      }`}
    >
      {mode === "compact" ? (
        /* ==================== COMPACT PILL (46px TALL: TRACK OR LIVE LYRIC) ==================== */
        <div className="flex items-center justify-between gap-2 min-h-[34px]">
          <button
            type="button"
            data-drag-handle="true"
            onClick={() => {
              if (!suppressClickRef.current) setMode("expanded");
            }}
            aria-label="Expand Dynamic Island"
            className={`flex items-center gap-2 min-w-0 flex-1 min-h-[34px] pl-1 ${
              showCompactLiveLyric ? "justify-center text-center" : "text-left"
            }`}
          >
            {showCompactLiveLyric ? (
              <>
                <span className="text-xs font-bold text-[#6F9FC8] shrink-0" aria-hidden="true">
                  &#9834;
                </span>
                <span
                  key={activeLineIdx}
                  className="lyric-glide text-xs font-bold truncate text-white"
                >
                  {activeLyricLine?.text}
                </span>
              </>
            ) : (
              <>
                {isPlaying ? (
                  <span
                    className="inline-flex items-center gap-0.5 eq-playing shrink-0"
                    aria-hidden="true"
                  >
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                  </span>
                ) : (
                  <span
                    className="w-2 h-2 rounded-full bg-[#6F9FC8]/65 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="text-xs font-semibold truncate flex-1 text-[var(--island-text)]">
                  {title}
                </span>
                {focusCountdown && (
                  <span className="px-1.5 py-0.5 rounded-full bg-white/15 text-[10px] font-bold tabular-nums text-[#D8CBB2] shrink-0">
                    {focusCountdown}
                  </span>
                )}
              </>
            )}
            <PlaybackBadge source={audioSource} />
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            {!showCompactLiveLyric && islandPreset !== "minimal_pill" && (
              <button
                type="button"
                onClick={onPrev}
                disabled={!currentTrack}
                aria-label="Previous track"
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors text-[var(--island-text)]"
              >
                <PrevIcon size={12} />
              </button>
            )}
            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? "Pause" : "Play"}
              style={
                showCompactLiveLyric
                  ? undefined
                  : {
                      backgroundColor: "var(--island-accent)",
                      color: "var(--island-accent-ink)",
                    }
              }
              className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-opacity ${
                showCompactLiveLyric
                  ? "bg-white/12 hover:bg-white/22 text-white"
                  : "hover:opacity-90"
              }`}
            >
              {isPlaying ? <PauseIcon size={12} /> : <PlayIcon size={12} />}
            </button>
            {!showCompactLiveLyric && islandPreset !== "minimal_pill" && (
              <button
                type="button"
                onClick={onNext}
                disabled={!currentTrack}
                aria-label="Next track"
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors text-[var(--island-text)]"
              >
                <NextIcon size={12} />
              </button>
            )}
          </div>
        </div>
      ) : (
        /* ==================== EXPANDED COMPACT CAROUSEL (< > + DOTS) ==================== */
        <div>
          <div className="flex items-center gap-1.5">
            {/* Left Carousel Arrow */}
            <button
              type="button"
              onClick={goPrevPage}
              aria-label="Previous player page"
              className="w-6 h-6 rounded-full bg-white/12 hover:bg-white/25 text-xs font-bold text-[#DCE6F2] flex items-center justify-center shrink-0 transition-colors"
            >
              &lsaquo;
            </button>

            {/* Center Content (or Desktop Split Lyrics) */}
            <div
              className={`flex-1 min-w-0 ${
                isSplitDesktopLyrics ? "sm:flex sm:items-stretch sm:gap-3.5" : ""
              }`}
            >
              <div
                key={pageIdx}
                className={`${slideAnimClass} ${
                  isSplitDesktopLyrics ? "sm:w-[258px] shrink-0" : "w-full"
                }`}
              >
                {pageIdx === 0 && (
                  /* PAGE 0: COMPACT PLAYER (+ MOBILE INLINE 3-LINE LYRICS) */
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src="/icons/betimusic-192.png"
                          alt=""
                          width={40}
                          height={40}
                          className="w-10 h-10 rounded-xl border border-white/15 object-cover shrink-0 bg-[#182B44]"
                        />
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold truncate text-white leading-tight">
                            {title}
                          </p>
                          <p className="text-[11px] truncate text-[var(--island-muted)] mt-0.5">
                            <PlaybackBadge source={audioSource} /> {artist}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isPlaying && (
                          <span
                            className="inline-flex items-center gap-0.5 eq-playing mr-0.5"
                            aria-hidden="true"
                          >
                            <span className="eq-bar" />
                            <span className="eq-bar" />
                            <span className="eq-bar" />
                          </span>
                        )}
                        {pipSupported && onTogglePip && (
                          <button
                            type="button"
                            onClick={onTogglePip}
                            aria-label={
                              pipActive
                                ? "Close floating mini window"
                                : "Open always-on-top mini window"
                            }
                            title="Always-on-top mini window"
                            className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10"
                            style={{
                              color: pipActive ? "#6F9FC8" : "var(--island-muted)",
                            }}
                          >
                            <PopoutIcon size={13} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setMode("compact");
                            setShowLyrSearch(false);
                          }}
                          aria-label="Collapse Dynamic Island"
                          title="Collapse (Esc)"
                          className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-muted)]"
                        >
                          <ChevronUpIcon size={13} />
                        </button>
                      </div>
                    </div>

                    {/* Mobile Inline Compact 3-Line Lyrics (hidden on sm: where desktop split takes over) */}
                    {lyricsOn && (
                      <div className="sm:hidden px-2.5 py-1.5 rounded-xl bg-white/[0.05] border border-white/10">
                        {renderCinemaLyricsContent()}
                      </div>
                    )}

                    {/* Seekbar (00:30  ========  -02:30) */}
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] tabular-nums w-9 text-right text-[#D8E2EE]">
                        {formatClock(currentTime)}
                      </span>
                      <label htmlFor="nai-seek-input" className="sr-only">
                        Seek track position
                      </label>
                      <input
                        id="nai-seek-input"
                        type="range"
                        min={0}
                        max={duration > 0 ? Math.floor(duration) : 100}
                        value={
                          duration > 0
                            ? Math.min(Math.floor(currentTime), Math.floor(duration))
                            : 0
                        }
                        disabled={!currentTrack || duration <= 0}
                        onChange={(e) => onSeek(Number(e.target.value))}
                        className="nai-seek flex-1"
                      />
                      <span className="text-[11px] tabular-nums w-10 text-[#D8E2EE]">
                        -{formatClock(remainingSec)}
                      </span>
                    </div>

                    {/* Bottom Controls: [Quote Lyrics]   [Prev] [Play/Pause] [Next]   [Heart] */}
                    <div className="flex items-center justify-between pt-0.5">
                      <button
                        type="button"
                        disabled={!currentTrack}
                        onClick={() => setLyricsOn((v) => !v)}
                        aria-label="Toggle synced lyrics"
                        aria-pressed={lyricsOn}
                        title="Synced Lyrics"
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors"
                        style={{
                          color: lyricsOn ? "#FFFFFF" : "var(--island-muted)",
                        }}
                      >
                        <QuoteBubbleIcon filled={lyricsOn} />
                      </button>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={onPrev}
                          disabled={!currentTrack}
                          aria-label="Previous track"
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-white"
                        >
                          <PrevIcon size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={onTogglePlay}
                          disabled={!currentTrack}
                          aria-label={isPlaying ? "Pause" : "Play"}
                          style={{
                            backgroundColor: "var(--island-accent)",
                            color: "var(--island-accent-ink)",
                          }}
                          className="w-9 h-9 rounded-full flex items-center justify-center hover:opacity-90 transition-opacity shadow-sm"
                        >
                          {isPlaying ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
                        </button>
                        <button
                          type="button"
                          onClick={onNext}
                          disabled={!currentTrack}
                          aria-label="Next track"
                          className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-white"
                        >
                          <NextIcon size={15} />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={onToggleFavorite}
                        disabled={!currentTrack}
                        aria-label={
                          isFavorite ? "Remove from favorites" : "Add to favorites"
                        }
                        className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10"
                        style={{
                          color: isFavorite ? "#6F9FC8" : "var(--island-muted)",
                        }}
                      >
                        <HeartIcon filled={isFavorite} size={15} />
                      </button>
                    </div>
                  </div>
                )}

                {pageIdx === 1 && (
                  /* PAGE 1: SOUND, MODES & AMBIENT LAYER */
                  <div className="space-y-2.5 py-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">
                        Sound &amp; Ambient
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={onToggleShuffle}
                          aria-pressed={isShuffle}
                          className={`h-6 px-2 rounded-md text-[10.5px] font-bold transition-colors ${
                            isShuffle
                              ? "bg-[#6F9FC8] text-[#09111C]"
                              : "bg-white/12 text-white hover:bg-white/20"
                          }`}
                        >
                          Shuffle
                        </button>
                        <button
                          type="button"
                          onClick={onToggleRepeat}
                          aria-pressed={isRepeat}
                          className={`h-6 px-2 rounded-md text-[10.5px] font-bold transition-colors ${
                            isRepeat
                              ? "bg-[#6F9FC8] text-[#09111C]"
                              : "bg-white/12 text-white hover:bg-white/20"
                          }`}
                        >
                          Repeat
                        </button>
                        {offlineSupported && onToggleTrackOffline && (
                          <button
                            type="button"
                            disabled={!currentTrack || isSavingOffline}
                            onClick={onToggleTrackOffline}
                            aria-pressed={isTrackOffline}
                            className={`h-6 px-2 rounded-md text-[10.5px] font-bold transition-colors ${
                              isTrackOffline
                                ? "bg-[#6F9FC8] text-[#09111C]"
                                : "bg-white/12 text-white hover:bg-white/20"
                            }`}
                          >
                            {isSavingOffline
                              ? "..."
                              : isTrackOffline
                              ? "Saved"
                              : "Save"}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Volume Row */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        aria-label={volume === 0 ? "Unmute" : "Mute"}
                        className="h-6 px-2 rounded-md bg-white/12 hover:bg-white/20 text-[10.5px] font-bold text-white shrink-0"
                      >
                        {volume === 0 ? "Muted" : "Vol"}
                      </button>
                      <label htmlFor="nai-volume-input" className="sr-only">
                        Volume
                      </label>
                      <input
                        id="nai-volume-input"
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(volume * 100)}
                        onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
                        className="nai-seek flex-1"
                      />
                      <span className="text-[10.5px] tabular-nums text-[var(--island-muted)] w-8 text-right">
                        {Math.round(volume * 100)}%
                      </span>
                    </div>

                    {/* Ambient Selector */}
                    {onChangeAmbientMode && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold text-[var(--island-muted)] w-12 shrink-0">
                            Ambient
                          </span>
                          <div className="flex-1 grid grid-cols-3 gap-1">
                            {(
                              [
                                { key: "off", label: "Off" },
                                { key: "rain", label: "Rain" },
                                { key: "waves", label: "Waves" },
                              ] as const
                            ).map((opt) => {
                              const active = ambientMode === opt.key;
                              return (
                                <button
                                  key={opt.key}
                                  type="button"
                                  onClick={() => onChangeAmbientMode(opt.key)}
                                  className={`h-7 rounded-lg text-[11px] font-bold transition-colors ${
                                    active
                                      ? "bg-[#D8CBB2] text-[#09111C]"
                                      : "bg-white/12 hover:bg-white/22 text-white"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {ambientMode !== "off" && onChangeAmbientVolume && (
                          <div className="flex items-center gap-2">
                            <span className="text-[10.5px] font-semibold text-[var(--island-muted)] w-12 shrink-0">
                              Level
                            </span>
                            <label htmlFor="nai-ambient-vol" className="sr-only">
                              Ambient layer volume
                            </label>
                            <input
                              id="nai-ambient-vol"
                              type="range"
                              min={5}
                              max={65}
                              value={Math.round(ambientVolume * 100)}
                              onChange={(e) =>
                                onChangeAmbientVolume(Number(e.target.value) / 100)
                              }
                              className="nai-seek flex-1"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {pageIdx === 2 && (
                  /* PAGE 2: COMPACT UP NEXT QUEUE (DRAG & BUTTON REORDER) */
                  <div
                    className="space-y-1.5"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">Up Next</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10.5px] font-semibold text-[var(--island-muted)] tabular-nums">
                          {queue.length} tracks
                        </span>
                        {onSaveQueueAsPlaylist && queue.length > 0 && (
                          <button
                            type="button"
                            onClick={onSaveQueueAsPlaylist}
                            className="h-5 px-2 rounded-md bg-white/14 hover:bg-white/24 text-[10px] font-bold text-white transition-colors"
                          >
                            Save
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="max-h-[104px] overflow-y-auto shelf-scroll space-y-1 pr-1">
                      {queue.length === 0 ? (
                        <p className="text-xs text-[var(--island-muted)] py-3 text-center">
                          Queue is empty.
                        </p>
                      ) : (
                        queue.slice(0, 18).map((item, idx) => {
                          const active = currentTrack?.id === item.id;
                          const shownItemTitle = formatTrackTitle(
                            item.title,
                            cleanTitles
                          );
                          const isDrop =
                            queueOverIdx === idx &&
                            queueDragIdx !== null &&
                            queueDragIdx !== idx;
                          return (
                            <div
                              key={`${item.id}-${idx}`}
                              draggable={Boolean(onReorderQueue)}
                              onDragStart={(e) => {
                                setQueueDragIdx(idx);
                                e.dataTransfer.effectAllowed = "move";
                              }}
                              onDragOver={(e) => {
                                if (!onReorderQueue) return;
                                e.preventDefault();
                                if (queueOverIdx !== idx) setQueueOverIdx(idx);
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                if (
                                  onReorderQueue &&
                                  queueDragIdx !== null &&
                                  queueDragIdx !== idx
                                ) {
                                  onReorderQueue(queueDragIdx, idx);
                                }
                                setQueueDragIdx(null);
                                setQueueOverIdx(null);
                              }}
                              onDragEnd={() => {
                                setQueueDragIdx(null);
                                setQueueOverIdx(null);
                              }}
                              className={`w-full px-1.5 py-1 rounded-lg text-xs flex items-center justify-between gap-1 transition-colors ${
                                isDrop
                                  ? "border-t-2 border-[#D8CBB2] bg-white/15"
                                  : active
                                  ? "bg-[#6F9FC8]/25 text-white font-bold"
                                  : "hover:bg-white/12 text-[var(--island-muted)] hover:text-white"
                              } ${queueDragIdx === idx ? "opacity-45" : ""}`}
                            >
                              <button
                                type="button"
                                onClick={() => onSelectFromQueue(item)}
                                className="flex-1 min-w-0 text-left truncate flex items-center gap-1"
                              >
                                <span className="inline-block w-4 text-[10px] opacity-75 tabular-nums shrink-0">
                                  {active ? "●" : String(idx + 1).padStart(2, "0")}
                                </span>
                                <span className="truncate">{shownItemTitle}</span>
                              </button>
                              <div className="flex items-center gap-0.5 shrink-0">
                                {active ? (
                                  <span className="text-[10px] text-[#6F9FC8] px-1">
                                    Now
                                  </span>
                                ) : (
                                  <>
                                    {onReorderQueue && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => onReorderQueue(idx, idx - 1)}
                                          aria-label={`Move ${shownItemTitle} up`}
                                          className="w-5 h-5 rounded text-[10px] hover:bg-white/18 disabled:opacity-25 flex items-center justify-center"
                                        >
                                          &uarr;
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx >= Math.min(queue.length, 18) - 1}
                                          onClick={() => onReorderQueue(idx, idx + 1)}
                                          aria-label={`Move ${shownItemTitle} down`}
                                          className="w-5 h-5 rounded text-[10px] hover:bg-white/18 disabled:opacity-25 flex items-center justify-center"
                                        >
                                          &darr;
                                        </button>
                                      </>
                                    )}
                                    {onRemoveFromQueue && queue.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => onRemoveFromQueue(item.id)}
                                        aria-label={`Remove ${shownItemTitle}`}
                                        className="w-5 h-5 rounded text-[10px] hover:bg-white/18 flex items-center justify-center"
                                      >
                                        &times;
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {pageIdx === 3 && (
                  /* PAGE 3: SLEEP TIMER & COLLAPSE */
                  <div className="space-y-2.5 py-0.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Sleep Timer</span>
                      <span className="text-[11px] font-semibold text-[#D8CBB2] tabular-nums">
                        {sleepRemainingSec !== null
                          ? `${Math.ceil(sleepRemainingSec / 60)}m left`
                          : "Off"}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[null, 15, 30, 60].map((mins) => {
                        const active =
                          (mins === null && sleepRemainingSec === null) ||
                          (mins !== null &&
                            sleepRemainingSec !== null &&
                            Math.ceil(sleepRemainingSec / 60) === mins);
                        return (
                          <button
                            key={String(mins)}
                            type="button"
                            onClick={() => onSetSleepTimer(mins)}
                            className={`h-8 rounded-lg text-xs font-bold transition-colors ${
                              active
                                ? "bg-[#D8CBB2] text-[#09111C]"
                                : "bg-white/12 hover:bg-white/22 text-white"
                            }`}
                          >
                            {mins === null ? "Off" : `${mins}m`}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => setMode("compact")}
                      className="w-full h-8 rounded-lg bg-white/12 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
                    >
                      Collapse Pill
                    </button>
                  </div>
                )}
              </div>

              {/* Desktop Split Right Column: Cinema 3-Line Synced Lyrics */}
              {isSplitDesktopLyrics && (
                <div className="hidden sm:flex sm:flex-1 sm:min-w-0 sm:border-l sm:border-white/12 sm:pl-3.5 flex-col justify-center">
                  {renderCinemaLyricsContent()}
                </div>
              )}
            </div>

            {/* Right Carousel Arrow */}
            <button
              type="button"
              onClick={goNextPage}
              aria-label="Next player page"
              className="w-6 h-6 rounded-full bg-white/12 hover:bg-white/25 text-xs font-bold text-[#DCE6F2] flex items-center justify-center shrink-0 transition-colors"
            >
              &rsaquo;
            </button>
          </div>

          {/* Bottom Page Dot Indicators (— • • •) */}
          <div
            className="flex items-center justify-center gap-1.5 mt-2"
            role="tablist"
            aria-label="Dynamic Island pages"
          >
            {["Player", "Sound", "Queue", "Sleep"].map((label, idx) => {
              const active = idx === pageIdx;
              return (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={label}
                  onClick={() => goToPage(idx)}
                  className={`h-1 rounded-full transition-all duration-200 ${
                    active ? "w-4 bg-white" : "w-1.5 bg-white/35 hover:bg-white/60"
                  }`}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
