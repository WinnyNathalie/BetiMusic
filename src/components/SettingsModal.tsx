"use client";

import React, { useEffect } from "react";
import { PAGE_THEMES, type PageThemeKey } from "@/types/music";
import { DownloadIcon, LockIcon, SyncIcon } from "./Icons";

interface SettingsModalProps {
  open: boolean;
  theme: PageThemeKey;
  cleanTitles: boolean;
  loadingTracks: boolean;
  cloudSyncEnabled: boolean;
  cloudSyncError?: string;
  offlineSupported?: boolean;
  offlineCount?: number;
  favoritesCount?: number;
  savingOfflineBatch?: boolean;
  onClose: () => void;
  onSelectTheme: (theme: PageThemeKey) => void;
  onToggleCleanTitles: () => void;
  onSync: () => void;
  onSaveFavoritesOffline?: () => void;
  onClearOffline?: () => void;
  onLock: () => void;
}

export function SettingsModal({
  open,
  theme,
  cleanTitles,
  loadingTracks,
  cloudSyncEnabled,
  cloudSyncError,
  offlineSupported = false,
  offlineCount = 0,
  favoritesCount = 0,
  savingOfflineBatch = false,
  onClose,
  onSelectTheme,
  onToggleCleanTitles,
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
