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
  onRestored: (message: string) => void;
}

export function DataBackupSection({ onRestored }: DataBackupSectionProps) {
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
        text: `Exported ${filename} (secrets & audio blobs excluded).`,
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
          text: parsed.error || "Backup file failed validation.",
        });
      }
    } catch {
      setFeedback({
        kind: "error",
        text: "Could not read selected file.",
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
          text: result.error || "Restore failed; previous state preserved.",
        });
      } else {
        const msg = `Restored ${result.restoredPlaylists} playlists & ${result.restoredFavorites} favorites (${restoreMode}). Safety snapshot saved.`;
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
        const msg = `Restored safety snapshot (${result.restoredPlaylists} playlists, ${result.restoredFavorites} favorites).`;
        setFeedback({ kind: "ok", text: msg });
        await refreshSnapshots();
        onRestored(msg);
      } else {
        setFeedback({
          kind: "error",
          text: result.error || "Could not restore snapshot.",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pt-3 border-t border-[var(--hairline)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-xs font-semibold text-[var(--text-secondary)]">
          Data &amp; Backup (v2)
        </span>
        <span className="text-[10.5px] text-[var(--text-secondary)]">
          No PINs or audio files exported
        </span>
      </div>

      <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
        <input
          type="checkbox"
          checked={includeHistory}
          onChange={(e) => setIncludeHistory(e.target.checked)}
          className="rounded border-[var(--hairline)]"
        />
        <span>Include listening history in export</span>
      </label>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleExport}
          disabled={busy}
          className="min-h-[40px] px-3 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold hover:opacity-90 disabled:opacity-50"
        >
          Export Backup JSON
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className="min-h-[40px] px-3 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
        >
          Import / Restore...
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileSelected}
          className="hidden"
          aria-label="Select backup JSON file"
        />
      </div>

      {preview && preview.valid && (
        <div className="rounded-xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--text-primary)]">
              Backup Preview{" "}
              {preview.migratedFromV1 ? "(Migrated from v1)" : "(v2)"}
            </span>
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                setConfirmReplace(false);
              }}
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <span>Playlists: {preview.counts.playlists}</span>
            <span>Favorites: {preview.counts.favorites}</span>
            <span>Metadata edits: {preview.counts.metadataOverrides}</span>
            <span>Focus profiles: {preview.counts.focusProfiles}</span>
            <span>History events: {preview.counts.listeningEvents}</span>
            <span>Smart playlists: {preview.counts.smartPlaylists}</span>
          </div>

          {preview.conflicts.overlappingPlaylistIds > 0 && (
            <p className="text-[11px] text-amber-300">
              {preview.conflicts.overlappingPlaylistIds} existing playlist(s)
              match IDs in this backup.
            </p>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setRestoreMode("merge");
                setConfirmReplace(false);
              }}
              className={`min-h-[34px] rounded-lg text-xs font-semibold ${
                restoreMode === "merge"
                  ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                  : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              Merge
            </button>
            <button
              type="button"
              onClick={() => {
                setRestoreMode("replace");
                setConfirmReplace(false);
              }}
              className={`min-h-[34px] rounded-lg text-xs font-semibold ${
                restoreMode === "replace"
                  ? "bg-rose-500/80 text-white font-bold"
                  : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              Replace
            </button>
          </div>

          {confirmReplace && restoreMode === "replace" && (
            <p className="text-[11px] text-rose-300">
              Replace will overwrite current playlists and favorites after
              creating an automatic safety snapshot. Click again to confirm.
            </p>
          )}

          <button
            type="button"
            onClick={handleApplyRestore}
            disabled={busy}
            className="w-full min-h-[38px] rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold"
          >
            {busy
              ? "Restoring..."
              : confirmReplace && restoreMode === "replace"
              ? "Confirm Replace & Restore"
              : `Apply Restore (${restoreMode})`}
          </button>
        </div>
      )}

      {feedback && (
        <p
          role="status"
          className={`text-xs rounded-xl px-3 py-2 border ${
            feedback.kind === "ok"
              ? "bg-emerald-500/10 border-emerald-400/30 text-emerald-200"
              : "bg-rose-500/10 border-rose-400/30 text-rose-200"
          }`}
        >
          {feedback.text}
        </p>
      )}

      {snapshots.length > 0 && (
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold text-[var(--text-secondary)]">
            Local Safety Snapshots (last {snapshots.length} of 5)
          </span>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
            {snapshots.map((snap) => (
              <div
                key={snap.snapshotId}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                    {snap.reason}
                  </p>
                  <p className="text-[10px] text-[var(--text-secondary)]">
                    {new Date(snap.createdAt).toLocaleString()} ·{" "}
                    {snap.payload.playlists.length} playlists
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestoreSnapshot(snap)}
                  disabled={busy}
                  className="shrink-0 min-h-[30px] px-2.5 rounded-lg subtle-btn text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
