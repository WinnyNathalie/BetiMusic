"use client";

import React, { useEffect } from "react";
import type { EqPresetKey } from "@/types/music";
import { EQ_PRESET_SPECS } from "@/lib/audioEngine";

interface AudioControlsModalProps {
  open: boolean;
  eqPreset: EqPresetKey;
  crossfadeSec: number;
  playbackRate: number;
  hasTrack: boolean;
  currentTime: number;
  duration: number;
  loopA: number | null;
  loopB: number | null;
  onClose: () => void;
  onSelectEq: (preset: EqPresetKey) => void;
  onSelectCrossfade: (sec: number) => void;
  onSelectSpeed: (rate: number) => void;
  onSetLoopA: () => void;
  onSetLoopB: () => void;
  onClearLoop: () => void;
}

const SPEED_OPTIONS = [0.8, 0.9, 1, 1.1, 1.25];
const CROSSFADE_OPTIONS = [
  { sec: 0, label: "Off" },
  { sec: 2, label: "2s Smooth" },
  { sec: 4, label: "4s Lush" },
];

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const s = Math.floor(sec);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function AudioControlsModal({
  open,
  eqPreset,
  crossfadeSec,
  playbackRate,
  hasTrack,
  currentTime,
  duration,
  loopA,
  loopB,
  onClose,
  onSelectEq,
  onSelectCrossfade,
  onSelectSpeed,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
}: AudioControlsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const eqKeys: EqPresetKey[] = ["normal", "bass", "vocal", "latenight"];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="audio-controls-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-3xl p-6 w-full max-w-md max-h-[88dvh] overflow-y-auto shelf-scroll space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <h2
            id="audio-controls-title"
            className="heading-tight text-lg font-bold text-[var(--text-primary)]"
          >
            Sound &amp; Playback
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sound controls"
            className="min-h-[36px] min-w-[36px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        {/* Equalizer Presets */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[var(--text-secondary)]">
            Equalizer Preset
          </span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Equalizer preset">
            {eqKeys.map((key) => {
              const spec = EQ_PRESET_SPECS[key];
              const active = eqPreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectEq(key)}
                  style={
                    active
                      ? {
                          borderColor: "var(--nav-active-bg)",
                          backgroundColor: "var(--surface-hover)",
                        }
                      : undefined
                  }
                  className="min-h-[54px] px-3 py-2 rounded-xl subtle-btn text-left transition-colors"
                >
                  <span className="block text-xs font-bold text-[var(--text-primary)]">
                    {spec.label}
                  </span>
                  <span className="block text-[10.5px] text-[var(--text-secondary)] truncate">
                    {spec.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Smooth Crossfade */}
        <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Smooth Track Crossfade
            </span>
            <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
              {crossfadeSec > 0 ? `${crossfadeSec}s fade` : "Off"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {CROSSFADE_OPTIONS.map((opt) => {
              const active = crossfadeSec === opt.sec;
              return (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => onSelectCrossfade(opt.sec)}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--nav-active-bg)",
                          color: "var(--nav-active-text)",
                        }
                      : undefined
                  }
                  className={`min-h-[38px] rounded-xl text-xs font-bold transition-colors ${
                    active ? "" : "subtle-btn text-[var(--text-primary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Playback Speed */}
        <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Playback Speed
            </span>
            <span className="text-[11px] font-bold text-[var(--text-primary)] tabular-nums">
              {playbackRate}x
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {SPEED_OPTIONS.map((rate) => {
              const active = Math.abs(playbackRate - rate) < 0.01;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onSelectSpeed(rate)}
                  style={
                    active
                      ? {
                          backgroundColor: "var(--nav-active-bg)",
                          color: "var(--nav-active-text)",
                        }
                      : undefined
                  }
                  className={`min-h-[38px] rounded-xl text-xs font-bold tabular-nums transition-colors ${
                    active ? "" : "subtle-btn text-[var(--text-primary)]"
                  }`}
                >
                  {rate}x
                </button>
              );
            })}
          </div>
        </div>

        {/* A-B Loop */}
        <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              A-B Section Loop
            </span>
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums">
              {loopA !== null && loopB !== null
                ? `${fmtTime(loopA)} - ${fmtTime(loopB)}`
                : loopA !== null
                ? `A: ${fmtTime(loopA)} (waiting B)`
                : "Off"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={!hasTrack || duration <= 0}
              onClick={onSetLoopA}
              style={
                loopA !== null
                  ? {
                      backgroundColor: "var(--nav-active-bg)",
                      color: "var(--nav-active-text)",
                    }
                  : undefined
              }
              className={`min-h-[38px] rounded-xl text-xs font-bold transition-colors disabled:opacity-40 ${
                loopA !== null ? "" : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              {loopA !== null ? `A ${fmtTime(loopA)}` : `Set A (${fmtTime(currentTime)})`}
            </button>
            <button
              type="button"
              disabled={!hasTrack || loopA === null || currentTime <= loopA + 0.8}
              onClick={onSetLoopB}
              style={
                loopB !== null
                  ? {
                      backgroundColor: "var(--nav-active-bg)",
                      color: "var(--nav-active-text)",
                    }
                  : undefined
              }
              className={`min-h-[38px] rounded-xl text-xs font-bold transition-colors disabled:opacity-40 ${
                loopB !== null ? "" : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              {loopB !== null ? `B ${fmtTime(loopB)}` : "Set B"}
            </button>
            <button
              type="button"
              disabled={loopA === null && loopB === null}
              onClick={onClearLoop}
              className="min-h-[38px] rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40"
            >
              Clear
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
