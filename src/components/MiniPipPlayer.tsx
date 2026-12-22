"use client";

import { PlaybackBadge } from "./PlaybackBadge";
import type { PlaybackSource } from "@/lib/offlineCache";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { DriveTrack, PageThemeKey } from "@/types/music";
import {
  ChevronUpIcon,
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  RepeatIcon,
  ShuffleIcon,
} from "./Icons";

interface DocumentPictureInPictureApi {
  requestWindow: (options?: {
    width?: number;
    height?: number;
  }) => Promise<Window>;
  window: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function isDocumentPipSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "documentPictureInPicture" in window &&
    Boolean(window.documentPictureInPicture?.requestWindow)
  );
}

export async function openDocumentPipWindow(
  theme: PageThemeKey
): Promise<Window | null> {
  const api = window.documentPictureInPicture;
  if (!api) return null;

  if (api.window) {
    api.window.close();
  }

  const pipWin = await api.requestWindow({
    width: 360,
    height: 168,
  });

  // Copy stylesheets into the PiP window so Tailwind & BetiMusic tokens render identically
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = Array.from(sheet.cssRules)
        .map((r) => r.cssText)
        .join("\n");
      const style = pipWin.document.createElement("style");
      style.textContent = rules;
      pipWin.document.head.appendChild(style);
    } catch {
      if (sheet.href) {
        const link = pipWin.document.createElement("link");
        link.rel = "stylesheet";
        link.href = sheet.href;
        pipWin.document.head.appendChild(link);
      }
    }
  }

  pipWin.document.title = "BetiMusic Mini";
  pipWin.document.documentElement.setAttribute("data-theme", theme);
  pipWin.document.body.style.margin = "0";
  pipWin.document.body.style.overflow = "hidden";
  pipWin.document.body.style.backgroundColor = "var(--island-bg)";
  pipWin.document.body.className = "on-dark antialiased";

  return pipWin;
}

interface MiniPipPlayerProps {
  pipWindow: Window | null;
  theme: PageThemeKey;
  audioSource: PlaybackSource | null;
  currentTrack: DriveTrack | null;
  isPlaying: boolean;
  isShuffle: boolean;
  isRepeat: boolean;
  isFavorite: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onToggleRepeat: () => void;
  onToggleFavorite: () => void;
}

export function MiniPipPlayer({
  pipWindow,
  theme,
  audioSource,
  currentTrack,
  isPlaying,
  isShuffle,
  isRepeat,
  isFavorite,
  currentTime,
  duration,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onToggleRepeat,
  onToggleFavorite,
}: MiniPipPlayerProps) {
  const [slim, setSlim] = useState(false);

  useEffect(() => {
    if (!pipWindow) return;
    pipWindow.document.documentElement.setAttribute("data-theme", theme);
  }, [pipWindow, theme]);

  if (!pipWindow) return null;

  const toggleSlim = () => {
    const nextSlim = !slim;
    setSlim(nextSlim);
    try {
      pipWindow.resizeTo(360, nextSlim ? 102 : 204);
    } catch {
      // Some browsers restrict programmatic resizeTo on PiP windows
    }
  };

  const title = currentTrack ? currentTrack.title : "No track selected";
  const artist = currentTrack ? currentTrack.artist : "BetiMusic";

  return createPortal(
    <div
      style={{
        backgroundColor: "var(--island-bg)",
        color: "var(--island-text)",
      }}
      className="h-screen w-screen p-3.5 flex flex-col justify-between select-none"
    >
      {slim ? (
        <div className="h-full flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleSlim}
            aria-label="Expand mini player"
            className="flex items-center gap-2 min-w-0 flex-1 text-left"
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
            <span className="text-xs font-bold truncate text-[var(--island-text)]">
              {title}
            </span>
            <PlaybackBadge source={audioSource} />
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-text)]"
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
              className="w-8 h-8 rounded-full flex items-center justify-center hover:opacity-90"
            >
              {isPlaying ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Next track"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-text)]"
            >
              <NextIcon size={13} />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col justify-between h-full gap-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate text-[var(--island-text)]">
                {title}
              </p>
              <p className="text-[11px] truncate text-[var(--island-muted)]">
                <PlaybackBadge source={audioSource} /> {artist}
              </p>
            </div>
            <button
              type="button"
              onClick={toggleSlim}
              aria-label="Compact bar mode"
              title="Compact bar"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-muted)] shrink-0"
            >
              <ChevronUpIcon size={14} />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] tabular-nums w-8 text-right text-[var(--island-muted)]">
              {formatTime(currentTime)}
            </span>
            <label htmlFor="pip-seek-input" className="sr-only">
              Seek track position
            </label>
            <input
              id="pip-seek-input"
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
            <span className="text-[11px] tabular-nums w-8 text-[var(--island-muted)]">
              {formatTime(duration)}
            </span>
          </div>

          <div className="flex items-center justify-between px-1">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-pressed={isShuffle}
              aria-label="Toggle shuffle"
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10"
              style={{ color: isShuffle ? "#6F9FC8" : "var(--island-muted)" }}
            >
              <ShuffleIcon size={14} />
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onPrev}
                disabled={!currentTrack}
                aria-label="Previous track"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-text)]"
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
                className="w-10 h-10 rounded-full flex items-center justify-center hover:opacity-90 shadow-sm"
              >
                {isPlaying ? <PauseIcon size={15} /> : <PlayIcon size={15} />}
              </button>
              <button
                type="button"
                onClick={onNext}
                disabled={!currentTrack}
                aria-label="Next track"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10 text-[var(--island-text)]"
              >
                <NextIcon size={15} />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleRepeat}
                aria-pressed={isRepeat}
                aria-label="Toggle repeat"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10"
                style={{ color: isRepeat ? "#6F9FC8" : "var(--island-muted)" }}
              >
                <RepeatIcon size={14} />
              </button>
              <button
                type="button"
                onClick={onToggleFavorite}
                disabled={!currentTrack}
                aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/10"
                style={{ color: isFavorite ? "#6F9FC8" : "var(--island-muted)" }}
              >
                <HeartIcon filled={isFavorite} size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    pipWindow.document.body
  );
}
