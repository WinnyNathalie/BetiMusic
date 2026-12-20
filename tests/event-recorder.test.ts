import { describe, expect, it } from "vitest";
import {
  isQualifyingPlay,
  PlaybackEventRecorder,
} from "@/features/insights/eventRecorder";

describe("Listening Event Recorder (FR-21)", () => {
  it("counts real listening time while excluding pauses, buffering, and seek jumps", () => {
    const recorder = new PlaybackEventRecorder("dev_test");
    let now = 1_700_000_000_000;

    recorder.startAttempt(
      { id: "song-1", title: "Ambang Pintu", artist: "Bernadya", durationSec: 180 },
      "all",
      now
    );

    // Play for 60s (1s steps)
    recorder.setPlaying(true, 0, now);
    for (let s = 1; s <= 60; s += 1) {
      now += 1000;
      recorder.onProgress(s, now);
    }

    // Pause for 30s -> must NOT count toward listening time
    recorder.setPlaying(false, 60, now);
    now += 30_000;

    // Seek forward by 40s to 100s -> must NOT count toward listening time
    recorder.onSeek(100, now);
    recorder.setPlaying(true, 100, now);

    // Buffering for 10s -> must NOT count
    recorder.setBuffering(true, 100, now);
    now += 10_000;
    recorder.setBuffering(false, 100, now);

    // Play another 60s (100s -> 160s)
    for (let s = 101; s <= 160; s += 1) {
      now += 1000;
      recorder.onProgress(s, now);
    }

    const evt = recorder.finalize("skipped", now);
    expect(evt).not.toBeNull();
    // Expect ~120s listened (not 160s or 200s!)
    expect(evt!.listenedMs).toBeGreaterThanOrEqual(119_000);
    expect(evt!.listenedMs).toBeLessThanOrEqual(121_000);
    expect(evt!.qualifyingPlay).toBe(true);
    expect(evt!.completed).toBe(false);
    expect(evt!.result).toBe("skipped");
  });

  it("applies the 50% qualifying threshold for short tracks (<60s) and >=90% completion", () => {
    expect(isQualifyingPlay(29_000, 180_000)).toBe(false);
    expect(isQualifyingPlay(30_000, 180_000)).toBe(true);

    // 40-second track qualifies at 20s (50%)
    expect(isQualifyingPlay(19_000, 40_000)).toBe(false);
    expect(isQualifyingPlay(20_000, 40_000)).toBe(true);

    const recorder = new PlaybackEventRecorder("dev_test");
    let now = 1_700_000_000_000;
    recorder.startAttempt(
      { id: "short-1", title: "Interlude", artist: "Artist", durationSec: 40 },
      "all",
      now
    );
    recorder.setPlaying(true, 0, now);
    for (let s = 1; s <= 37; s += 1) {
      now += 1000;
      recorder.onProgress(s, now);
    }
    const evt = recorder.finalize("completed", now);
    expect(evt?.qualifyingPlay).toBe(true);
    expect(evt?.completed).toBe(true);
    expect(evt?.result).toBe("completed");
  });
});
