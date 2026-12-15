"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { AmbientMode, DriveTrack } from "@/types/music";
import { loadIslandPos, saveIslandPos } from "@/lib/storage";
import {
  CheckIcon,
  ChevronUpIcon,
  DownloadIcon,
  HeartIcon,
  LyricsIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PopoutIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  ShuffleIcon,
  TimerIcon,
  VolumeIcon,
  WavesIcon,
} from "./Icons";
import { IslandLyricsPanel } from "./IslandLyricsPanel";

type IslandMode = "compact" | "expanded" | "hidden";

interface DynamicIslandProps {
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
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function DynamicIsland({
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
}: DynamicIslandProps) {
  const [mode, setMode] = useState<IslandMode>("compact");
  const [hiddenSide, setHiddenSide] = useState<"left" | "right">("right");
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [willDock, setWillDock] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showAmbientMenu, setShowAmbientMenu] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [lastNonZeroVol, setLastNonZeroVol] = useState(0.85);

  const islandRef = useRef<HTMLDivElement | null>(null);
  const suppressClickRef = useRef(false);
  const dragRef = useRef<{
    id: number;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
    dockSide: "left" | "right" | null;
  } | null>(null);

  const clampPoint = useCallback((x: number, y: number, elWidth: number, elHeight: number) => {
    const pad = 12;
    const isMobile = window.innerWidth < 1024;
    const bottomReserve = isMobile ? 76 : pad;
    const maxX = Math.max(pad, window.innerWidth - elWidth - pad);
    const maxY = Math.max(pad, window.innerHeight - elHeight - bottomReserve);
    return {
      x: Math.min(Math.max(pad, x), maxX),
      y: Math.min(Math.max(pad, y), maxY),
    };
  }, []);

  useEffect(() => {
    const saved = loadIslandPos();
    if (saved) {
      // On mobile, use the clean default position above bottom nav rather than desktop-saved coords
      if (window.innerWidth >= 1024) {
        const clamped = clampPoint(saved.x, saved.y, 360, 56);
        setCoords(clamped);
      }
      if (saved.hiddenSide) setHiddenSide(saved.hiddenSide);
    }
  }, [clampPoint]);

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
  }, [mode, showQueue, showSleepMenu, showAmbientMenu, showLyrics, clampCoords]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "h" || e.key === "H") {
        setMode((prev) => (prev === "hidden" ? "compact" : "hidden"));
      } else if (e.key === "Escape" && mode === "expanded") {
        setMode("compact");
        setShowQueue(false);
        setShowSleepMenu(false);
        setShowAmbientMenu(false);
        setShowLyrics(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, select, textarea, a")) return;
    // Let all buttons respond immediately without drag interference;
    // in compact mode keep the title pill button draggable, in expanded mode drag via header/surface.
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
    const EDGE_THRESHOLD = 28;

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
      const bottomReserve = window.innerWidth < 1024 ? 76 : 12;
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

      const nearLeft = rawX <= EDGE_THRESHOLD || e.clientX <= 36;
      const nearRight =
        rawX + r.width >= window.innerWidth - EDGE_THRESHOLD ||
        e.clientX >= window.innerWidth - 36;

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
          setShowQueue(false);
          setShowSleepMenu(false);
          setShowAmbientMenu(false);
          setShowLyrics(false);
          saveIslandPos({
            x: side === "left" ? 28 : Math.max(28, window.innerWidth - 384),
            y: Math.min(Math.max(56, drag.oy + (e.clientY - drag.sy)), window.innerHeight - 104),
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

  const restoreFromEdge = () => {
    if (suppressClickRef.current) return;
    setMode("compact");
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

  const title = currentTrack ? currentTrack.title : "No track selected";
  const artist = currentTrack
    ? isBuffering
      ? "Loading audio..."
      : currentTrack.artist
    : "Choose a track to play";

  const hiddenStyle: React.CSSProperties =
    mode === "hidden" && coords
      ? { top: `${Math.min(Math.max(56, coords.y), typeof window !== "undefined" ? window.innerHeight - 104 : 300)}px`, transform: "none" }
      : {};

  const customStyle: React.CSSProperties =
    mode !== "hidden" && coords
      ? { left: `${coords.x}px`, top: `${coords.y}px` }
      : {};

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

  const hasSidePanel = showLyrics || showAmbientMenu || showSleepMenu || showQueue;

  return (
    <div
      ref={islandRef}
      role="region"
      aria-label="Dynamic Island music player"
      onPointerDown={handlePointerDown}
      style={customStyle}
      className={`nai-island on-dark ${
        coords ? "island-custom-pos" : "island-default-pos"
      } ${isDragging ? "is-dragging" : ""} ${willDock ? "will-dock" : ""} ${
        mode === "compact"
          ? "rounded-full px-2.5 py-1.5 w-[min(94vw,356px)]"
          : hasSidePanel
          ? "rounded-[26px] p-4 w-[min(94vw,376px)] sm:w-[min(94vw,644px)]"
          : "rounded-[26px] p-4 w-[min(94vw,376px)]"
      }`}
    >
      {mode === "compact" ? (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            data-drag-handle="true"
            onClick={() => {
              if (!suppressClickRef.current) setMode("expanded");
            }}
            aria-label="Expand Dynamic Island"
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left min-h-[38px] pl-2"
          >
            {isPlaying && (
              <span
                className="inline-flex items-center gap-0.5 eq-playing shrink-0"
                aria-hidden="true"
              >
                <span className="eq-bar" />
                <span className="eq-bar" />
                <span className="eq-bar" />
              </span>
            )}
            <span className="text-xs font-semibold truncate flex-1 text-[var(--island-text)]">
              {title}
            </span>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors text-[var(--island-text)]"
            >
              <PrevIcon size={13} />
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
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 hover:opacity-90 transition-opacity"
            >
              {isPlaying ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Next track"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 transition-colors text-[var(--island-text)]"
            >
              <NextIcon size={13} />
            </button>
          </div>
        </div>
      ) : (
        <div className={hasSidePanel ? "flex flex-col sm:flex-row sm:items-stretch gap-3.5" : ""}>
          <div className={hasSidePanel ? "space-y-3 sm:w-[318px] shrink-0" : "space-y-3"}>
          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate text-[var(--island-text)]">
                {title}
              </p>
              <p className="text-[11px] truncate text-[var(--island-muted)]">
                {artist}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {pipSupported && onTogglePip && (
                <button
                  type="button"
                  onClick={onTogglePip}
                  aria-label={
                    pipActive
                      ? "Close floating mini window"
                      : "Open always-on-top mini window"
                  }
                  title={pipActive ? "Close mini window" : "Always-on-top mini window"}
                  className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10"
                  style={{ color: pipActive ? "#6F9FC8" : "var(--island-muted)" }}
                >
                  <PopoutIcon size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMode("compact");
                  setShowQueue(false);
                  setShowSleepMenu(false);
                  setShowAmbientMenu(false);
                  setShowLyrics(false);
                }}
                aria-label="Collapse Dynamic Island"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-muted)] shrink-0"
                title="Collapse (Esc)"
              >
                <ChevronUpIcon />
              </button>
            </div>
          </div>

          {/* Seekbar */}
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] tabular-nums w-8 text-right text-[var(--island-muted)]">
              {formatTime(currentTime)}
            </span>
            <label htmlFor="nai-seek-input" className="sr-only">
              Seek track position
            </label>
            <input
              id="nai-seek-input"
              type="range"
              min={0}
              max={duration > 0 ? Math.floor(duration) : 100}
              value={duration > 0 ? Math.min(Math.floor(currentTime), Math.floor(duration)) : 0}
              disabled={!currentTrack || duration <= 0}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="nai-seek flex-1"
            />
            <span className="text-[11px] tabular-nums w-8 text-[var(--island-muted)]">
              {formatTime(duration)}
            </span>
          </div>

          {/* Transport Row */}
          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-pressed={isShuffle}
              aria-label="Toggle shuffle"
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10"
              style={{ color: isShuffle ? "#6F9FC8" : "var(--island-muted)" }}
            >
              <ShuffleIcon />
            </button>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onPrev}
                disabled={!currentTrack}
                aria-label="Previous track"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-text)]"
              >
                <PrevIcon size={16} />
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
                className="w-11 h-11 rounded-full flex items-center justify-center hover:opacity-90 transition-opacity shadow-sm"
              >
                {isPlaying ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={!currentTrack}
                aria-label="Next track"
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-text)]"
              >
                <NextIcon size={16} />
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleRepeat}
              aria-pressed={isRepeat}
              aria-label="Toggle repeat"
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10"
              style={{ color: isRepeat ? "#6F9FC8" : "var(--island-muted)" }}
            >
              <RepeatIcon />
            </button>
          </div>

          {/* Volume + Favorite Row */}
          <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1">
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={volume === 0 ? "Unmute" : "Mute"}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-muted)]"
              >
                <VolumeIcon muted={volume === 0} />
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
            </div>

            <button
              type="button"
              onClick={onToggleFavorite}
              disabled={!currentTrack}
              aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 shrink-0"
              style={{ color: isFavorite ? "#6F9FC8" : "var(--island-muted)" }}
            >
              <HeartIcon filled={isFavorite} size={15} />
            </button>
          </div>

          {/* Optional Utilities Strip (Lyrics, Ambient, Offline Save, Sleep, Queue) */}
          <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-1">
            <button
              type="button"
              disabled={!currentTrack}
              onClick={() => {
                setShowLyrics((v) => !v);
                setShowAmbientMenu(false);
                setShowSleepMenu(false);
                setShowQueue(false);
              }}
              aria-label="Toggle synced lyrics inside Dynamic Island"
              aria-expanded={showLyrics}
              className="h-8 px-2 rounded-full flex items-center gap-1 hover:bg-white/10 text-[11px] font-semibold"
              style={{ color: showLyrics ? "#6F9FC8" : "var(--island-muted)" }}
            >
              <LyricsIcon size={14} />
              <span>Lyrics</span>
            </button>

            {onChangeAmbientMode && (
              <button
                type="button"
                onClick={() => {
                  setShowAmbientMenu((v) => !v);
                  setShowLyrics(false);
                  setShowSleepMenu(false);
                  setShowQueue(false);
                }}
                aria-label="Ambient sound layer"
                aria-expanded={showAmbientMenu}
                className="h-8 px-2 rounded-full flex items-center gap-1 hover:bg-white/10 text-[11px] font-semibold"
                style={{
                  color: ambientMode !== "off" ? "#D8CBB2" : "var(--island-muted)",
                }}
              >
                <WavesIcon size={14} />
                <span>
                  {ambientMode === "off"
                    ? "Ambient"
                    : ambientMode === "rain"
                    ? "Rain"
                    : "Waves"}
                </span>
              </button>
            )}

            {offlineSupported && onToggleTrackOffline && (
              <button
                type="button"
                disabled={!currentTrack || isSavingOffline}
                onClick={onToggleTrackOffline}
                aria-label={
                  isTrackOffline
                    ? "Remove offline copy"
                    : "Save track for offline playback"
                }
                aria-pressed={isTrackOffline}
                className="h-8 px-2 rounded-full flex items-center gap-1 hover:bg-white/10 text-[11px] font-semibold"
                style={{
                  color: isTrackOffline ? "#6F9FC8" : "var(--island-muted)",
                }}
              >
                {isTrackOffline ? <CheckIcon size={13} /> : <DownloadIcon size={14} />}
                <span>
                  {isSavingOffline ? "..." : isTrackOffline ? "Saved" : "Save"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowSleepMenu((v) => !v);
                setShowLyrics(false);
                setShowQueue(false);
                setShowAmbientMenu(false);
              }}
              aria-label="Sleep timer"
              aria-expanded={showSleepMenu}
              className="h-8 px-2 rounded-full flex items-center gap-1 hover:bg-white/10 text-[11px] font-semibold"
              style={{
                color: sleepRemainingSec !== null ? "#D8CBB2" : "var(--island-muted)",
              }}
            >
              <TimerIcon size={14} />
              {sleepRemainingSec !== null && (
                <span className="tabular-nums">
                  {Math.ceil(sleepRemainingSec / 60)}m
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowQueue((v) => !v);
                setShowLyrics(false);
                setShowSleepMenu(false);
                setShowAmbientMenu(false);
              }}
              aria-label="Up next queue"
              aria-expanded={showQueue}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10"
              style={{ color: showQueue ? "#6F9FC8" : "var(--island-muted)" }}
            >
              <QueueIcon size={14} />
            </button>
          </div>
          </div>

          {/* Horizontal Side Panel on Desktop (sm:), compact inline on mobile */}
          {hasSidePanel && (
            <div className="pt-2.5 sm:pt-0 border-t sm:border-t-0 sm:border-l border-white/10 sm:pl-3.5 sm:flex-1 sm:min-w-0 flex flex-col justify-center">
              {/* Inline Synced Lyrics Inside Dynamic Island (Default Off) */}
              {showLyrics && (
                <IslandLyricsPanel
                  track={currentTrack}
                  currentTime={currentTime}
                  duration={duration}
                  onSeek={onSeek}
                />
              )}

              {/* Optional Ambient Layer Panel (Default Off) */}
              {showAmbientMenu && onChangeAmbientMode && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--island-text)] font-bold">
                      Ambient Layer
                    </span>
                    <span className="text-[10px] text-[var(--island-muted)] font-semibold uppercase tracking-wider">
                      {ambientMode}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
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
                          className={`min-h-[34px] px-2.5 rounded-xl text-xs font-bold transition-colors ${
                            active
                              ? "bg-[#D8CBB2] text-[#0A131F]"
                              : "bg-white/10 hover:bg-white/20 text-[var(--island-text)]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {ambientMode !== "off" && onChangeAmbientVolume && (
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[11px] text-[var(--island-muted)] font-semibold w-10">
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

              {/* Sleep Timer Selector */}
              {showSleepMenu && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--island-text)] font-bold">
                      Sleep Timer
                    </span>
                    <span className="text-[11px] text-[var(--island-muted)] tabular-nums">
                      {sleepRemainingSec !== null
                        ? `${Math.ceil(sleepRemainingSec / 60)}m left`
                        : "Off"}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[null, 15, 30, 60].map((mins) => (
                      <button
                        key={String(mins)}
                        type="button"
                        onClick={() => {
                          onSetSleepTimer(mins);
                          setShowSleepMenu(false);
                        }}
                        className="min-h-[34px] px-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-[var(--island-text)]"
                      >
                        {mins === null ? "Off" : `${mins}m`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Up Next Queue List */}
              {showQueue && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-[var(--island-muted)]">
                    Up Next ({queue.length})
                  </p>
                  <div className="max-h-[172px] overflow-y-auto shelf-scroll space-y-1 pr-1">
                    {queue.length === 0 ? (
                      <p className="text-xs text-[var(--island-muted)] py-2">
                        Queue is empty.
                      </p>
                    ) : (
                      queue.slice(0, 14).map((item) => {
                        const active = currentTrack?.id === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => onSelectFromQueue(item)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                              active
                                ? "bg-white/15 text-[var(--island-text)] font-bold"
                                : "hover:bg-white/10 text-[var(--island-muted)]"
                            }`}
                          >
                            <span className="truncate">{item.title}</span>
                            {active && <span className="text-[10px] text-[#6F9FC8]">Now</span>}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
