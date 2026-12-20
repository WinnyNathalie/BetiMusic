"use client";

import React, { useState } from "react";
import type { DownloadManagerSnapshot } from "@/features/downloads/downloadManager";
import { formatTrackTitle } from "@/lib/trackDisplay";
import type { DriveTrack } from "@/types/music";
import { PlayIcon } from "../Icons";

interface DownloadsViewProps {
  snapshot: DownloadManagerSnapshot;
  tracks: DriveTrack[];
  cleanTitles: boolean;
  offlineOnly: boolean;
  offlineSupported: boolean;
  onToggleOfflineOnly: () => void;
  onToggleAutoFavorites: () => void;
  onChangeSoftLimitMb: (mb: number) => void;
  onPlayTrack: (track: DriveTrack) => void;
  onCancelTrack: (trackId: string) => void;
  onRetryTrack: (trackId: string) => void;
  onRemoveTrack: (trackId: string) => void;
  onClearAll: () => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function DownloadsView({
  snapshot,
  tracks,
  cleanTitles,
  offlineOnly,
  offlineSupported,
  onToggleOfflineOnly,
  onToggleAutoFavorites,
  onChangeSoftLimitMb,
  onPlayTrack,
  onCancelTrack,
  onRetryTrack,
  onRemoveTrack,
  onClearAll,
}: DownloadsViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const activeJobs = snapshot.jobs.filter(
    (j) => j.status === "downloading" || j.status === "queued"
  );
  const failedJobs = snapshot.jobs.filter(
    (j) => j.status === "failed" || j.status === "canceled"
  );
  const completedJobs = snapshot.jobs.filter((j) => j.status === "completed");
  const staleSet = new Set(snapshot.staleTrackIds);

  const limitBytes = snapshot.storage.softLimitMb * 1024 * 1024;
  const pct = Math.min(
    100,
    limitBytes > 0
      ? Math.round((snapshot.storage.offlineAudioBytes / limitBytes) * 100)
      : 0
  );

  if (!offlineSupported) {
    return (
      <section className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-6 text-center space-y-2">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          Offline Storage Unavailable
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          This browser context does not expose the Cache API required for local
          offline audio downloads.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-label="Offline Downloads"
      className="space-y-4 pb-6"
    >
      {/* Storage & Controls Summary */}
      <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Offline Storage
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {formatBytes(snapshot.storage.offlineAudioBytes)} used of{" "}
              {snapshot.storage.softLimitMb} MB soft limit
              {snapshot.storage.quotaBytes
                ? ` · Browser quota ${formatBytes(snapshot.storage.quotaBytes)}`
                : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
              <span>Limit:</span>
              <select
                value={snapshot.storage.softLimitMb}
                onChange={(e) => onChangeSoftLimitMb(Number(e.target.value))}
                className="rounded-lg bg-[var(--surface-panel)] border border-[var(--hairline)] px-2 py-1 text-xs text-[var(--text-primary)]"
              >
                <option value={250}>250 MB</option>
                <option value={500}>500 MB</option>
                <option value={1000}>1 GB</option>
                <option value={2000}>2 GB</option>
                <option value={5000}>5 GB</option>
              </select>
            </label>
          </div>
        </div>

        <div className="h-2 rounded-full bg-black/20 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              snapshot.storage.overSoftLimit
                ? "bg-rose-400"
                : "bg-[var(--nav-active-bg)]"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={offlineOnly}
              onClick={onToggleOfflineOnly}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                offlineOnly
                  ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                  : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              Offline Only: {offlineOnly ? "On" : "Off"}
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={snapshot.autoDownloadFavorites}
              onClick={onToggleAutoFavorites}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                snapshot.autoDownloadFavorites
                  ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                  : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              Auto-download Favorites:{" "}
              {snapshot.autoDownloadFavorites ? "On" : "Off"}
            </button>
          </div>

          {completedJobs.length > 0 && (
            <div className="flex items-center gap-1.5">
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="min-h-[34px] px-3 rounded-xl bg-rose-500/85 text-white text-xs font-bold"
                  >
                    Confirm Clear Local Copies
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[34px] px-2.5 rounded-xl subtle-btn text-xs text-[var(--text-secondary)]"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="min-h-[34px] px-3 rounded-xl subtle-btn text-xs font-semibold text-rose-300"
                >
                  Clear All Local Downloads
                </button>
              )}
            </div>
          )}
        </div>
        <p className="text-[11px] text-[var(--text-secondary)]">
          Removing or clearing downloads only deletes local copies on this
          device and never deletes files from Google Drive.
        </p>
      </div>

      {/* Active Queue */}
      {activeJobs.length > 0 && (
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Active Queue ({activeJobs.length})
          </h3>
          <div className="space-y-2">
            {activeJobs.map((job) => {
              const track = trackById.get(job.trackId);
              const progressPct =
                job.bytesTotal && job.bytesTotal > 0
                  ? Math.min(
                      100,
                      Math.round((job.bytesDownloaded / job.bytesTotal) * 100)
                    )
                  : null;
              return (
                <div
                  key={job.id}
                  className="rounded-xl bg-[var(--surface-panel)] border border-[var(--hairline)] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {track
                          ? formatTrackTitle(track.title, cleanTitles)
                          : job.trackId}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {job.status === "downloading"
                          ? progressPct !== null
                            ? `Downloading ${progressPct}% (${formatBytes(
                                job.bytesDownloaded
                              )} / ${formatBytes(job.bytesTotal || 0)})`
                            : `Downloading ${formatBytes(job.bytesDownloaded)}...`
                          : "Queued"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCancelTrack(job.trackId)}
                      className="min-h-[30px] px-2.5 rounded-lg subtle-btn text-[11px] font-semibold text-[var(--text-secondary)]"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="h-1.5 rounded-full bg-black/20 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-[var(--nav-active-bg)] transition-all ${
                        job.status === "queued" ? "w-1/6 opacity-40" : ""
                      }`}
                      style={
                        progressPct !== null
                          ? { width: `${progressPct}%` }
                          : undefined
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Failed / Canceled Jobs */}
      {failedJobs.length > 0 && (
        <div className="rounded-2xl border border-rose-400/25 bg-[var(--surface-subtle)] p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-rose-300">
            Interrupted / Failed ({failedJobs.length})
          </h3>
          <div className="space-y-2">
            {failedJobs.map((job) => {
              const track = trackById.get(job.trackId);
              return (
                <div
                  key={job.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-panel)] border border-[var(--hairline)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {track
                        ? formatTrackTitle(track.title, cleanTitles)
                        : job.trackId}
                    </p>
                    <p className="text-[11px] text-rose-300 truncate">
                      {job.error || "Download canceled"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRetryTrack(job.trackId)}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-[11px] font-bold"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveTrack(job.trackId)}
                      className="min-h-[30px] px-2 rounded-lg subtle-btn text-[11px] text-[var(--text-secondary)]"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Completed Offline Tracks */}
      <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Saved Offline ({completedJobs.length})
          </h3>
        </div>
        {completedJobs.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)] py-4 text-center">
            No tracks saved offline yet. Click the download icon on any track or
            use Download Playlist to save songs for offline playback.
          </p>
        ) : (
          <div className="divide-y divide-[var(--hairline)]">
            {completedJobs.map((job) => {
              const track = trackById.get(job.trackId);
              const isStale = staleSet.has(job.trackId);
              return (
                <div
                  key={job.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {track && (
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track)}
                        aria-label={`Play ${track.title}`}
                        className="w-8 h-8 rounded-full bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] inline-flex items-center justify-center shrink-0"
                      >
                        <PlayIcon size={11} />
                      </button>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                        {track
                          ? formatTrackTitle(track.title, cleanTitles)
                          : job.trackId}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] truncate">
                        {track ? track.artist : "Cached track"} ·{" "}
                        {formatBytes(job.bytesDownloaded)}
                        {isStale && (
                          <span className="ml-1.5 text-amber-300 font-semibold">
                            · Updated on Drive
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isStale && (
                      <button
                        type="button"
                        onClick={() => onRetryTrack(job.trackId)}
                        className="min-h-[30px] px-2.5 rounded-lg bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-[11px] font-bold"
                      >
                        Refresh
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveTrack(job.trackId)}
                      className="min-h-[30px] px-2.5 rounded-lg subtle-btn text-[11px] font-semibold text-[var(--text-secondary)] hover:text-rose-300"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
