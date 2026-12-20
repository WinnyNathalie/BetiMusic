import type { ListeningEvent } from "@/data/schemas/v2";
import type { DriveTrack, ListeningStats } from "@/types/music";

export type AnalyticsPeriodKey =
  | "today"
  | "7d"
  | "month"
  | "year"
  | "all"
  | "custom";

export interface AnalyticsFilter {
  period: AnalyticsPeriodKey;
  customStartIso?: string; // YYYY-MM-DD
  customEndIso?: string; // YYYY-MM-DD
  nowMs?: number;
}

export interface RankedMetric {
  id: string;
  label: string;
  sublabel?: string;
  plays: number;
  listenedMs: number;
}

export interface TrendBucket {
  key: string;
  label: string;
  listenedMin: number;
  plays: number;
}

export interface AnalyticsSummary {
  period: AnalyticsPeriodKey;
  totalListenedMs: number;
  previousPeriodListenedMs: number | null;
  qualifyingPlays: number;
  completedPlays: number;
  skippedPlays: number;
  completionRatePct: number;
  skipRatePct: number;
  uniqueTracks: number;
  uniqueArtists: number;
  averageSessionMs: number;
  topTracks: RankedMetric[];
  topArtists: RankedMetric[];
  trend: TrendBucket[];
  filteredEvents: ListeningEvent[];
  legacyNotice: string | null;
}

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getPeriodWindow(filter: AnalyticsFilter): {
  startMs: number | null;
  endMs: number;
  prevStartMs: number | null;
  prevEndMs: number | null;
} {
  const nowMs = filter.nowMs ?? Date.now();
  const todayStart = startOfLocalDay(nowMs);
  const DAY = 24 * 60 * 60 * 1000;

  switch (filter.period) {
    case "today":
      return {
        startMs: todayStart,
        endMs: nowMs,
        prevStartMs: todayStart - DAY,
        prevEndMs: todayStart - 1,
      };
    case "7d": {
      const start = todayStart - 6 * DAY;
      return {
        startMs: start,
        endMs: nowMs,
        prevStartMs: start - 7 * DAY,
        prevEndMs: start - 1,
      };
    }
    case "month": {
      const d = new Date(nowMs);
      const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      const prevStart = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
      return {
        startMs: start,
        endMs: nowMs,
        prevStartMs: prevStart,
        prevEndMs: start - 1,
      };
    }
    case "year": {
      const d = new Date(nowMs);
      const start = new Date(d.getFullYear(), 0, 1).getTime();
      const prevStart = new Date(d.getFullYear() - 1, 0, 1).getTime();
      return {
        startMs: start,
        endMs: nowMs,
        prevStartMs: prevStart,
        prevEndMs: start - 1,
      };
    }
    case "custom": {
      const s = filter.customStartIso
        ? new Date(`${filter.customStartIso}T00:00:00`).getTime()
        : null;
      const e = filter.customEndIso
        ? new Date(`${filter.customEndIso}T23:59:59.999`).getTime()
        : nowMs;
      return {
        startMs: s && Number.isFinite(s) ? s : null,
        endMs: Number.isFinite(e) ? e : nowMs,
        prevStartMs: null,
        prevEndMs: null,
      };
    }
    default:
      return {
        startMs: null,
        endMs: nowMs,
        prevStartMs: null,
        prevEndMs: null,
      };
  }
}

function localDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Pure Listening Analytics Engine (FR-21).
 * - Deduplicates events by eventId across sync.
 * - Aggregates strictly from verified playback events (never fabricates timestamps for legacy totals).
 */
export function computeListeningAnalytics(params: {
  events: ListeningEvent[];
  tracks: DriveTrack[];
  filter: AnalyticsFilter;
  legacyStats?: ListeningStats | null;
}): AnalyticsSummary {
  const trackMap = new Map(params.tracks.map((t) => [t.id, t]));
  const window = getPeriodWindow(params.filter);

  // Deduplicate by eventId
  const uniqueMap = new Map<string, ListeningEvent>();
  for (const ev of params.events) {
    if (!uniqueMap.has(ev.eventId)) uniqueMap.set(ev.eventId, ev);
  }
  const allUnique = Array.from(uniqueMap.values());

  const filteredEvents: ListeningEvent[] = [];
  let prevPeriodMs = 0;

  for (const ev of allUnique) {
    const ts = Date.parse(ev.endedAt);
    if (!Number.isFinite(ts)) continue;
    const inMain =
      (window.startMs === null || ts >= window.startMs) && ts <= window.endMs;
    if (inMain) {
      filteredEvents.push(ev);
    } else if (
      window.prevStartMs !== null &&
      window.prevEndMs !== null &&
      ts >= window.prevStartMs &&
      ts <= window.prevEndMs
    ) {
      prevPeriodMs += Math.max(0, ev.listenedMs);
    }
  }

  let totalListenedMs = 0;
  let qualifyingPlays = 0;
  let completedPlays = 0;
  let skippedPlays = 0;

  const trackAgg = new Map<string, RankedMetric>();
  const artistAgg = new Map<string, RankedMetric>();
  const dayBuckets = new Map<string, { listenedMs: number; plays: number }>();

  // Session grouping: consecutive events within 30 minutes belong to the same session
  const sortedEvents = [...filteredEvents].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)
  );
  const sessionDurations: number[] = [];
  let curSessionMs = 0;
  let lastSessionEnd = 0;

  for (const ev of sortedEvents) {
    const listened = Math.max(0, ev.listenedMs);
    totalListenedMs += listened;

    const startTs = Date.parse(ev.startedAt) || Date.parse(ev.endedAt) || 0;
    const endTs = Date.parse(ev.endedAt) || startTs;
    if (lastSessionEnd > 0 && startTs - lastSessionEnd > 30 * 60 * 1000) {
      if (curSessionMs > 0) sessionDurations.push(curSessionMs);
      curSessionMs = listened;
    } else {
      curSessionMs += listened;
    }
    lastSessionEnd = Math.max(lastSessionEnd, endTs);

    if (ev.qualifyingPlay) qualifyingPlays += 1;
    if (ev.completed) completedPlays += 1;
    if (ev.result === "skipped") skippedPlays += 1;

    const tr = trackMap.get(ev.trackId);
    const title = tr?.title || ev.trackTitleSnapshot || "Deleted Track";
    const artist = tr?.artist || ev.trackArtistSnapshot || "Unknown Artist";

    const tRec = trackAgg.get(ev.trackId) ?? {
      id: ev.trackId,
      label: title,
      sublabel: artist,
      plays: 0,
      listenedMs: 0,
    };
    tRec.listenedMs += listened;
    if (ev.qualifyingPlay) tRec.plays += 1;
    trackAgg.set(ev.trackId, tRec);

    const artistKey = artist.trim().toLowerCase();
    const aRec = artistAgg.get(artistKey) ?? {
      id: artistKey,
      label: artist,
      plays: 0,
      listenedMs: 0,
    };
    aRec.listenedMs += listened;
    if (ev.qualifyingPlay) aRec.plays += 1;
    artistAgg.set(artistKey, aRec);

    const dayKey = localDateKey(endTs);
    const bucket = dayBuckets.get(dayKey) ?? { listenedMs: 0, plays: 0 };
    bucket.listenedMs += listened;
    if (ev.qualifyingPlay) bucket.plays += 1;
    dayBuckets.set(dayKey, bucket);
  }
  if (curSessionMs > 0) sessionDurations.push(curSessionMs);

  const attemptCount = filteredEvents.length;
  const completionRatePct =
    attemptCount > 0 ? Math.round((completedPlays / attemptCount) * 100) : 0;
  const skipRatePct =
    attemptCount > 0 ? Math.round((skippedPlays / attemptCount) * 100) : 0;
  const averageSessionMs =
    sessionDurations.length > 0
      ? Math.round(
          sessionDurations.reduce((a, b) => a + b, 0) / sessionDurations.length
        )
      : 0;

  const topTracks = Array.from(trackAgg.values())
    .sort((a, b) => b.plays - a.plays || b.listenedMs - a.listenedMs)
    .slice(0, 10);

  const topArtists = Array.from(artistAgg.values())
    .sort((a, b) => b.plays - a.plays || b.listenedMs - a.listenedMs)
    .slice(0, 8);

  const trend: TrendBucket[] = Array.from(dayBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([key, val]) => ({
      key,
      label: key.slice(5),
      listenedMin: Math.round(val.listenedMs / 60_000),
      plays: val.plays,
    }));

  let legacyNotice: string | null = null;
  if (
    params.legacyStats &&
    (params.legacyStats.totalListenSec > 0 ||
      Object.keys(params.legacyStats.playCounts).length > 0)
  ) {
    const legacyMin = Math.round(params.legacyStats.totalListenSec / 60);
    const legacyPlays = Object.values(params.legacyStats.playCounts).reduce(
      (a, b) => a + b,
      0
    );
    legacyNotice = `Pre-v2 legacy totals (${legacyPlays} plays, ${legacyMin} min) are kept separately because timestamps were not recorded before v2.`;
  }

  return {
    period: params.filter.period,
    totalListenedMs,
    previousPeriodListenedMs:
      window.prevStartMs !== null ? prevPeriodMs : null,
    qualifyingPlays,
    completedPlays,
    skippedPlays,
    completionRatePct,
    skipRatePct,
    uniqueTracks: trackAgg.size,
    uniqueArtists: artistAgg.size,
    averageSessionMs,
    topTracks,
    topArtists,
    trend,
    filteredEvents: sortedEvents,
    legacyNotice,
  };
}

function escapeCsvCell(value: string | number | boolean): string {
  let str = String(value ?? "");
  // Prevent CSV formula injection when opened in Excel
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAnalyticsEventsToCsv(
  events: ListeningEvent[],
  tracks: DriveTrack[]
): string {
  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const header = [
    "event_id",
    "started_at",
    "ended_at",
    "track_id",
    "title",
    "artist",
    "listened_sec",
    "qualifying_play",
    "completed",
    "result",
    "source_context",
  ];
  const rows = [header.join(",")];
  for (const ev of events) {
    const tr = trackMap.get(ev.trackId);
    rows.push(
      [
        ev.eventId,
        ev.startedAt,
        ev.endedAt,
        ev.trackId,
        tr?.title || ev.trackTitleSnapshot || "",
        tr?.artist || ev.trackArtistSnapshot || "",
        (ev.listenedMs / 1000).toFixed(1),
        ev.qualifyingPlay,
        ev.completed,
        ev.result,
        ev.sourceContext,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return rows.join("\r\n");
}
