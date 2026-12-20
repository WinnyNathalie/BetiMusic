"use client";

import React, { useMemo, useState } from "react";
import type { ListeningEvent } from "@/data/schemas/v2";
import {
  computeListeningAnalytics,
  exportAnalyticsEventsToCsv,
  type AnalyticsPeriodKey,
} from "@/features/insights/analyticsEngine";
import { formatTrackTitle } from "@/lib/trackDisplay";
import type { DriveTrack, ListeningStats } from "@/types/music";

interface InsightsViewProps {
  events: ListeningEvent[];
  tracks: DriveTrack[];
  cleanTitles: boolean;
  legacyStats?: ListeningStats | null;
  onPlayTrack: (track: DriveTrack) => void;
}

function formatDurationMs(ms: number): string {
  const totalMin = Math.round(ms / 60_000);
  if (totalMin < 60) return `${totalMin}m`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return `${hrs}h ${mins}m`;
}

export function InsightsView({
  events,
  tracks,
  cleanTitles,
  legacyStats,
  onPlayTrack,
}: InsightsViewProps) {
  const [period, setPeriod] = useState<AnalyticsPeriodKey>("7d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  const trackById = useMemo(
    () => new Map(tracks.map((t) => [t.id, t])),
    [tracks]
  );

  const summary = useMemo(
    () =>
      computeListeningAnalytics({
        events,
        tracks,
        filter: {
          period,
          customStartIso: customStart || undefined,
          customEndIso: customEnd || undefined,
        },
        legacyStats,
      }),
    [events, tracks, period, customStart, customEnd, legacyStats]
  );

  const handleExportCsv = () => {
    const csv = exportAnalyticsEventsToCsv(summary.filteredEvents, tracks);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `betimusic-insights-${period}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const maxTrendMin = Math.max(
    1,
    ...summary.trend.map((b) => b.listenedMin)
  );

  const deltaPct =
    summary.previousPeriodListenedMs !== null &&
    summary.previousPeriodListenedMs > 0
      ? Math.round(
          ((summary.totalListenedMs - summary.previousPeriodListenedMs) /
            summary.previousPeriodListenedMs) *
            100
        )
      : null;

  return (
    <section aria-label="Listening Insights" className="space-y-4 pb-6">
      {/* Period Selector & Export */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Analytics time period"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { key: "today", label: "Today" },
              { key: "7d", label: "7 Days" },
              { key: "month", label: "This Month" },
              { key: "year", label: "This Year" },
              { key: "all", label: "All Time" },
              { key: "custom", label: "Custom" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={period === opt.key}
              onClick={() => setPeriod(opt.key)}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                period === opt.key
                  ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                  : "subtle-btn text-[var(--text-primary)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={summary.filteredEvents.length === 0}
          className="min-h-[34px] px-3 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40"
        >
          Export CSV
        </button>
      </div>

      {period === "custom" && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
          <label className="flex items-center gap-1.5">
            <span>From:</span>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-lg bg-[var(--surface-panel)] border border-[var(--hairline)] px-2 py-1 text-xs text-[var(--text-primary)]"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span>To:</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-lg bg-[var(--surface-panel)] border border-[var(--hairline)] px-2 py-1 text-xs text-[var(--text-primary)]"
            />
          </label>
        </div>
      )}

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4">
          <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
            Listening Time
          </p>
          <p className="text-xl font-extrabold text-[var(--text-primary)] tabular-nums mt-1">
            {formatDurationMs(summary.totalListenedMs)}
          </p>
          {deltaPct !== null && (
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`} vs previous
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4">
          <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
            Qualifying Plays
          </p>
          <p className="text-xl font-extrabold text-[var(--text-primary)] tabular-nums mt-1">
            {summary.qualifyingPlays}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            Avg session {formatDurationMs(summary.averageSessionMs)}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4">
          <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
            Completion vs Skip
          </p>
          <p className="text-xl font-extrabold text-[var(--text-primary)] tabular-nums mt-1">
            {summary.completionRatePct}%
          </p>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            Skip rate {summary.skipRatePct}%
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4">
          <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
            Variety
          </p>
          <p className="text-xl font-extrabold text-[var(--text-primary)] tabular-nums mt-1">
            {summary.uniqueTracks} tracks
          </p>
          <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            {summary.uniqueArtists} artists
          </p>
        </div>
      </div>

      {/* Listening Trend Bar Chart */}
      <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          Listening Trend (Minutes per Day)
        </h3>
        {summary.trend.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
            No recorded listening events in this period yet. Play a track for at
            least 30 seconds to start tracking accurate insights.
          </p>
        ) : (
          <div className="flex items-end gap-2 h-32 pt-2">
            {summary.trend.map((bucket) => {
              const hPct = Math.max(
                8,
                Math.round((bucket.listenedMin / maxTrendMin) * 100)
              );
              return (
                <div
                  key={bucket.key}
                  className="flex-1 flex flex-col items-center gap-1 min-w-0"
                  title={`${bucket.key}: ${bucket.listenedMin}m (${bucket.plays} plays)`}
                >
                  <span className="text-[10px] tabular-nums text-[var(--text-secondary)]">
                    {bucket.listenedMin}m
                  </span>
                  <div className="w-full max-w-[28px] h-20 flex items-end">
                    <div
                      className="w-full rounded-t-lg bg-[var(--nav-active-bg)] transition-all"
                      style={{ height: `${hPct}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-[var(--text-secondary)] truncate w-full text-center">
                    {bucket.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Top Tracks & Top Artists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Top Tracks
          </h3>
          {summary.topTracks.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-4">
              No tracks recorded for this period.
            </p>
          ) : (
            <div className="divide-y divide-[var(--hairline)]">
              {summary.topTracks.map((item, i) => {
                const tr = trackById.get(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!tr}
                    onClick={() => tr && onPlayTrack(tr)}
                    className="w-full py-2 flex items-center justify-between gap-2 text-left hover:opacity-85 disabled:opacity-60"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-5 text-[11px] font-bold tabular-nums text-[var(--text-secondary)]">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {formatTrackTitle(item.label, cleanTitles)}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          {item.sublabel}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)] shrink-0">
                      {item.plays} plays · {formatDurationMs(item.listenedMs)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Top Artists
          </h3>
          {summary.topArtists.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-4">
              No artists recorded for this period.
            </p>
          ) : (
            <div className="divide-y divide-[var(--hairline)]">
              {summary.topArtists.map((item, i) => (
                <div
                  key={item.id}
                  className="py-2 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 text-[11px] font-bold tabular-nums text-[var(--text-secondary)]">
                      {i + 1}
                    </span>
                    <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {item.label}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold tabular-nums text-[var(--text-secondary)] shrink-0">
                    {item.plays} plays · {formatDurationMs(item.listenedMs)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {summary.legacyNotice && (
        <p className="text-[11px] text-[var(--text-secondary)] px-1">
          {summary.legacyNotice}
        </p>
      )}
    </section>
  );
}
