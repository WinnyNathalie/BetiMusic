"use client";

import React, { useEffect, useRef, useState } from "react";
import type { LocalSafetySnapshot } from "@/data/repositories/migration";
import {
  applyValidatedBackup,
  exportBackupV2Json,
  getSafetySnapshotHistory,
  previewBackupJsonText,
  restoreFromSafetySnapshot,
  type BackupPreview,
} from "@/features/backup/backupService";

interface DataBackupSectionProps {
  isLightTheme?: boolean;
  onRestored: (message: string) => void;
}

function formatSnapshotLabel(reason: string): string {
  const clean = reason.trim();
  const map: Record<string, string> = {
    pre_v2_migration: "Automatic upgrade backup",
    v1_to_v2_migration: "Automatic upgrade backup",
    pre_backup_replace: "Saved before full restore",
    pre_backup_merge: "Saved before merge restore",
    pre_snapshot_restore: "Saved before rollback",
    manual_safety_snapshot: "Manual safety backup",
  };
  if (map[clean]) return map[clean];
  return clean
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function DataBackupSection({
  isLightTheme = false,
  onRestored,
}: DataBackupSectionProps) {
  const [includeHistory, setIncludeHistory] = useState(true);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [restoreMode, setRestoreMode] = useState<"merge" | "replace">("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [snapshots, setSnapshots] = useState<LocalSafetySnapshot[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshSnapshots = async () => {
    const list = await getSafetySnapshotHistory();
    setSnapshots(list);
  };

  useEffect(() => {
    void refreshSnapshots();
  }, []);

  const handleExport = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const { json, filename } = await exportBackupV2Json({ includeHistory });
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({
        kind: "ok",
        text: `Downloaded ${filename}. PINs and audio files are never included.`,
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Export failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFeedback(null);
    setConfirmReplace(false);
    try {
      const text = await file.text();
      const parsed = previewBackupJsonText(text);
      setPreview(parsed);
      if (!parsed.valid) {
        setFeedback({
          kind: "error",
          text: parsed.error || "Selected file is not a valid BetiMusic backup.",
        });
      }
    } catch {
      setFeedback({
        kind: "error",
        text: "Could not read the selected file.",
      });
    }
  };

  const handleApplyRestore = async () => {
    if (!preview?.valid || !preview.backup) return;
    if (restoreMode === "replace" && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const result = await applyValidatedBackup(preview.backup, restoreMode);
      if (!result.ok) {
        setFeedback({
          kind: "error",
          text: result.error || "Restore failed. Your existing data was kept.",
        });
      } else {
        const msg = `Restored ${result.restoredPlaylists} playlists and ${result.restoredFavorites} favorites (${restoreMode}).`;
        setFeedback({ kind: "ok", text: msg });
        setPreview(null);
        setConfirmReplace(false);
        await refreshSnapshots();
        onRestored(msg);
      }
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Restore failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreSnapshot = async (snapshot: LocalSafetySnapshot) => {
    setBusy(true);
    setFeedback(null);
    try {
      const result = await restoreFromSafetySnapshot(snapshot);
      if (result.ok) {
        const msg = `Restored automatic backup (${result.restoredPlaylists} playlists, ${result.restoredFavorites} favorites).`;
        setFeedback({ kind: "ok", text: msg });
        await refreshSnapshots();
        onRestored(msg);
      } else {
        setFeedback({
          kind: "error",
          text: result.error || "Could not restore backup.",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const warnTextClass = isLightTheme ? "text-[#7C4A03]" : "text-[#F6D28B]";
  const errTextClass = isLightTheme ? "text-[#9B2C38]" : "text-[#F7B2BA]";
  const okBannerClass = isLightTheme
    ? "bg-emerald-700/10 border-emerald-700/30 text-[#166534]"
    : "bg-emerald-500/12 border-emerald-400/30 text-[#9EE6B8]";
  const errBannerClass = isLightTheme
    ? "bg-rose-700/10 border-rose-700/30 text-[#9B2C38]"
    : "bg-rose-500/12 border-rose-400/30 text-[#F7B2BA]";

  return (
    <section
      aria-labelledby="settings-backup-heading"
      className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-3"
    >
      <div>
        <h3
          id="settings-backup-heading"
          className="text-xs font-bold text-[var(--text-primary)]"
        >
          Backup &amp; Restore
        </h3>
        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
          Save your playlists, favorites, and song edits as a JSON file, or restore them on another device.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleExport}
          disabled={busy}
          className="min-h-[44px] px-3.5 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold hover:opacity-90 disabled:opacity-50"
        >
          Download Backup
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className="min-h-[44px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
        >
          Restore from File
        </button>
        <input
          ref={fileInputRef}
          id="settings-backup-file-input"
          type="file"
          accept=".json,application/json"
          onChange={handleFileSelected}
          className="hidden"
          aria-label="Choose backup JSON file"
        />
      </div>

      <label
        htmlFor="settings-backup-include-history"
        className="min-h-[36px] flex items-center gap-2.5 text-xs text-[var(--text-secondary)] select-none"
      >
        <input
          id="settings-backup-include-history"
          type="checkbox"
          checked={includeHistory}
          onChange={(e) => setIncludeHistory(e.target.checked)}
          className="w-4 h-4 rounded border-[var(--hairline)] accent-[var(--nav-active-bg)]"
        />
        <span>Include listening history when downloading backup</span>
      </label>

      {preview && preview.valid && (
        <div className="rounded-xl border border-[var(--hairline)] bg-black/10 p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-primary)]">
              Ready to Restore
              {preview.migratedFromV1 ? " (Upgraded from older format)" : ""}
            </span>
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setConfirmReplace(false);
              }}
              className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <span>Playlists: {preview.counts.playlists}</span>
            <span>Favorites: {preview.counts.favorites}</span>
            <span>Song edits: {preview.counts.metadataOverrides}</span>
            <span>Focus profiles: {preview.counts.focusProfiles}</span>
          </div>

          {preview.conflicts.overlappingPlaylistIds > 0 && (
            <p className={`text-[11px] font-medium ${warnTextClass}`}>
              {preview.conflicts.overlappingPlaylistIds} playlist(s) in this file match ones you already have.
            </p>
          )}

          <div
            role="radiogroup"
            aria-label="Restore mode"
            className="grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              role="radio"
              aria-checked={restoreMode === "merge"}
              onClick={() => {
                setRestoreMode("merge");
                setConfirmReplace(false);
              }}
              className={`min-h-[44px] px-2.5 rounded-xl text-xs font-semibold ${
                restoreMode === "merge"
                  ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                  : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              Merge with Current
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={restoreMode === "replace"}
              onClick={() => {
                setRestoreMode("replace");
                setConfirmReplace(false);
              }}
              className={`min-h-[44px] px-2.5 rounded-xl text-xs font-semibold ${
                restoreMode === "replace"
                  ? "bg-[#B83342] text-white font-bold"
                  : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              Replace Current
            </button>
          </div>

          {confirmReplace && restoreMode === "replace" && (
            <p className={`text-[11px] font-medium ${errTextClass}`}>
              Replace overwrites your current playlists and favorites (a recovery point is saved automatically first). Click below to confirm.
            </p>
          )}

          <button
            type="button"
            onClick={handleApplyRestore}
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold"
          >
            {busy
              ? "Restoring..."
              : confirmReplace && restoreMode === "replace"
              ? "Confirm Full Replace"
              : restoreMode === "merge"
              ? "Merge Backup Now"
              : "Replace with Backup"}
          </button>
        </div>
      )}

      {feedback && (
        <p
          role="status"
          className={`text-xs font-medium rounded-xl px-3 py-2.5 border ${
            feedback.kind === "ok" ? okBannerClass : errBannerClass
          }`}
        >
          {feedback.text}
        </p>
      )}

      {snapshots.length > 0 && (
        <details className="group pt-1 border-t border-[var(--hairline)]">
          <summary className="min-h-[44px] list-none flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
            <span>Automatic Recovery Points ({snapshots.length})</span>
            <span
              aria-hidden="true"
              className="text-[11px] transition-transform group-open:rotate-180"
            >
              &#9662;
            </span>
          </summary>
          <div className="space-y-2 pt-1.5 max-h-44 overflow-y-auto shelf-scroll pr-0.5">
            {snapshots.map((snap) => (
              <div
                key={snap.snapshotId}
                className="flex items-center justify-between gap-2.5 rounded-xl bg-black/10 border border-[var(--hairline)] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                    {formatSnapshotLabel(snap.reason)}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {new Date(snap.createdAt).toLocaleDateString()}{" "}
                    {new Date(snap.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}{" "}
                    &middot; {snap.payload.playlists.length} playlists
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestoreSnapshot(snap)}
                  disabled={busy}
                  className="shrink-0 min-h-[44px] px-3 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
