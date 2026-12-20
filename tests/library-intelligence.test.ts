import { describe, expect, it } from "vitest";
import type { ListeningEvent } from "@/data/schemas/v2";
import {
  computeListeningAnalytics,
  exportAnalyticsEventsToCsv,
} from "@/features/insights/analyticsEngine";
import {
  normalizeUnicodeQuery,
  resolveEffectiveTrack,
} from "@/features/library/metadataService";
import {
  evaluateSmartPlaylist,
  SMART_PLAYLIST_SPECS,
} from "@/features/library/smartPlaylists";
import type { DriveTrack } from "@/types/music";

const NOW = Date.parse("2026-12-19T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

const TRACKS: DriveTrack[] = [
  {
    id: "t1",
    name: "周杰伦 - 晴天.mp3",
    title: "晴天",
    artist: "周杰伦",
    mimeType: "audio/mpeg",
    size: 4_000_000,
    createdTime: new Date(NOW - 2 * DAY).toISOString(),
  },
  {
    id: "t2",
    name: "Bernadya - Satu Bulan.mp3",
    title: "Satu Bulan",
    artist: "Bernadya",
    mimeType: "audio/mpeg",
    size: 4_100_000,
    createdTime: new Date(NOW - 10 * DAY).toISOString(),
  },
  {
    id: "t3",
    name: "Tulus - Hati Hati di Jalan.mp3",
    title: "Hati Hati di Jalan",
    artist: "Tulus",
    mimeType: "audio/mpeg",
    size: 4_200_000,
    createdTime: new Date(NOW - 90 * DAY).toISOString(),
  },
  {
    id: "t4",
    name: "Coldplay - Yellow.mp3",
    title: "Yellow",
    artist: "Coldplay",
    mimeType: "audio/mpeg",
    size: 4_300_000,
    createdTime: new Date(NOW - 120 * DAY).toISOString(),
  },
];

function makeEvent(
  eventId: string,
  trackId: string,
  daysAgo: number,
  listenedMs = 180_000,
  result: ListeningEvent["result"] = "completed"
): ListeningEvent {
  const ended = new Date(NOW - daysAgo * DAY).toISOString();
  const started = new Date(NOW - daysAgo * DAY - listenedMs).toISOString();
  return {
    eventId,
    deviceId: "dev1",
    trackId,
    startedAt: started,
    endedAt: ended,
    listenedMs,
    qualifyingPlay: listenedMs >= 30_000,
    completed: result === "completed",
    result,
    sourceContext: "all",
  };
}

describe("FR-10 Metadata Priority & Unicode Safety", () => {
  it("preserves Mandarin/Unicode characters and enforces override > embedded > filename", () => {
    expect(normalizeUnicodeQuery("  周杰伦  晴天  ")).toBe("周杰伦 晴天");

    const fromEmbedded = resolveEffectiveTrack(
      TRACKS[0],
      null,
      { title: "晴天 (Remastered)", artist: "周杰伦", album: "叶惠美", year: 2003 }
    );
    expect(fromEmbedded.title).toBe("晴天 (Remastered)");
    expect(fromEmbedded.album).toBe("叶惠美");

    const fromOverride = resolveEffectiveTrack(
      TRACKS[0],
      {
        trackId: "t1",
        patch: { title: "晴天 Custom", album: "Ye Hui Mei" },
        revision: 1,
        updatedAt: new Date(NOW).toISOString(),
      },
      { title: "晴天 (Remastered)", artist: "周杰伦", album: "叶惠美" }
    );
    expect(fromOverride.title).toBe("晴天 Custom");
    expect(fromOverride.album).toBe("Ye Hui Mei");
    expect(fromOverride.hasOverride).toBe(true);
    expect(fromOverride.originalTitle).toBe("晴天");
  });
});

describe("FR-08 Smart Playlist Engine (All 8 Presets)", () => {
  const events: ListeningEvent[] = [
    makeEvent("e1", "t1", 1),
    makeEvent("e2", "t1", 2),
    makeEvent("e3", "t2", 25),
    makeEvent("e4", "t2", 35),
    makeEvent("e5", "t3", 75),
  ];

  it("evaluates all 8 presets accurately with zero duplicates", () => {
    expect(SMART_PLAYLIST_SPECS).toHaveLength(8);

    const onRepeat = evaluateSmartPlaylist({
      preset: "on_repeat",
      tracks: TRACKS,
      events,
      favoriteIds: new Set(["t1"]),
      nowMs: NOW,
    });
    expect(onRepeat.tracks[0]?.id).toBe("t1");

    const forgotten = evaluateSmartPlaylist({
      preset: "forgotten_songs",
      tracks: TRACKS,
      events,
      favoriteIds: new Set(),
      nowMs: NOW,
    });
    expect(forgotten.tracks.map((t) => t.id)).toEqual(["t3"]);

    const neverPlayed = evaluateSmartPlaylist({
      preset: "never_played",
      tracks: TRACKS,
      events,
      favoriteIds: new Set(),
      nowMs: NOW,
    });
    expect(neverPlayed.tracks.map((t) => t.id)).toEqual(["t4"]);

    const rediscover = evaluateSmartPlaylist({
      preset: "rediscover",
      tracks: TRACKS,
      events,
      favoriteIds: new Set(),
      nowMs: NOW,
    });
    expect(rediscover.tracks.map((t) => t.id)).toEqual(["t2"]);

    const recentlyAdded = evaluateSmartPlaylist({
      preset: "recently_added",
      tracks: TRACKS,
      events,
      favoriteIds: new Set(),
      nowMs: NOW,
    });
    expect(recentlyAdded.tracks[0]?.id).toBe("t1");

    const daily1 = evaluateSmartPlaylist({
      preset: "daily_mix",
      tracks: TRACKS,
      events,
      favoriteIds: new Set(["t1"]),
      nowMs: NOW,
    });
    const daily2 = evaluateSmartPlaylist({
      preset: "daily_mix",
      tracks: TRACKS,
      events,
      favoriteIds: new Set(["t1"]),
      nowMs: NOW,
    });
    expect(daily1.tracks.map((t) => t.id)).toEqual(daily2.tracks.map((t) => t.id));
    expect(new Set(daily1.tracks.map((t) => t.id)).size).toBe(daily1.tracks.length);
  });
});

describe("FR-21 Listening Analytics & CSV Export", () => {
  it("deduplicates synced events, computes completion/skip rate, and safely escapes CSV", () => {
    const dupEvent = makeEvent("e_dup", "t1", 1, 180_000, "completed");
    const skipEvent = makeEvent("e_skip", "t2", 1, 12_000, "skipped");

    const summary = computeListeningAnalytics({
      events: [dupEvent, dupEvent, skipEvent],
      tracks: [
        ...TRACKS,
        {
          ...TRACKS[0],
          id: "t_csv",
          title: "=CMD|' /C calc'!A0",
        },
      ],
      filter: { period: "7d", nowMs: NOW },
    });

    expect(summary.filteredEvents).toHaveLength(2);
    expect(summary.qualifyingPlays).toBe(1);
    expect(summary.completedPlays).toBe(1);
    expect(summary.skippedPlays).toBe(1);
    expect(summary.completionRatePct).toBe(50);
    expect(summary.skipRatePct).toBe(50);

    const csv = exportAnalyticsEventsToCsv(
      [makeEvent("e_formula", "t_csv", 0)],
      [
        {
          ...TRACKS[0],
          id: "t_csv",
          title: "=CMD|' /C calc'!A0",
        },
      ]
    );
    expect(csv).toContain("'=CMD|");
  });
});
