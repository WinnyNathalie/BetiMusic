"use client";

import React, { useEffect, useState } from "react";
import type { ShuffleMode } from "@/data/schemas/v2";
import type {
  SyncConflictItem,
  SyncStatusSnapshot,
} from "@/features/sync/syncEngine";
import type { StoredWebIslandPrefs } from "@/lib/storage";
import type {
  DesktopConfigPatch,
  DesktopConfigSnapshot,
  IslandSizeScale,
  MiniPlayerPresetKey,
  MonitorPlacementMode,
} from "@/types/bridge";
import { PAGE_THEMES, type PageThemeKey } from "@/types/music";
import { CheckIcon, DownloadIcon, LockIcon, SyncIcon } from "./Icons";
import { StorageCacheSettings } from "./settings/StorageCacheSettings";
import { DataBackupSection } from "./settings/DataBackupSection";
import { ThemedSelect, type ThemedSelectOption } from "./ui/ThemedSelect";

export interface AudioOutputOption {
  deviceId: string;
  label: string;
}

type SettingsTabKey = "storage" | "appearance" | "island" | "playback" | "library";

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
  desktopConfig?: DesktopConfigSnapshot | null;
  webIslandPrefs?: StoredWebIslandPrefs;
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
  onUpdateDesktopConfig?: (patch: DesktopConfigPatch) => void;
  onUpdateWebIslandPrefs?: (patch: Partial<StoredWebIslandPrefs>) => void;
  onResetWebIslandPosition?: () => void;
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

const SHUFFLE_DESCRIPTIONS: Record<ShuffleMode, string> = {
  balanced:
    "Plays every song in your queue once before repeating any track.",
  favorites_first:
    "Plays your favorite tracks earlier while still mixing in the rest.",
  random: "Picks completely at random on every skip.",
};

const ISLAND_PRESETS: Array<{
  key: MiniPlayerPresetKey;
  label: string;
  desc: string;
}> = [
  {
    key: "minimal_pill",
    label: "Minimal Pill",
    desc: "Clean notch with title & Play/Pause",
  },
  {
    key: "control_bar",
    label: "Control Bar",
    desc: "Compact pill with Prev, Play & Next",
  },
  {
    key: "album_card",
    label: "Album Card",
    desc: "Expanded player card & seek bar",
  },
  {
    key: "lyrics_widget",
    label: "Lyrics Widget",
    desc: "Live synced lyrics inside the Island",
  },
];

function AudioDeviceGlyph({ kind }: { kind: "headphones" | "display" | "speaker" }) {
  if (kind === "headphones") {
    return (
      <svg width={15} height={15} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M3 9.5V8a5 5 0 0 1 10 0v1.5M2.5 9.5h1.5a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-2a.5.5 0 0 1 .5-.5Zm9.5 0h1.5a.5.5 0 0 1 .5.5v2a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "display") {
    return (
      <svg width={15} height={15} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect
          x="2"
          y="3"
          width="12"
          height="8"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <path
          d="M5.5 13.5h5M8 11v2.5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg width={15} height={15} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3 6.2h2.4L8.6 3.5v9L5.4 9.8H3a.8.8 0 0 1-.8-.8V7c0-.44.36-.8.8-.8Zm7.8-.6a3.4 3.4 0 0 1 0 4.8m1.9-6.6a6 6 0 0 1 0 8.4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatAudioDeviceOption(dev: AudioOutputOption): ThemedSelectOption {
  const raw = dev.label.trim();
  const match = raw.match(/^(.+?)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/);
  const title = (match ? match[1] : raw).trim();
  const rawDriver = match ? match[2].replace(/^\d+\s*-\s*/, "").trim() : "";
  const lower = raw.toLowerCase();
  const kind: "headphones" | "display" | "speaker" =
    lower.includes("headphone") ||
    lower.includes("headset") ||
    lower.includes("earbud") ||
    lower.includes("airpods")
      ? "headphones"
      : lower.includes("display audio") ||
        lower.includes("hdmi") ||
        lower.includes("monitor")
      ? "display"
      : "speaker";

  return {
    value: dev.deviceId,
    label: title || raw,
    subtitle: rawDriver || undefined,
    icon: <AudioDeviceGlyph kind={kind} />,
  };
}

function SwitchPill({ checked }: { checked: boolean }) {
  return (
    <span
      style={{
        backgroundColor: checked
          ? "var(--switch-on-bg)"
          : "var(--switch-off-bg)",
      }}
      className={`w-11 h-6 rounded-full p-0.5 border border-[var(--hairline)] transition-colors shrink-0 flex items-center ${
        checked ? "justify-end" : "justify-start"
      }`}
      aria-hidden="true"
    >
      <span
        style={{
          backgroundColor: checked ? "#FAF8F5" : "var(--switch-off-knob)",
        }}
        className="w-5 h-5 rounded-full shadow-sm transition-transform"
      />
    </span>
  );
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
  desktopConfig = null,
  webIslandPrefs = {
    miniPreset: "control_bar",
    opacity: 1,
    sizeScale: "normal",
  },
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
  onUpdateDesktopConfig,
  onUpdateWebIslandPrefs,
  onResetWebIslandPosition,
  onBackupRestored,
  onResolveSyncConflict,
  onSync,
  onSaveFavoritesOffline,
  onClearOffline,
  onLock,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>("appearance");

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
  const hasLibraryAlert = Boolean(
    cloudSyncError || (syncStatus && syncStatus.conflicts.length > 0)
  );

  const transitionMode: "none" | "gapless" | "crossfade" =
    crossfadeSec > 0 ? "crossfade" : gaplessEnabled ? "gapless" : "none";

  const handleSelectTransitionMode = (
    nextMode: "none" | "gapless" | "crossfade"
  ) => {
    if (nextMode === "none") {
      if (crossfadeSec > 0) onChangeCrossfadeSec?.(0);
      if (gaplessEnabled) onToggleGapless?.();
    } else if (nextMode === "gapless") {
      if (crossfadeSec > 0) onChangeCrossfadeSec?.(0);
      if (!gaplessEnabled) onToggleGapless?.();
    } else {
      if (crossfadeSec === 0) onChangeCrossfadeSec?.(2);
    }
  };

  const activeIslandPreset: MiniPlayerPresetKey =
    isDesktopShell && desktopConfig
      ? desktopConfig.miniPreset
      : webIslandPrefs.miniPreset;
  const activeIslandOpacity: number =
    isDesktopShell && desktopConfig
      ? desktopConfig.opacity
      : webIslandPrefs.opacity;
  const activeIslandSize: IslandSizeScale =
    isDesktopShell && desktopConfig
      ? desktopConfig.sizeScale
      : webIslandPrefs.sizeScale;

  const handleIslandPresetChange = (preset: MiniPlayerPresetKey) => {
    if (isDesktopShell && onUpdateDesktopConfig) {
      onUpdateDesktopConfig({ miniPreset: preset });
    }
    onUpdateWebIslandPrefs?.({ miniPreset: preset });
  };

  const handleIslandOpacityChange = (opacity: number) => {
    if (isDesktopShell && onUpdateDesktopConfig) {
      onUpdateDesktopConfig({ opacity });
    }
    onUpdateWebIslandPrefs?.({ opacity });
  };

  const handleIslandSizeChange = (sizeScale: IslandSizeScale) => {
    if (isDesktopShell && onUpdateDesktopConfig) {
      onUpdateDesktopConfig({ sizeScale });
    }
    onUpdateWebIslandPrefs?.({ sizeScale });
  };

  const tabs: Array<{
    key: SettingsTabKey;
    label: string;
    hasAlert?: boolean;
  }> = [
    { key: "appearance", label: "Theme" },
    { key: "island", label: "Island" },
    { key: "playback", label: "Playback" },
    { key: "storage", label: "Cache" },
    { key: "library", label: "Data", hasAlert: hasLibraryAlert },
  ];

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx = (idx + dir + tabs.length) % tabs.length;
    setActiveTab(tabs[nextIdx].key);
    const nextBtn = document.getElementById(
      `settings-tab-${tabs[nextIdx].key}`
    );
    nextBtn?.focus();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="modal-glass rounded-3xl w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden">
        {/* Header + Category Tabs */}
        <div className="px-5 sm:px-6 pt-5 pb-3.5 border-b border-[var(--hairline)] shrink-0 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2
                id="settings-modal-title"
                className="heading-tight text-lg font-bold text-[var(--text-primary)]"
              >
                Settings
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Theme, Dynamic Island 2.0, audio transitions, and cloud data
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="min-h-[44px] min-w-[44px] rounded-xl subtle-btn text-base font-bold text-[var(--text-primary)] flex items-center justify-center shrink-0"
            >
              &times;
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Settings sections"
            className="grid grid-cols-3 sm:grid-cols-5 gap-1 rounded-2xl p-1 bg-black/15 border border-[var(--hairline)]"
          >
            {tabs.map((t, idx) => {
              const selected = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  id={`settings-tab-${t.key}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`settings-panel-${t.key}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActiveTab(t.key)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`min-h-[44px] px-1.5 rounded-xl text-[11.5px] sm:text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                    selected
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold shadow-sm"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="truncate">{t.label}</span>
                  {t.hasAlert && (
                    <span
                      aria-label="Needs attention"
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        selected
                          ? "bg-[var(--nav-active-text)]"
                          : isLightTheme
                          ? "bg-[#9B2C38]"
                          : "bg-[#F7B2BA]"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Body */}
        <div className="px-5 sm:px-6 py-4 overflow-y-auto shelf-scroll flex-1 space-y-4">
          {/* ==================== TAB 1: APPEARANCE ==================== */}
          {activeTab === "appearance" && (
            <div
              id="settings-panel-appearance"
              role="tabpanel"
              aria-labelledby="settings-tab-appearance"
              className="space-y-4"
            >
              <div>
                <span className="block text-xs font-bold text-[var(--text-primary)] mb-1">
                  Color Theme
                </span>
                <p className="text-[11px] text-[var(--text-secondary)] mb-2.5">
                  Pick a nocturnal or warm daylight palette for your workspace.
                </p>
                <div
                  role="radiogroup"
                  aria-label="Color theme"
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
                        className="min-h-[44px] px-3 py-2 rounded-xl subtle-btn flex items-center justify-between gap-2 text-left"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-5 h-5 rounded-full shrink-0 border border-white/30 shadow-sm"
                            style={{
                              background: `linear-gradient(135deg, ${opt.swatch} 55%, ${opt.accentSwatch} 55%)`,
                            }}
                            aria-hidden="true"
                          />
                          <span
                            className={`text-xs truncate text-[var(--text-primary)] ${
                              active ? "font-bold" : "font-medium"
                            }`}
                          >
                            {opt.label}
                          </span>
                        </span>
                        {active && (
                          <span
                            className="w-5 h-5 rounded-full bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            <CheckIcon size={12} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--hairline)] space-y-2.5">
                <span className="block text-xs font-bold text-[var(--text-primary)]">
                  Track List Display
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cleanTitles}
                  onClick={onToggleCleanTitles}
                  className="w-full min-h-[52px] px-3.5 py-2.5 rounded-xl subtle-btn flex items-center justify-between gap-3 text-left"
                >
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-[var(--text-primary)]">
                      Clean Track Titles
                    </span>
                    <span className="block text-[11px] text-[var(--text-secondary)]">
                      Hide extra video labels like (Official Video) or (Lyric Video)
                    </span>
                  </div>
                  <SwitchPill checked={cleanTitles} />
                </button>
              </div>
            </div>
          )}

          {/* ==================== TAB 2: DYNAMIC ISLAND 2.0 ==================== */}
          {activeTab === "island" && (
            <div
              id="settings-panel-island"
              role="tabpanel"
              aria-labelledby="settings-tab-island"
              className="space-y-4"
            >
              {/* Style Presets (works in both Web & Windows Desktop) */}
              <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-2.5">
                <div>
                  <span className="block text-xs font-bold text-[var(--text-primary)]">
                    Island Layout Preset
                  </span>
                  <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Choose how compact or detailed your floating Dynamic Island looks.
                  </span>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Dynamic Island layout preset"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                >
                  {ISLAND_PRESETS.map((p) => {
                    const active = activeIslandPreset === p.key;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => handleIslandPresetChange(p.key)}
                        className={`min-h-[56px] px-3 py-2.5 rounded-xl text-left transition-colors ${
                          active
                            ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                            : "subtle-btn text-[var(--text-primary)]"
                        }`}
                      >
                        <span className="block text-xs font-bold">
                          {p.label}
                        </span>
                        <span
                          className={`block text-[11px] mt-0.5 ${
                            active
                              ? "opacity-90"
                              : "text-[var(--text-secondary)]"
                          }`}
                        >
                          {p.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Size Scale & Opacity */}
              <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-3.5">
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-[var(--text-primary)]">
                    Island Size
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Dynamic Island size"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {(
                      [
                        { key: "compact", label: "Compact" },
                        { key: "normal", label: "Normal" },
                        { key: "large", label: "Large" },
                      ] as const
                    ).map((s) => {
                      const active = activeIslandSize === s.key;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => handleIslandSizeChange(s.key)}
                          className={`min-h-[44px] rounded-xl text-xs font-semibold transition-colors ${
                            active
                              ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold shadow-sm"
                              : "subtle-btn text-[var(--text-primary)]"
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-[var(--hairline)] space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor="settings-island-opacity"
                      className="font-bold text-[var(--text-primary)]"
                    >
                      Island Opacity
                    </label>
                    <span className="font-bold text-[var(--text-primary)] tabular-nums">
                      {Math.round(activeIslandOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    id="settings-island-opacity"
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.05}
                    value={activeIslandOpacity}
                    onChange={(e) =>
                      handleIslandOpacityChange(Number(e.target.value))
                    }
                    className="w-full accent-[var(--nav-active-bg)]"
                  />
                </div>

                {!isDesktopShell && onResetWebIslandPosition && (
                  <div className="pt-2 border-t border-[var(--hairline)]">
                    <button
                      type="button"
                      onClick={onResetWebIslandPosition}
                      className="w-full min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
                    >
                      Reset Island to Center Position
                    </button>
                  </div>
                )}
              </div>

              {/* Native Windows Desktop App Controls (when inside BetiMusic.exe) */}
              {isDesktopShell && desktopConfig && onUpdateDesktopConfig ? (
                <>
                  <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-2 space-y-1">
                    {(
                      [
                        {
                          label: "Always on top",
                          desc: "Keep Floating Island above all other desktop apps",
                          checked: desktopConfig.alwaysOnTop,
                          onToggle: () =>
                            onUpdateDesktopConfig({
                              alwaysOnTop: !desktopConfig.alwaysOnTop,
                            }),
                        },
                        {
                          label: "Auto-hide during fullscreen",
                          desc: "Hide automatically when watching fullscreen videos or games",
                          checked: desktopConfig.autoHideFullscreen,
                          onToggle: () =>
                            onUpdateDesktopConfig({
                              autoHideFullscreen:
                                !desktopConfig.autoHideFullscreen,
                            }),
                        },
                        {
                          label: "Click-through mode",
                          desc: "Clicks pass through the Island (press Ctrl+Alt+T or use tray to exit)",
                          checked: desktopConfig.clickThrough,
                          onToggle: () =>
                            onUpdateDesktopConfig({
                              clickThrough: !desktopConfig.clickThrough,
                            }),
                        },
                        {
                          label: "Start with Windows",
                          desc: "Launch silently into the tray & Floating Island on sign-in",
                          checked: desktopConfig.startWithWindows,
                          onToggle: () =>
                            onUpdateDesktopConfig({
                              startWithWindows:
                                !desktopConfig.startWithWindows,
                            }),
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        role="switch"
                        aria-checked={item.checked}
                        onClick={item.onToggle}
                        className="w-full min-h-[48px] px-3 py-2 rounded-xl hover:bg-[var(--surface-hover)] flex items-center justify-between gap-3 text-left transition-colors"
                      >
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-[var(--text-primary)]">
                            {item.label}
                          </span>
                          <span className="block text-[11px] text-[var(--text-secondary)]">
                            {item.desc}
                          </span>
                        </div>
                        <SwitchPill checked={item.checked} />
                      </button>
                    ))}
                  </div>

                  {/* Multi-Monitor Placement */}
                  <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-2.5">
                    <span className="block text-xs font-bold text-[var(--text-primary)]">
                      Monitor Placement
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Monitor placement"
                      className="grid grid-cols-3 gap-1.5"
                    >
                      {(
                        [
                          { key: "primary", label: "Primary" },
                          { key: "specific", label: "Specific" },
                          { key: "follow_active", label: "Active Screen" },
                        ] as Array<{ key: MonitorPlacementMode; label: string }>
                      ).map((m) => {
                        const active = desktopConfig.monitorMode === m.key;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() =>
                              onUpdateDesktopConfig({ monitorMode: m.key })
                            }
                            className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold ${
                              active
                                ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                                : "subtle-btn text-[var(--text-primary)]"
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>

                    {desktopConfig.monitorMode === "specific" &&
                      desktopConfig.monitors.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
                            Choose Display
                          </span>
                          <ThemedSelect
                            id="settings-target-monitor"
                            ariaLabel="Choose target monitor"
                            value={desktopConfig.targetMonitorId}
                            onChange={(nextId) =>
                              onUpdateDesktopConfig({
                                targetMonitorId: nextId,
                              })
                            }
                            options={desktopConfig.monitors.map((mon) => ({
                              value: mon.id,
                              label: `${mon.name}${mon.primary ? " (Primary)" : ""}`,
                              subtitle: `${mon.width}x${mon.height} · ${Math.round(
                                mon.dpiScale * 100
                              )}% scale`,
                              icon: <AudioDeviceGlyph kind="display" />,
                            }))}
                          />
                        </div>
                      )}
                  </div>

                  {/* Global Keyboard Shortcuts */}
                  <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-2.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={desktopConfig.hotkeysEnabled}
                      onClick={() =>
                        onUpdateDesktopConfig({
                          hotkeysEnabled: !desktopConfig.hotkeysEnabled,
                        })
                      }
                      className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left"
                    >
                      <div>
                        <span className="block text-xs font-bold text-[var(--text-primary)]">
                          Global Keyboard Shortcuts
                        </span>
                        <span className="block text-[11px] text-[var(--text-secondary)]">
                          Control playback even while working in other Windows apps
                        </span>
                      </div>
                      <SwitchPill checked={desktopConfig.hotkeysEnabled} />
                    </button>

                    {desktopConfig.hotkeys.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-[var(--hairline)]">
                        {desktopConfig.hotkeys.map((hk) => (
                          <div
                            key={hk.action}
                            className="flex items-center justify-between text-xs rounded-xl bg-black/10 border border-[var(--hairline)] px-3 py-2"
                          >
                            <span className="text-[var(--text-primary)] font-medium">
                              {hk.label || hk.action}
                            </span>
                            <div className="flex items-center gap-2">
                              <kbd className="px-2 py-0.5 rounded bg-black/20 text-[var(--text-primary)] font-mono text-[11px]">
                                {hk.shortcut}
                              </kbd>
                              {hk.conflict && (
                                <span
                                  className={`text-[11px] font-semibold ${
                                    isLightTheme
                                      ? "text-[#7C4A03]"
                                      : "text-[#F6D28B]"
                                  }`}
                                >
                                  In use
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-1">
                  <span className="block text-xs font-bold text-[var(--text-primary)]">
                    Windows Desktop Floating Island
                  </span>
                  <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                    You are currently viewing BetiMusic in a web browser, so the presets, size, and opacity above control the in-page Dynamic Island. Open the BetiMusic Windows Desktop app to also configure Always on Top, Fullscreen Auto-Hide, Click-Through, Multi-Monitor placement, and Global Shortcuts here.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 3: PLAYBACK ==================== */}
          {activeTab === "playback" && (
            <div
              id="settings-panel-playback"
              role="tabpanel"
              aria-labelledby="settings-tab-playback"
              className="space-y-4"
            >
              {/* Unified Song Transitions (Gapless vs Crossfade) */}
              {(onToggleGapless || onChangeCrossfadeSec) && (
                <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-3">
                  <div>
                    <span className="block text-xs font-bold text-[var(--text-primary)]">
                      Song Transitions
                    </span>
                    <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {transitionMode === "crossfade"
                        ? `Fades the next song in over ${crossfadeSec} second${
                            crossfadeSec === 1 ? "" : "s"
                          }.`
                        : transitionMode === "gapless"
                        ? "Preloads the next song so tracks play back-to-back without silence."
                        : "Standard transition between tracks."}
                    </span>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Song transition mode"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {(
                      [
                        { key: "none", label: "Off" },
                        { key: "gapless", label: "Gapless" },
                        { key: "crossfade", label: "Crossfade" },
                      ] as const
                    ).map((opt) => {
                      const active = transitionMode === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => handleSelectTransitionMode(opt.key)}
                          className={`min-h-[44px] px-2.5 rounded-xl text-xs font-semibold transition-colors ${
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

                  {transitionMode === "crossfade" && onChangeCrossfadeSec && (
                    <div className="pt-2 border-t border-[var(--hairline)] space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <label
                          htmlFor="settings-crossfade-range"
                          className="font-semibold text-[var(--text-primary)]"
                        >
                          Overlap Duration
                        </label>
                        <span className="font-bold text-[var(--text-primary)] tabular-nums">
                          {crossfadeSec}s
                        </span>
                      </div>
                      <input
                        id="settings-crossfade-range"
                        type="range"
                        min={1}
                        max={12}
                        step={1}
                        value={Math.max(1, crossfadeSec)}
                        onChange={(e) =>
                          onChangeCrossfadeSec(Number(e.target.value))
                        }
                        className="w-full accent-[var(--nav-active-bg)]"
                      />
                      {onToggleCrossfadeAlbumException && (
                        <label
                          htmlFor="settings-crossfade-album"
                          className="min-h-[36px] flex items-center gap-2.5 text-xs text-[var(--text-secondary)] select-none"
                        >
                          <input
                            id="settings-crossfade-album"
                            type="checkbox"
                            checked={crossfadeAlbumException}
                            onChange={onToggleCrossfadeAlbumException}
                            className="w-4 h-4 rounded border-[var(--hairline)] accent-[var(--nav-active-bg)]"
                          />
                          <span>
                            Keep consecutive songs from the same album gapless
                          </span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Shuffle Style */}
              {onSelectShuffleMode && (
                <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-2.5">
                  <div>
                    <span className="block text-xs font-bold text-[var(--text-primary)]">
                      Shuffle Style
                    </span>
                    <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {SHUFFLE_DESCRIPTIONS[shuffleMode]}
                    </span>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Shuffle style"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {(
                      [
                        { key: "balanced", label: "Balanced" },
                        { key: "favorites_first", label: "Favorites First" },
                        { key: "random", label: "Random" },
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
                          className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold transition-colors ${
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

              {/* Session Resume */}
              {onToggleResumeEnabled && (
                <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-2 space-y-1.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={resumeEnabled}
                    onClick={onToggleResumeEnabled}
                    className="w-full min-h-[48px] px-3 py-2 rounded-xl hover:bg-[var(--surface-hover)] flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-[var(--text-primary)]">
                        Resume Last Session
                      </span>
                      <span className="block text-[11px] text-[var(--text-secondary)]">
                        Remember your last song, queue, and timestamp
                      </span>
                    </div>
                    <SwitchPill checked={resumeEnabled} />
                  </button>

                  {resumeEnabled && onToggleAutoResumePlayback && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoResumePlayback}
                      onClick={onToggleAutoResumePlayback}
                      className="w-full min-h-[44px] px-3 py-1.5 rounded-xl hover:bg-[var(--surface-hover)] border-t border-[var(--hairline)] flex items-center justify-between gap-3 text-left transition-colors"
                    >
                      <span className="text-xs font-medium text-[var(--text-primary)]">
                        Auto-play immediately on startup
                      </span>
                      <SwitchPill checked={autoResumePlayback} />
                    </button>
                  )}
                </div>
              )}

              {/* Unified Output Speaker & Even Volume Card */}
              {(onToggleNormalizeVolume ||
                (onSelectAudioOutput && audioOutputSupported)) && (
                <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 space-y-3.5">
                  {onSelectAudioOutput && audioOutputSupported && (
                    <div className="space-y-2">
                      <div>
                        <span className="block text-xs font-bold text-[var(--text-primary)]">
                          Output Speaker
                        </span>
                        <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5">
                          Route BetiMusic playback to headphones or external speakers
                        </span>
                      </div>
                      <ThemedSelect
                        id="settings-output-device"
                        ariaLabel="Audio output device"
                        value={selectedOutputId}
                        onChange={onSelectAudioOutput}
                        options={[
                          {
                            value: "",
                            label: "System Default Speaker",
                            subtitle: "Follows active Windows or browser output",
                            icon: <AudioDeviceGlyph kind="speaker" />,
                          },
                          ...audioOutputs.map(formatAudioDeviceOption),
                        ]}
                      />
                    </div>
                  )}

                  {onToggleNormalizeVolume && (
                    <div
                      className={
                        onSelectAudioOutput && audioOutputSupported
                          ? "pt-3 border-t border-[var(--hairline)] space-y-2.5"
                          : "space-y-2.5"
                      }
                    >
                      <button
                        type="button"
                        role="switch"
                        aria-checked={normalizeVolume}
                        onClick={onToggleNormalizeVolume}
                        className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-[var(--text-primary)]">
                            Even Volume
                          </span>
                          <span className="block text-[11px] text-[var(--text-secondary)]">
                            {normalizationStatus ||
                              "Balance quiet and loud songs automatically"}
                          </span>
                        </div>
                        <SwitchPill checked={normalizeVolume} />
                      </button>

                      {normalizeVolume && onAnalyzeCurrentTrack && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={onAnalyzeCurrentTrack}
                            className="min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
                          >
                            Recheck Current Song
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 4: DATA & SYNC ==================== */}
          {activeTab === "storage" && <StorageCacheSettings />}
          {activeTab === "library" && (
            <div
              id="settings-panel-library"
              role="tabpanel"
              aria-labelledby="settings-tab-library"
              className="space-y-4"
            >
              {/* Google Drive Sync Card */}
              <section
                aria-labelledby="settings-drive-heading"
                className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3
                      id="settings-drive-heading"
                      className="text-xs font-bold text-[var(--text-primary)]"
                    >
                      Google Drive Library
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {cloudSyncEnabled
                        ? "Playlists and favorites sync automatically with your Drive folder."
                        : "Songs stream from Drive; playlists are saved on this device."}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-[var(--hairline)] ${
                      cloudSyncError
                        ? isLightTheme
                          ? "text-[#9B2C38] bg-rose-700/10"
                          : "text-[#F7B2BA] bg-rose-500/12"
                        : "text-[var(--text-primary)] bg-black/10"
                    }`}
                  >
                    {cloudSyncError
                      ? "Needs Attention"
                      : cloudSyncEnabled
                      ? "Auto-Sync On"
                      : "Local Save"}
                  </span>
                </div>

                {cloudSyncError && (
                  <p
                    className={`text-xs font-medium leading-snug ${
                      isLightTheme ? "text-[#9B2C38]" : "text-[#F7B2BA]"
                    }`}
                    role="status"
                  >
                    {cloudSyncError}
                  </p>
                )}

                {syncStatus && syncStatus.pendingCount > 0 && (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {syncStatus.pendingCount} local{" "}
                    {syncStatus.pendingCount === 1 ? "change" : "changes"}{" "}
                    waiting to sync.
                  </p>
                )}

                {syncStatus &&
                  syncStatus.conflicts.length > 0 &&
                  onResolveSyncConflict && (
                    <div className="space-y-2">
                      {syncStatus.conflicts.map((conflict) => (
                        <div
                          key={conflict.conflictId}
                          className="rounded-xl border border-[var(--hairline)] bg-black/10 p-3 space-y-2"
                        >
                          <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                            Sync conflict: {conflict.entityName}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            This device: {conflict.localSummary} &middot; Cloud:{" "}
                            {conflict.remoteSummary}
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onResolveSyncConflict(conflict, "keep_local")
                              }
                              className="min-h-[44px] px-2 rounded-xl subtle-btn text-xs font-semibold"
                            >
                              Keep Local
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onResolveSyncConflict(conflict, "keep_remote")
                              }
                              className="min-h-[44px] px-2 rounded-xl subtle-btn text-xs font-semibold"
                            >
                              Use Cloud
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onResolveSyncConflict(conflict, "keep_both")
                              }
                              className="min-h-[44px] px-2 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold"
                            >
                              Keep Both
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
                  <span>
                    {loadingTracks
                      ? "Refreshing Drive..."
                      : "Refresh Drive Library Now"}
                  </span>
                  <SyncIcon size={14} />
                </button>
              </section>

              {/* Offline Downloads Card */}
              {offlineSupported && (
                <section
                  aria-labelledby="settings-offline-heading"
                  className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3
                        id="settings-offline-heading"
                        className="text-xs font-bold text-[var(--text-primary)]"
                      >
                        Offline Listening
                      </h3>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                        Keep copies on this device so songs play instantly without internet.
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-[var(--text-primary)] tabular-nums">
                      {offlineCount} saved
                    </span>
                  </div>

                  {onOpenDownloads && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenDownloads();
                      }}
                      className="w-full min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold flex items-center justify-between"
                    >
                      <span>Open Download Manager</span>
                      <DownloadIcon size={14} />
                    </button>
                  )}

                  {(onSaveFavoritesOffline ||
                    (onClearOffline && offlineCount > 0)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {onSaveFavoritesOffline && (
                        <button
                          type="button"
                          disabled={savingOfflineBatch || favoritesCount === 0}
                          onClick={onSaveFavoritesOffline}
                          className="min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold flex items-center justify-center gap-2"
                        >
                          <span>
                            {savingOfflineBatch
                              ? "Queueing..."
                              : `Save Favorites (${favoritesCount})`}
                          </span>
                        </button>
                      )}
                      {onClearOffline && offlineCount > 0 && (
                        <button
                          type="button"
                          disabled={savingOfflineBatch}
                          onClick={onClearOffline}
                          className="min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold"
                        >
                          Clear Offline Copies
                        </button>
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Backup & Restore Card */}
              {onBackupRestored && (
                <DataBackupSection
                  isLightTheme={isLightTheme}
                  onRestored={onBackupRestored}
                />
              )}
            </div>
          )}
        </div>

        {/* Persistent Footer: Quick Session Lock */}
        <div className="px-5 sm:px-6 py-3 border-t border-[var(--hairline)] shrink-0 flex items-center justify-between gap-3 bg-black/10">
          <span className="text-[11px] text-[var(--text-secondary)]">
            Private session unlocked
          </span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onLock();
            }}
            className="min-h-[44px] px-4 rounded-xl subtle-btn text-xs font-semibold inline-flex items-center gap-2 text-[var(--text-primary)]"
          >
            <LockIcon size={14} />
            <span>Lock BetiMusic</span>
          </button>
        </div>
      </div>
    </div>
  );
}
