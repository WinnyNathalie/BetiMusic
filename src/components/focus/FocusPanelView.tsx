"use client";

import React, { useState } from "react";
import type {
  FocusEndAction,
  FocusProfile,
  FocusTimerMode,
} from "@/data/schemas/v2";
import {
  getFocusDisplayMs,
  type FocusSessionState,
} from "@/features/focus/focusEngine";
import type { AmbientMode, CustomPlaylist } from "@/types/music";

interface FocusPanelViewProps {
  profiles: FocusProfile[];
  activeProfileId: string | null;
  session: FocusSessionState;
  nowMs: number;
  playlists: CustomPlaylist[];
  ambientMode: AmbientMode;
  musicVolume: number;
  ambientVolume: number;
  minimalistUi: boolean;
  onSelectProfile: (profile: FocusProfile) => void;
  onSaveProfile: (profile: FocusProfile) => void;
  onDeleteProfile: (profileId: string) => void;
  onResetDefaultProfiles: () => void;
  onChangeMode: (mode: FocusTimerMode) => void;
  onChangeFocusMinutes: (mins: number) => void;
  onChangeEndAction: (action: FocusEndAction) => void;
  onChangeAmbientMode: (mode: AmbientMode) => void;
  onChangeMusicVolume: (v: number) => void;
  onChangeAmbientVolume: (v: number) => void;
  onToggleMinimalistUi: () => void;
  onStart: () => void;
  onTogglePause: () => void;
  onExtend: (minutes: number) => void;
  onSkipBreak: () => void;
  onEnd: () => void;
  onOpenFullscreenLyrics: () => void;
}

function formatTimerClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(
      2,
      "0"
    )}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function FocusPanelView({
  profiles,
  activeProfileId,
  session,
  nowMs,
  playlists,
  ambientMode,
  musicVolume,
  ambientVolume,
  minimalistUi,
  onSelectProfile,
  onSaveProfile,
  onDeleteProfile,
  onResetDefaultProfiles,
  onChangeMode,
  onChangeFocusMinutes,
  onChangeEndAction,
  onChangeAmbientMode,
  onChangeMusicVolume,
  onChangeAmbientVolume,
  onToggleMinimalistUi,
  onStart,
  onTogglePause,
  onExtend,
  onSkipBreak,
  onEnd,
  onOpenFullscreenLyrics,
}: FocusPanelViewProps) {
  const [editingProfile, setEditingProfile] = useState<FocusProfile | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);

  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) || profiles[0] || null;
  const missingPlaylistWarning =
    activeProfile?.playlistId &&
    activeProfile.playlistId !== "all" &&
    activeProfile.playlistId !== "fav" &&
    !playlists.some((pl) => pl.id === activeProfile.playlistId);

  const isRunning = session.phase !== "idle" && session.phase !== "completed";
  const displayMs = getFocusDisplayMs(session, nowMs);

  const openEditor = (base?: FocusProfile) => {
    if (base) {
      setCreatingNew(false);
      setEditingProfile({ ...base });
    } else {
      setCreatingNew(true);
      setEditingProfile({
        id: `fp_${Date.now().toString(36)}`,
        name: "Custom Focus",
        isDefault: false,
        playlistId: null,
        ambientMode,
        musicVolume,
        ambientVolume,
        timerMode: session.mode,
        focusMinutes: session.focusMinutes,
        breakMinutes: session.shortBreakMinutes,
        endAction: session.endAction,
        revision: 1,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const handleSaveProfileForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfile || !editingProfile.name.trim()) return;
    onSaveProfile({
      ...editingProfile,
      name: editingProfile.name.trim(),
      revision: (editingProfile.revision || 0) + 1,
      updatedAt: new Date().toISOString(),
    });
    setEditingProfile(null);
    setCreatingNew(false);
  };

  return (
    <section aria-label="Focus Mode 2.0" className="space-y-4 pb-6">
      {/* Focus Profile Selector */}
      <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Focus Profiles
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              One-click presets for playlist, ambient layer, volumes, and timer.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openEditor()}
              className="min-h-[32px] px-2.5 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold"
            >
              + New Profile
            </button>
            {activeProfile && (
              <button
                type="button"
                onClick={() => openEditor(activeProfile)}
                className="min-h-[32px] px-2.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
              >
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={onResetDefaultProfiles}
              className="min-h-[32px] px-2.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-secondary)]"
            >
              Reset Defaults
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {profiles.map((p) => {
            const active = p.id === activeProfile?.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectProfile(p)}
                aria-pressed={active}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold shadow-sm"
                    : "subtle-btn text-[var(--text-primary)]"
                }`}
              >
                {p.name}
                <span className="ml-1.5 opacity-75 text-[10.5px]">
                  {p.timerMode === "continuous" ? "∞" : `${p.focusMinutes}m`}
                </span>
              </button>
            );
          })}
        </div>

        {missingPlaylistWarning && (
          <p className="text-xs text-amber-300" role="status">
            The playlist mapped to this profile was deleted. Playback falls back
            safely to your current library. Edit this profile to pick another
            playlist.
          </p>
        )}
      </div>

      {/* Inline Profile Editor */}
      {editingProfile && (
        <form
          onSubmit={handleSaveProfileForm}
          className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-panel)] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              {creatingNew ? "Create Focus Profile" : `Edit "${editingProfile.name}"`}
            </h3>
            <button
              type="button"
              onClick={() => setEditingProfile(null)}
              className="text-xs text-[var(--text-secondary)]"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)] font-semibold">Name</span>
              <input
                type="text"
                required
                value={editingProfile.name}
                onChange={(e) =>
                  setEditingProfile({ ...editingProfile, name: e.target.value })
                }
                className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)] font-semibold">
                Playlist
              </span>
              <select
                value={editingProfile.playlistId || ""}
                onChange={(e) =>
                  setEditingProfile({
                    ...editingProfile,
                    playlistId: e.target.value || null,
                  })
                }
                className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="">Keep current queue</option>
                <option value="all">All Tracks</option>
                <option value="fav">Favorites</option>
                {playlists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)] font-semibold">
                Ambient Layer
              </span>
              <select
                value={editingProfile.ambientMode}
                onChange={(e) =>
                  setEditingProfile({
                    ...editingProfile,
                    ambientMode: e.target.value as AmbientMode,
                  })
                }
                className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="off">Off</option>
                <option value="rain">Rain</option>
                <option value="waves">Ocean Waves</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[var(--text-secondary)] font-semibold">
                Timer Mode &amp; Minutes
              </span>
              <div className="flex gap-1.5">
                <select
                  value={editingProfile.timerMode}
                  onChange={(e) =>
                    setEditingProfile({
                      ...editingProfile,
                      timerMode: e.target.value as FocusTimerMode,
                    })
                  }
                  className="flex-1 rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="pomodoro">Pomodoro</option>
                  <option value="custom">Custom</option>
                  <option value="continuous">Continuous</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={editingProfile.focusMinutes}
                  onChange={(e) =>
                    setEditingProfile({
                      ...editingProfile,
                      focusMinutes: Math.max(1, Number(e.target.value) || 25),
                    })
                  }
                  className="w-20 rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
                />
              </div>
            </label>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--hairline)]">
            {!creatingNew && !editingProfile.isDefault ? (
              <button
                type="button"
                onClick={() => {
                  onDeleteProfile(editingProfile.id);
                  setEditingProfile(null);
                }}
                className="min-h-[34px] px-3 rounded-xl subtle-btn text-xs font-semibold text-rose-300"
              >
                Delete Profile
              </button>
            ) : (
              <span />
            )}
            <button
              type="submit"
              className="min-h-[34px] px-4 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold"
            >
              Save Profile
            </button>
          </div>
        </form>
      )}

      {/* Main Deadline-Based Focus Timer Card */}
      <div className="rounded-3xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-6 text-center space-y-5">
        <div className="space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--text-secondary)]">
            {session.phase === "idle"
              ? "Ready"
              : session.phase === "focus"
              ? session.mode === "pomodoro"
                ? `Focus Session · Cycle ${session.cycleNumber}`
                : session.mode === "continuous"
                ? "Continuous Focus"
                : "Focus Session"
              : session.phase === "short_break"
              ? "Short Break"
              : session.phase === "long_break"
              ? "Long Break"
              : "Session Complete"}
            {session.paused ? " · Paused" : ""}
          </p>
          <p className="text-5xl sm:text-6xl font-extrabold tracking-tight tabular-nums text-[var(--text-primary)]">
            {formatTimerClock(displayMs)}
          </p>
        </div>

        {/* Mode & Duration Quick Controls when idle */}
        {!isRunning && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {(
              [
                { key: "pomodoro", label: "Pomodoro" },
                { key: "custom", label: "Custom" },
                { key: "continuous", label: "Continuous" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => onChangeMode(opt.key)}
                className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold ${
                  session.mode === opt.key
                    ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                    : "subtle-btn text-[var(--text-primary)]"
                }`}
              >
                {opt.label}
              </button>
            ))}

            {session.mode !== "continuous" && (
              <select
                aria-label="Focus duration in minutes"
                value={session.focusMinutes}
                onChange={(e) => onChangeFocusMinutes(Number(e.target.value))}
                className="min-h-[34px] rounded-xl bg-[var(--surface-panel)] border border-[var(--hairline)] px-2.5 text-xs font-semibold text-[var(--text-primary)]"
              >
                <option value={15}>15 min</option>
                <option value={25}>25 min</option>
                <option value={45}>45 min</option>
                <option value={50}>50 min</option>
                <option value={60}>60 min</option>
                <option value={90}>90 min</option>
              </select>
            )}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {!isRunning ? (
            <button
              type="button"
              onClick={onStart}
              className="min-h-[44px] px-6 rounded-2xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-sm font-bold shadow-md hover:opacity-90"
            >
              Start Focus Session
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onTogglePause}
                className="min-h-[40px] px-5 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold"
              >
                {session.paused ? "Resume" : "Pause"}
              </button>
              {session.mode !== "continuous" && (
                <button
                  type="button"
                  onClick={() => onExtend(5)}
                  className="min-h-[40px] px-3.5 rounded-xl subtle-btn text-xs font-semibold"
                >
                  +5 min
                </button>
              )}
              {(session.phase === "short_break" ||
                session.phase === "long_break") && (
                <button
                  type="button"
                  onClick={onSkipBreak}
                  className="min-h-[40px] px-3.5 rounded-xl subtle-btn text-xs font-semibold"
                >
                  Skip Break
                </button>
              )}
              <button
                type="button"
                onClick={onEnd}
                className="min-h-[40px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-rose-300"
              >
                End
              </button>
            </>
          )}
        </div>

        {/* Audio & End Behavior Controls */}
        <div className="pt-4 border-t border-[var(--hairline)] grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              Ambient Layer
            </span>
            <div className="grid grid-cols-3 gap-1">
              {(["off", "rain", "waves"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChangeAmbientMode(m)}
                  className={`min-h-[32px] rounded-lg text-[11px] font-semibold capitalize ${
                    ambientMode === m
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                      : "subtle-btn text-[var(--text-primary)]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
              <span>Music {Math.round(musicVolume * 100)}%</span>
              <span>Ambient {Math.round(ambientVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={musicVolume}
              aria-label="Music volume"
              onChange={(e) => onChangeMusicVolume(Number(e.target.value))}
              className="w-full accent-[var(--nav-active-bg)]"
            />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={ambientVolume}
              aria-label="Ambient volume"
              onChange={(e) => onChangeAmbientVolume(Number(e.target.value))}
              className="w-full accent-[var(--nav-active-bg)]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-[var(--text-secondary)]">
              When session ends
            </label>
            <select
              value={session.endAction}
              onChange={(e) =>
                onChangeEndAction(e.target.value as FocusEndAction)
              }
              className="w-full rounded-xl bg-[var(--surface-panel)] border border-[var(--hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="fade_out">Fade out &amp; pause music</option>
              <option value="pause">Pause music immediately</option>
              <option value="stop_ambient">Stop ambient only</option>
              <option value="continue">Keep playing</option>
            </select>
          </div>
        </div>

        {/* Distraction-free & Fullscreen Lyrics Shortcuts */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <button
            type="button"
            role="switch"
            aria-checked={minimalistUi}
            onClick={onToggleMinimalistUi}
            className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold ${
              minimalistUi
                ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                : "subtle-btn text-[var(--text-primary)]"
            }`}
          >
            Minimalist UI: {minimalistUi ? "On" : "Off"}
          </button>
          <button
            type="button"
            onClick={onOpenFullscreenLyrics}
            className="min-h-[34px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
          >
            Open Fullscreen Lyrics View
          </button>
        </div>
      </div>
    </section>
  );
}
