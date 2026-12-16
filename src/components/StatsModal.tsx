"use client";

import React, { useEffect, useMemo } from "react";
import type { DriveTrack, ListeningStats } from "@/types/music";
import { formatTrackTitle } from "@/lib/trackDisplay";

interface StatsModalProps {
  open: boolean;
  stats: ListeningStats;
  tracks: DriveTrack[];
  cleanTitles: boolean;
  onClose: () => void;
  onPlayTrack: (track: DriveTrack) => void;
  onSelectArtist: (artist: string) => void;
  onOpenSmartList: (listKey: "recent" | "most") => void;
  onResetStats: () => void;
}

function formatDurationHuman(totalSec: number): string {
  const mins = Math.floor(totalSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function StatsModal({
  open,
  stats,
  tracks,
  cleanTitles,
  onClose,
  onPlayTrack,
  onSelectArtist,
  onOpenSmartList,
  onResetStats,
}: StatsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const summary = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    let totalPlays = 0;
    const topTracks: { track: DriveTrack; count: number }[] = [];
    const artistCounts = new Map<string, number>();

    for (const [id, count] of Object.entries(stats.playCounts)) {
      if (!count || count <= 0) continue;
      totalPlays += count;
      const tr = byId.get(id);
      if (tr) {
        topTracks.push({ track: tr, count });
        artistCounts.set(tr.artist, (artistCounts.get(tr.artist) || 0) + count);
      }
    }

    topTracks.sort((a, b) => b.count - a.count);
    const topArtists = Array.from(artistCounts.entries())
      .map(([artist, count]) => ({ artist, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      totalPlays,
      uniquePlayed: topTracks.length,
      topTracks: topTracks.slice(0, 5),
      topArtists,
    };
  }, [stats, tracks]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stats-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-3xl p-6 w-full max-w-lg max-h-[86dvh] overflow-y-auto shelf-scroll space-y-5">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <div>
            <h2
              id="stats-modal-title"
              className="heading-tight text-lg font-bold text-[var(--text-primary)]"
            >
              Your Listening Wrapped
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Personal listening history stored on this device
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close listening stats"
            className="min-h-[36px] min-w-[36px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3 text-center">
            <span className="block text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
              {formatDurationHuman(stats.totalListenSec)}
            </span>
            <span className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
              Listen Time
            </span>
          </div>
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3 text-center">
            <span className="block text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
              {summary.totalPlays}
            </span>
            <span className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
              Total Plays
            </span>
          </div>
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3 text-center">
            <span className="block text-lg font-extrabold text-[var(--text-primary)] tabular-nums">
              {summary.uniquePlayed}
            </span>
            <span className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
              Songs Heard
            </span>
          </div>
        </div>

        {/* Quick Jump to Smart Lists */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              onOpenSmartList("recent");
              onClose();
            }}
            className="min-h-[40px] px-3 rounded-xl subtle-btn text-xs font-bold text-[var(--text-primary)]"
          >
            Open Recently Played ({stats.recentIds.length})
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenSmartList("most");
              onClose();
            }}
            className="min-h-[40px] px-3 rounded-xl subtle-btn text-xs font-bold text-[var(--text-primary)]"
          >
            Open Most Played ({summary.uniquePlayed})
          </button>
        </div>

        {/* Top Tracks */}
        <div className="space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Top Songs
          </h3>
          {summary.topTracks.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-3">
              Play a few tracks and your favorites will appear here.
            </p>
          ) : (
            <ul className="space-y-1.5" role="list">
              {summary.topTracks.map(({ track, count }, i) => (
                <li key={track.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onPlayTrack(track);
                      onClose();
                    }}
                    className="w-full px-3 py-2 rounded-xl subtle-btn flex items-center justify-between gap-2 text-left"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="text-xs font-extrabold text-[var(--text-secondary)] w-4 tabular-nums">
                        {i + 1}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-[var(--text-primary)] truncate">
                          {formatTrackTitle(track.title, cleanTitles)}
                        </span>
                        <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                          {track.artist}
                        </span>
                      </span>
                    </span>
                    <span className="text-[11px] font-bold text-[var(--text-secondary)] tabular-nums shrink-0">
                      {count}x
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Top Artists */}
        {summary.topArtists.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Top Artists
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {summary.topArtists.map(({ artist, count }) => (
                <button
                  key={artist}
                  type="button"
                  onClick={() => {
                    onSelectArtist(artist);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded-full subtle-btn text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
                >
                  <span>{artist}</span>
                  <span className="text-[10.5px] opacity-70 tabular-nums">
                    {count}x
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Footer Reset */}
        {summary.totalPlays > 0 && (
          <div className="pt-3 border-t border-[var(--hairline)] flex justify-end">
            <button
              type="button"
              onClick={onResetStats}
              className="min-h-[34px] px-3 rounded-xl subtle-btn text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Reset Listening History
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
