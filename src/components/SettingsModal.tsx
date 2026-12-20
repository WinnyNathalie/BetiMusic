"use client";

import React, { useEffect } from "react";
import type { ShuffleMode } from "@/data/schemas/v2";
import type {
  SyncConflictItem,
  SyncStatusSnapshot,
} from "@/features/sync/syncEngine";
import { PAGE_THEMES, type PageThemeKey } from "@/types/music";
import { DownloadIcon, LockIcon, SyncIcon } from "./Icons";
import { DataBackupSection } from "./settings/DataBackupSection";

export interface AudioOutputOption {
  deviceId: string;
  label: string;
}

interface SettingsModalProps {
  open: boolean;
  theme: PageThemeKey;
  cleanTitles: boolean;
  resumeEnabled?: boolean;
  autoResumePlayback?: boolean;
  gaplessEnabled?: boolean;
  shuffleMode?: ShuffleMode;
  crossfadeSec?: number;
  crossfadeAlbumException?: boolean;
  normalizeVolume?: boolean;
  normalizationStatus?: string;
  audioOutputSupported?: boolean;
  audioOutputs?: AudioOutputOption[];
  selectedOutputId?: string;
  isDesktopShell?: boolean;
  loadingTracks: boolean;
  cloudSyncEnabled: boolean;
  cloudSyncError?: string;
  syncStatus?: SyncStatusSnapshot;
  offlineSupported?: boolean;
  offlineCount?: number;
  favoritesCount?: number;
  savingOfflineBatch?: boolean;
  onClose: () => void;
  onSelectTheme: (theme: PageThemeKey) => void;
  onToggleCleanTitles: () => void;
  onToggleResumeEnabled?: () => void;
  onToggleAutoResumePlayback?: () => void;
  onToggleGapless?: () => void;
  onSelectShuffleMode?: (mode: ShuffleMode) => void;
  onChangeCrossfadeSec?: (sec: number) => void;
  onToggleCrossfadeAlbumException?: () => void;
  onToggleNormalizeVolume?: () => void;
  onAnalyzeCurrentTrack?: () => void;
  onSelectAudioOutput?: (deviceId: string) => void;
  onOpenDownloads?: () => void;
  onOpenDesktopSettings?: () => void;
  onBackupRestored?: (message: string) => void;
  onResolveSyncConflict?: (
    conflict: SyncConflictItem,
    choice: "keep_local" | "keep_remote" | "keep_both"
  ) => void;
  onSync: () => void;
  onSaveFavoritesOffline?: () => void;
  onClearOffline?: () => void;
  onLock: () => void;
}

export function SettingsModal({
  open,
  theme,
  cleanTitles,
  resumeEnabled = true,
  autoResumePlayback = false,
  gaplessEnabled = true,
  shuffleMode = "balanced",
  crossfadeSec = 0,
  crossfadeAlbumException = true,
  normalizeVolume = false,
  normalizationStatus,
  audioOutputSupported = false,
  audioOutputs = [],
  selectedOutputId = "",
  isDesktopShell = false,
  loadingTracks,
  cloudSyncEnabled,
  cloudSyncError,
  syncStatus,
  offlineSupported = false,
  offlineCount = 0,
  favoritesCount = 0,
  savingOfflineBatch = false,
  onClose,
  onSelectTheme,
  onToggleCleanTitles,
  onToggleResumeEnabled,
  onToggleAutoResumePlayback,
  onToggleGapless,
  onSelectShuffleMode,
  onChangeCrossfadeSec,
  onToggleCrossfadeAlbumException,
  onToggleNormalizeVolume,
  onAnalyzeCurrentTrack,
  onSelectAudioOutput,
  onOpenDownloads,
  onOpenDesktopSettings,
  onBackupRestored,
  onResolveSyncConflict,
  onSync,
  onSaveFavoritesOffline,
  onClearOffline,
  onLock,
}: SettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isLightTheme = theme === "linen" || theme === "cream";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-3xl p-6 w-full max-w-md max-h-[88dvh] overflow-y-auto shelf-scroll space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <h2
            id="settings-modal-title"
            className="heading-tight text-lg font-bold text-[var(--text-primary)]"
          >
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[36px] min-w-[36px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        {/* Appearance / Page Color Theme */}
        <div>
          <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-2.5">
            Page Theme
          </span>
          <div
            role="radiogroup"
            aria-label="Page color theme"
            className="grid grid-cols-2 gap-2"
          >
            {PAGE_THEMES.map((opt) => {
              const active = theme === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelectTheme(opt.key)}
                  style={
                    active
                      ? {
                          borderColor: "var(--nav-active-bg)",
                          backgroundColor: "var(--surface-hover)",
                        }
                      : undefined
                  }
                  className="min-h-[44px] px-3 py-2 rounded-xl subtle-btn flex items-center gap-2.5 text-left transition-colors"
                >
                  <span
                    className="w-5 h-5 rounded-full shrink-0 border border-white/30 shadow-sm relative overflow-hidden"
                    style={{
                      background: `linear-gradient(135deg, ${opt.swatch} 55%, ${opt.accentSwatch} 55%)`,
                    }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Display Preferences: Clean Track Titles */}
        <div className="pt-3 border-t border-[var(--hairline)]">
          <button
            type="button"
            role="switch"
            aria-checked={cleanTitles}
            onClick={onToggleCleanTitles}
            className="w-full min-h-[48px] px-3.5 py-2 rounded-xl subtle-btn flex items-center justify-between gap-3 text-left"
          >
            <div className="min-w-0">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                Clean Track Titles
              </span>
              <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                Hide tags like (Official Video) or (Lyric Video)
              </span>
            </div>
            <span
              style={
                cleanTitles
                  ? { backgroundColor: "var(--nav-active-bg)" }
                  : undefined
              }
              className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                cleanTitles ? "justify-end" : "justify-start bg-black/25"
              }`}
              aria-hidden="true"
            >
              <span
                style={
                  cleanTitles
                    ? { backgroundColor: "var(--nav-active-text)" }
                    : undefined
                }
                className={`w-5 h-5 rounded-full shadow-sm transition-transform ${
                  cleanTitles ? "" : "bg-white/80"
                }`}
              />
            </span>
          </button>
        </div>

        {/* Playback Controls (FR-01 Smart Resume, FR-03 Gapless, FR-09 Smart Shuffle) */}
        <div className="pt-3 border-t border-[var(--hairline)] space-y-2.5">
          <span className="block text-xs font-semibold text-[var(--text-secondary)]">
            Playback
          </span>

          {onSelectShuffleMode && (
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
                Smart Shuffle Mode
              </span>
              <div
                role="radiogroup"
                aria-label="Smart shuffle mode"
                className="grid grid-cols-3 gap-1.5"
              >
                {(
                  [
                    { key: "random", label: "Random" },
                    { key: "balanced", label: "Balanced" },
                    { key: "favorites_first", label: "Favorites" },
                  ] as const
                ).map((opt) => {
                  const active = shuffleMode === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onSelectShuffleMode(opt.key)}
                      className={`min-h-[36px] px-2 rounded-xl text-xs font-semibold transition-colors ${
                        active
                          ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold shadow-sm"
                          : "subtle-btn text-[var(--text-primary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {onToggleGapless && (
            <button
              type="button"
              role="switch"
              aria-checked={gaplessEnabled}
              onClick={onToggleGapless}
              className="w-full min-h-[46px] px-3.5 py-2 rounded-xl subtle-btn flex items-center justify-between gap-3 text-left"
            >
              <div className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  Gapless Playback
                </span>
                <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                  {crossfadeSec > 0
                    ? `Paused while ${crossfadeSec}s crossfade is active`
                    : "Preload next track for seamless transitions"}
                </span>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  gaplessEnabled
                    ? "bg-[var(--nav-active-bg)] justify-end"
                    : "bg-black/25 justify-start"
                }`}
                aria-hidden="true"
              >
                <span
                  className={`w-5 h-5 rounded-full shadow-sm ${
                    gaplessEnabled ? "bg-[var(--nav-active-text)]" : "bg-white/80"
                  }`}
                />
              </span>
            </button>
          )}

          {onToggleResumeEnabled && (
            <button
              type="button"
              role="switch"
              aria-checked={resumeEnabled}
              onClick={onToggleResumeEnabled}
              className="w-full min-h-[46px] px-3.5 py-2 rounded-xl subtle-btn flex items-center justify-between gap-3 text-left"
            >
              <div className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  Smart Resume
                </span>
                <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                  Remember queue, track &amp; exact position
                </span>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  resumeEnabled
                    ? "bg-[var(--nav-active-bg)] justify-end"
                    : "bg-black/25 justify-start"
                }`}
                aria-hidden="true"
              >
                <span
                  className={`w-5 h-5 rounded-full shadow-sm ${
                    resumeEnabled ? "bg-[var(--nav-active-text)]" : "bg-white/80"
                  }`}
                />
              </span>
            </button>
          )}

          {resumeEnabled && onToggleAutoResumePlayback && (
            <button
              type="button"
              role="switch"
              aria-checked={autoResumePlayback}
              onClick={onToggleAutoResumePlayback}
              className="w-full min-h-[42px] px-3.5 py-1.5 rounded-xl subtle-btn flex items-center justify-between gap-3 text-left"
            >
              <span className="text-xs font-medium text-[var(--text-primary)]">
                Auto-play on resume
              </span>
              <span
                className={`w-9 h-5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  autoResumePlayback
                    ? "bg-[var(--nav-active-bg)] justify-end"
                    : "bg-black/25 justify-start"
                }`}
                aria-hidden="true"
              >
                <span
                  className={`w-4 h-4 rounded-full shadow-sm ${
                    autoResumePlayback
                      ? "bg-[var(--nav-active-text)]"
                      : "bg-white/80"
                  }`}
                />
              </span>
            </button>
          )}

          {onChangeCrossfadeSec && (
            <div className="rounded-xl subtle-btn px-3.5 py-2.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">
                  Crossfade
                </span>
                <span className="font-semibold text-[var(--text-secondary)] tabular-nums">
                  {crossfadeSec === 0 ? "Off" : `${crossfadeSec}s overlap`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={crossfadeSec}
                aria-label="Crossfade duration in seconds"
                onChange={(e) => onChangeCrossfadeSec(Number(e.target.value))}
                className="w-full accent-[var(--nav-active-bg)]"
              />
              {crossfadeSec > 0 && onToggleCrossfadeAlbumException && (
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={crossfadeAlbumException}
                    onChange={onToggleCrossfadeAlbumException}
                  />
                  <span>Skip crossfade on consecutive tracks from same album</span>
                </label>
              )}
            </div>
          )}

          {onToggleNormalizeVolume && (
            <div className="rounded-xl subtle-btn px-3.5 py-2.5 space-y-2">
              <button
                type="button"
                role="switch"
                aria-checked={normalizeVolume}
                onClick={onToggleNormalizeVolume}
                className="w-full flex items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-[var(--text-primary)]">
                    Volume Normalization (-14 LUFS)
                  </span>
                  <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                    {normalizationStatus || "Balance loudness with peak protection"}
                  </span>
                </div>
                <span
                  className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                    normalizeVolume
                      ? "bg-[var(--nav-active-bg)] justify-end"
                      : "bg-black/25 justify-start"
                  }`}
                  aria-hidden="true"
                >
                  <span
                    className={`w-5 h-5 rounded-full shadow-sm ${
                      normalizeVolume
                        ? "bg-[var(--nav-active-text)]"
                        : "bg-white/80"
                    }`}
                  />
                </span>
              </button>
              {normalizeVolume && onAnalyzeCurrentTrack && (
                <button
                  type="button"
                  onClick={onAnalyzeCurrentTrack}
                  className="min-h-[30px] px-2.5 rounded-lg bg-black/15 hover:bg-black/25 text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  Analyze Current Track Loudness
                </button>
              )}
            </div>
          )}

          {onSelectAudioOutput && (
            <div className="rounded-xl subtle-btn px-3.5 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Audio Output Device
                </span>
                {!audioOutputSupported && (
                  <span className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
                    Unsupported
                  </span>
                )}
              </div>
              {audioOutputSupported ? (
                <select
                  aria-label="Audio output device"
                  value={selectedOutputId}
                  onChange={(e) => onSelectAudioOutput(e.target.value)}
                  className="w-full rounded-lg bg-[var(--surface-panel)] border border-[var(--hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="">System Default</option>
                  {audioOutputs.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId}>
                      {dev.label}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Output switching is not supported in this browser. Audio follows
                  your system default output.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Google Drive Sync */}
        <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Google Drive
            </span>
            <span
              className={`text-[11px] font-semibold ${
                cloudSyncError
                  ? isLightTheme
                    ? "text-[#9B2C38]"
                    : "text-[#F29EA7]"
                  : "text-[#6F9FC8]"
              }`}
            >
              {cloudSyncError
                ? "Sync Attention"
                : cloudSyncEnabled
                ? "Auto-Sync Active"
                : "Local Storage"}
            </span>
          </div>
          {cloudSyncError && (
            <p
              className={`text-[11px] leading-snug ${
                isLightTheme ? "text-[#9B2C38]" : "text-[#F29EA7]"
              }`}
              role="status"
            >
              {cloudSyncError}
            </p>
          )}
          {syncStatus && syncStatus.pendingCount > 0 && (
            <p className="text-[11px] text-[var(--text-secondary)]">
              {syncStatus.pendingCount} local{" "}
              {syncStatus.pendingCount === 1 ? "change" : "changes"} queued for
              sync.
            </p>
          )}
          {syncStatus &&
            syncStatus.conflicts.length > 0 &&
            onResolveSyncConflict && (
              <div className="space-y-2 pt-1">
                {syncStatus.conflicts.map((conflict) => (
                  <div
                    key={conflict.conflictId}
                    className="rounded-xl border border-amber-400/30 bg-[var(--surface-subtle)] p-2.5 space-y-1.5"
                  >
                    <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                      Conflict: {conflict.entityName}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Local: {conflict.localSummary} &middot; Remote:{" "}
                      {conflict.remoteSummary}
                    </p>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onResolveSyncConflict(conflict, "keep_local")
                        }
                        className="min-h-[28px] rounded-lg subtle-btn text-[11px] font-semibold"
                      >
                        Keep Local
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveSyncConflict(conflict, "keep_remote")
                        }
                        className="min-h-[28px] rounded-lg subtle-btn text-[11px] font-semibold"
                      >
                        Keep Remote
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onResolveSyncConflict(conflict, "keep_both")
                        }
                        className="min-h-[28px] rounded-lg bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-[11px] font-bold"
                      >
                        Save Both
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          <button
            type="button"
            disabled={loadingTracks}
            onClick={() => {
              onSync();
              onClose();
            }}
            className="w-full min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold flex items-center justify-between"
          >
            <span>Refresh Drive Library</span>
            <SyncIcon size={14} />
          </button>
        </div>

        {/* Offline Audio Cache */}
        {offlineSupported && (
          <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Offline Audio
              </span>
              <span className="text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums">
                {offlineCount} saved on device
              </span>
            </div>
            <div className="flex items-center gap-2">
              {onOpenDownloads && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDownloads();
                  }}
                  className="flex-1 min-h-[42px] px-3 rounded-xl subtle-btn text-xs font-semibold"
                >
                  Manage Downloads
                </button>
              )}
              {onSaveFavoritesOffline && (
                <button
                  type="button"
                  disabled={savingOfflineBatch || favoritesCount === 0}
                  onClick={onSaveFavoritesOffline}
                  className="flex-1 min-h-[42px] px-3 rounded-xl subtle-btn text-xs font-semibold inline-flex items-center justify-between gap-2"
                >
                  <span>
                    {savingOfflineBatch ? "Saving..." : "Save Favorites"}
                  </span>
                  <DownloadIcon size={14} />
                </button>
              )}
              {onClearOffline && offlineCount > 0 && (
                <button
                  type="button"
                  disabled={savingOfflineBatch}
                  onClick={onClearOffline}
                  className="min-h-[42px] px-3 rounded-xl subtle-btn text-xs font-semibold shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {/* Data & Backup v2 (FR-27) */}
        {onBackupRestored && (
          <DataBackupSection onRestored={onBackupRestored} />
        )}

        {/* Windows Desktop Settings (Phase 4) */}
        {isDesktopShell && onOpenDesktopSettings && (
          <div className="pt-3 border-t border-[var(--hairline)]">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDesktopSettings();
              }}
              className="w-full min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold flex items-center justify-between text-[var(--text-primary)]"
            >
              <span>Desktop Island, Displays &amp; Shortcuts</span>
              <span aria-hidden="true">&rarr;</span>
            </button>
          </div>
        )}

        {/* Security */}
        <div className="pt-3 border-t border-[var(--hairline)]">
          <button
            type="button"
            onClick={() => {
              onClose();
              onLock();
            }}
            className="w-full min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold flex items-center justify-between text-[var(--text-primary)]"
          >
            <span>Lock BetiMusic</span>
            <LockIcon size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
