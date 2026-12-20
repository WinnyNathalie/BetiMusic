"use client";

import React, { useEffect } from "react";
import type {
  DesktopConfigPatch,
  DesktopConfigSnapshot,
  MiniPlayerPresetKey,
  MonitorPlacementMode,
} from "@/types/bridge";

interface DesktopSettingsModalProps {
  open: boolean;
  config: DesktopConfigSnapshot | null;
  onClose: () => void;
  onUpdate: (patch: DesktopConfigPatch) => void;
}

const PRESETS: Array<{ key: MiniPlayerPresetKey; label: string; desc: string }> = [
  { key: "minimal_pill", label: "Minimal Pill", desc: "Ultra-compact floating notch" },
  { key: "control_bar", label: "Control Bar", desc: "Title + playback buttons" },
  { key: "album_card", label: "Album Card", desc: "Expanded artwork & seek bar" },
  { key: "lyrics_widget", label: "Lyrics Widget", desc: "Synced live lyrics overlay" },
];

export function DesktopSettingsModal({
  open,
  config,
  onClose,
  onUpdate,
}: DesktopSettingsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-settings-title"
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-3xl p-6 w-full max-w-lg max-h-[88dvh] overflow-y-auto shelf-scroll space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <div>
            <h2
              id="desktop-settings-title"
              className="heading-tight text-lg font-bold text-[var(--text-primary)]"
            >
              Windows Desktop &amp; Island 2.0
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Floating Island presets, multi-monitor placement, and global shortcuts.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close desktop settings"
            className="min-h-[36px] min-w-[36px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        {!config ? (
          <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
            Connecting to Windows Desktop bridge...
          </p>
        ) : (
          <>
            {/* Mini Player Presets (FR-15) */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[var(--text-secondary)]">
                Mini Player Preset
              </span>
              <div className="grid grid-cols-2 gap-2">
                {PRESETS.map((p) => {
                  const active = config.miniPreset === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => onUpdate({ miniPreset: p.key })}
                      aria-pressed={active}
                      className={`p-3 rounded-xl text-left transition-colors ${
                        active
                          ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                          : "subtle-btn text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="block text-xs font-bold">{p.label}</span>
                      <span
                        className={`block text-[10.5px] mt-0.5 ${
                          active ? "opacity-85" : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {p.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Opacity & Size Scale (FR-12) */}
            <div className="pt-3 border-t border-[var(--hairline)] space-y-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Island Opacity
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {Math.round(config.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.02}
                  value={config.opacity}
                  aria-label="Island opacity"
                  onChange={(e) =>
                    onUpdate({ opacity: Number(e.target.value) })
                  }
                  className="w-full accent-[var(--nav-active-bg)]"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Island Size Scale
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["compact", "normal", "large"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onUpdate({ sizeScale: s })}
                      className={`min-h-[34px] rounded-xl text-xs font-semibold capitalize ${
                        config.sizeScale === s
                          ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                          : "subtle-btn text-[var(--text-primary)]"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Behavior toggles */}
              <div className="space-y-2">
                {(
                  [
                    {
                      label: "Always on top",
                      desc: "Keep Floating Island above other desktop apps",
                      checked: config.alwaysOnTop,
                      onToggle: () =>
                        onUpdate({ alwaysOnTop: !config.alwaysOnTop }),
                    },
                    {
                      label: "Auto-hide in fullscreen",
                      desc: "Temporarily hide during fullscreen videos or games",
                      checked: config.autoHideFullscreen,
                      onToggle: () =>
                        onUpdate({
                          autoHideFullscreen: !config.autoHideFullscreen,
                        }),
                    },
                    {
                      label: "Click-through mode",
                      desc: "Mouse passes through Island (exit anytime via Ctrl+Alt+T or tray)",
                      checked: config.clickThrough,
                      onToggle: () =>
                        onUpdate({ clickThrough: !config.clickThrough }),
                    },
                    {
                      label: "Start with Windows",
                      desc: "Launch silently into the tray & Floating Island on login",
                      checked: config.startWithWindows,
                      onToggle: () =>
                        onUpdate({
                          startWithWindows: !config.startWithWindows,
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
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl subtle-btn flex items-center justify-between gap-3 text-left"
                  >
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold text-[var(--text-primary)]">
                        {item.label}
                      </span>
                      <span className="block text-[10.5px] text-[var(--text-secondary)]">
                        {item.desc}
                      </span>
                    </div>
                    <span
                      className={`w-10 h-6 rounded-full p-0.5 shrink-0 flex items-center transition-colors ${
                        item.checked
                          ? "bg-[var(--nav-active-bg)] justify-end"
                          : "bg-black/25 justify-start"
                      }`}
                      aria-hidden="true"
                    >
                      <span
                        className={`w-5 h-5 rounded-full shadow-sm ${
                          item.checked
                            ? "bg-[var(--nav-active-text)]"
                            : "bg-white/80"
                        }`}
                      />
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Multi-Monitor Placement (FR-13) */}
            <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
              <span className="block text-xs font-semibold text-[var(--text-secondary)]">
                Display Placement
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { key: "primary", label: "Primary" },
                    { key: "specific", label: "Specific" },
                    { key: "follow_active", label: "Active Screen" },
                  ] as Array<{ key: MonitorPlacementMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => onUpdate({ monitorMode: m.key })}
                    className={`min-h-[34px] rounded-xl text-xs font-semibold ${
                      config.monitorMode === m.key
                        ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                        : "subtle-btn text-[var(--text-primary)]"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {config.monitorMode === "specific" && config.monitors.length > 0 && (
                <select
                  aria-label="Target monitor"
                  value={config.targetMonitorId}
                  onChange={(e) =>
                    onUpdate({ targetMonitorId: e.target.value })
                  }
                  className="w-full rounded-xl bg-[var(--surface-panel)] border border-[var(--hairline)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  {config.monitors.map((mon) => (
                    <option key={mon.id} value={mon.id}>
                      {mon.name} ({mon.width}x{mon.height} @{" "}
                      {Math.round(mon.dpiScale * 100)}%)
                      {mon.primary ? " - Primary" : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Global Hotkeys Status (FR-14) */}
            <div className="pt-3 border-t border-[var(--hairline)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Global Keyboard Shortcuts
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.hotkeysEnabled}
                  onClick={() =>
                    onUpdate({ hotkeysEnabled: !config.hotkeysEnabled })
                  }
                  className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-bold ${
                    config.hotkeysEnabled
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)]"
                      : "subtle-btn text-[var(--text-secondary)]"
                  }`}
                >
                  {config.hotkeysEnabled ? "Enabled" : "Disabled"}
                </button>
              </div>
              {config.hotkeys.length > 0 && (
                <div className="space-y-1">
                  {config.hotkeys.map((hk) => (
                    <div
                      key={hk.action}
                      className="flex items-center justify-between text-[11px] rounded-lg bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-1.5"
                    >
                      <span className="text-[var(--text-primary)] font-medium">
                        {hk.label || hk.action}
                      </span>
                      <div className="flex items-center gap-2">
                        <kbd className="px-1.5 py-0.5 rounded bg-black/20 text-[var(--text-secondary)] font-mono text-[10px]">
                          {hk.shortcut}
                        </kbd>
                        {hk.conflict && (
                          <span className="text-amber-300 font-semibold">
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
        )}
      </div>
    </div>
  );
}
