import { describe, expect, it } from "vitest";
import {
  createIdleFocusSession,
  evaluateFocusTick,
  extendFocusSession,
  getDefaultFocusProfiles,
  getFocusDisplayMs,
  skipFocusBreak,
  startFocusSession,
  togglePauseFocusSession,
} from "@/features/focus/focusEngine";

describe("FR-17 & FR-18 Focus Mode 2.0 & Profiles", () => {
  it("provides all 5 default focus profiles", () => {
    const defaults = getDefaultFocusProfiles();
    expect(defaults.map((p) => p.name)).toEqual([
      "Deep Work",
      "Coding",
      "Reading",
      "Relax",
      "Sleep",
    ]);
  });

  it("maintains accurate deadline-based countdown across sleep/minimize and handles Pomodoro breaks", () => {
    const t0 = 1_700_000_000_000;
    const base = createIdleFocusSession({
      ...getDefaultFocusProfiles()[1], // Coding 25m / 5m break
      focusMinutes: 25,
      breakMinutes: 5,
      timerMode: "pomodoro",
    });

    const running = startFocusSession(base, t0);
    // Simulate 10 minutes passing while minimized/throttled (single jump, no 1s interval ticks)
    const after10m = t0 + 10 * 60_000;
    expect(getFocusDisplayMs(running, after10m)).toBe(15 * 60_000);

    // Pause for 4 minutes, resume, verify remaining time did not drain during pause
    const paused = togglePauseFocusSession(running, after10m);
    const resumed = togglePauseFocusSession(paused, after10m + 4 * 60_000);
    expect(getFocusDisplayMs(resumed, after10m + 4 * 60_000)).toBe(15 * 60_000);

    // Extend by 5 minutes -> 20 minutes left
    const extended = extendFocusSession(resumed, 5, after10m + 4 * 60_000);
    expect(getFocusDisplayMs(extended, after10m + 4 * 60_000)).toBe(20 * 60_000);

    // Advance past deadline -> transitions cleanly to short_break and triggers end action
    const endTick = evaluateFocusTick(extended, after10m + 25 * 60_000);
    expect(endTick.phaseEnded).toBe(true);
    expect(endTick.triggerEndAction).toBe(true);
    expect(endTick.nextState.phase).toBe("short_break");

    // Skip break -> advances to Cycle 2 focus
    const nextFocus = skipFocusBreak(endTick.nextState, after10m + 25 * 60_000);
    expect(nextFocus.phase).toBe("focus");
    expect(nextFocus.cycleNumber).toBe(2);
  });
});
