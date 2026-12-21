"use client";

import React, { useMemo, useState } from "react";
import type { ListeningEvent, SmartPlaylistPreset } from "@/data/schemas/v2";
import {
  evaluateSmartPlaylist,
  SMART_PLAYLIST_SPECS,
} from "@/features/library/smartPlaylists";
import { formatTrackTitle } from "@/lib/trackDisplay";
import type { DriveTrack } from "@/types/music";
import { PlayIcon, ShuffleIcon } from "../Icons";
import { ThemedSelect } from "../ui/ThemedSelect";

interface SmartPlaylistsViewProps {
  tracks: DriveTrack[];
  events: ListeningEvent[];
  favoriteIds: string[];
  cleanTitles: boolean;
  currentTrackId: string | null;
  onPlayTracks: (tracks: DriveTrack[], shuffle: boolean) => void;
  onPlaySingleTrack: (track: DriveTrack, queue: DriveTrack[]) => void;
  onSaveAsPlaylist: (name: string, trackIds: string[]) => void;
}

export function SmartPlaylistsView({
  tracks,
  events,
  favoriteIds,
  cleanTitles,
  currentTrackId,
  onPlayTracks,
  onPlaySingleTrack,
  onSaveAsPlaylist,
}: SmartPlaylistsViewProps) {
  const [selectedPreset, setSelectedPreset] =
    useState<SmartPlaylistPreset>("daily_mix");
  const [artistFilter, setArtistFilter] = useState("");
  const [limit, setLimit] = useState(25);
  const [refreshSeed, setRefreshSeed] = useState(0);

  const favSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const cardCounts = useMemo(() => {
    const map = new Map<SmartPlaylistPreset, number>();
    for (const spec of SMART_PLAYLIST_SPECS) {
      const res = evaluateSmartPlaylist({
        preset: spec.preset,
        tracks,
        events,
        favoriteIds: favSet,
        limit: spec.defaultLimit,
      });
      map.set(spec.preset, res.tracks.length);
    }
    return map;
  }, [tracks, events, favSet]);

  const activeSpec =
    SMART_PLAYLIST_SPECS.find((s) => s.preset === selectedPreset) ||
    SMART_PLAYLIST_SPECS[0];

  const evaluation = useMemo(
    () =>
      evaluateSmartPlaylist({
        preset: selectedPreset,
        tracks,
        events,
        favoriteIds: favSet,
        limit,
        artistFilter,
        refreshSeed,
      }),
    [selectedPreset, tracks, events, favSet, limit, artistFilter, refreshSeed]
  );

  return (
    <section aria-label="Smart Playlists" className="space-y-4 pb-6">
      {/* 8 Smart Playlist Preset Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {SMART_PLAYLIST_SPECS.map((spec) => {
          const active = spec.preset === selectedPreset;
          const count = cardCounts.get(spec.preset) ?? 0;
          return (
            <button
              key={spec.preset}
              type="button"
              onClick={() => setSelectedPreset(spec.preset)}
              aria-pressed={active}
              className={`rounded-2xl border p-3 text-left transition-all flex flex-col justify-between min-h-[92px] ${
                active
                  ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] border-transparent shadow-md"
                  : "bg-[var(--surface-subtle)] border-[var(--hairline)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              }`}
            >
              <div>
                <p className="text-xs sm:text-sm font-bold leading-snug">
                  {spec.name}
                </p>
                <p
                  className={`text-[10.5px] mt-0.5 line-clamp-2 ${
                    active ? "opacity-85" : "text-[var(--text-secondary)]"
                  }`}
                >
                  {spec.description}
                </p>
              </div>
              <span
                className={`text-[11px] font-bold tabular-nums mt-2 ${
                  active ? "opacity-90" : "text-[var(--text-secondary)]"
                }`}
              >
                {count} {count === 1 ? "track" : "tracks"}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Smart Playlist Panel */}
      <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {activeSpec.name}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {activeSpec.description} · {evaluation.tracks.length} tracks
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={evaluation.tracks.length === 0}
              onClick={() => onPlayTracks(evaluation.tracks, false)}
              className="min-h-[34px] px-3 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <PlayIcon size={11} />
              <span>Play</span>
            </button>
            <button
              type="button"
              disabled={evaluation.tracks.length === 0}
              onClick={() => onPlayTracks(evaluation.tracks, true)}
              className="min-h-[34px] px-3 rounded-xl subtle-btn text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <ShuffleIcon size={12} />
              <span>Shuffle</span>
            </button>
            <button
              type="button"
              onClick={() => setRefreshSeed((s) => s + 1)}
              className="min-h-[34px] px-3 rounded-xl subtle-btn text-xs font-semibold"
            >
              Refresh Mix
            </button>
            <button
              type="button"
              disabled={evaluation.tracks.length === 0}
              onClick={() =>
                onSaveAsPlaylist(
                  `${activeSpec.name} (${new Date().toLocaleDateString()})`,
                  evaluation.tracks.map((t) => t.id)
                )
              }
              className="min-h-[34px] px-3 rounded-xl subtle-btn text-xs font-semibold disabled:opacity-40"
            >
              Save as Playlist
            </button>
          </div>
        </div>

        {/* Filter & Limit Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="search"
            value={artistFilter}
            onChange={(e) => setArtistFilter(e.target.value)}
            placeholder="Filter by artist..."
            aria-label="Filter smart playlist by artist"
            className="flex-1 min-w-[160px] max-w-xs rounded-xl bg-[var(--surface-panel)] border border-[var(--hairline)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
          />
          <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
            <span>Limit:</span>
            <ThemedSelect
              compact
              ariaLabel="Smart playlist track limit"
              value={String(limit)}
              onChange={(val) => setLimit(Number(val))}
              options={[
                { value: "15", label: "15 tracks" },
                { value: "25", label: "25 tracks" },
                { value: "50", label: "50 tracks" },
                { value: "100", label: "100 tracks" },
              ]}
            />
          </div>
        </div>

        {/* Track List or Clear Empty Explanation */}
        {evaluation.tracks.length === 0 ? (
          <div className="py-8 text-center space-y-1">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              No tracks in {activeSpec.name} yet
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {evaluation.note || activeSpec.emptyHint}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--hairline)]">
            {evaluation.tracks.map((track, idx) => {
              const active = track.id === currentTrackId;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onPlaySingleTrack(track, evaluation.tracks)}
                  className={`w-full py-2 px-2.5 rounded-xl flex items-center gap-3 text-left transition-colors ${
                    active
                      ? "bg-[var(--surface-hover)]"
                      : "hover:bg-[var(--surface-hover)]/60"
                  }`}
                >
                  <span className="w-6 text-[11px] font-bold tabular-nums text-[var(--text-secondary)]">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                      {formatTrackTitle(track.title, cleanTitles)}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate">
                      {track.artist}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
