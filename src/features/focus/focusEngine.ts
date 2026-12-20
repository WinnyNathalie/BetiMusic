import {
  idbGetAll,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type {
  FocusEndAction,
  FocusProfile,
  FocusTimerMode,
} from "@/data/schemas/v2";

const PROFILES_LS_KEY = "betimusic_focus_profiles_v2";
const SESSION_LS_KEY = "betimusic_focus_session_v2";

export type FocusSessionPhase = "idle" | "focus" | "short_break" | "long_break" | "completed";

export interface FocusSessionState {
  phase: FocusSessionPhase;
  mode: FocusTimerMode;
  profileId: string | null;
  paused: boolean;
  cycleNumber: number;
  cyclesBeforeLongBreak: number;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  endAction: FocusEndAction;
  /** Wall-clock deadline for countdown phases (focus / breaks) */
  deadlineMs: number | null;
  /** Wall-clock start for continuous mode */
  continuousStartMs: number | null;
  /** Frozen remaining/elapsed ms when paused */
  pausedFrozenMs: number;
}

export function getDefaultFocusProfiles(): FocusProfile[] {
  const now = "2026-01-01T00:00:00.000Z";
  return [
    {
      id: "fp_deep_work",
      name: "Deep Work",
      isDefault: true,
      playlistId: null,
      ambientMode: "rain",
      musicVolume: 0.45,
      ambientVolume: 0.25,
      timerMode: "pomodoro",
      focusMinutes: 50,
      breakMinutes: 10,
      endAction: "fade_out",
      revision: 1,
      updatedAt: now,
    },
    {
      id: "fp_coding",
      name: "Coding",
      isDefault: true,
      playlistId: null,
      ambientMode: "off",
      musicVolume: 0.55,
      ambientVolume: 0.15,
      timerMode: "pomodoro",
      focusMinutes: 25,
      breakMinutes: 5,
      endAction: "pause",
      revision: 1,
      updatedAt: now,
    },
    {
      id: "fp_reading",
      name: "Reading",
      isDefault: true,
      playlistId: null,
      ambientMode: "rain",
      musicVolume: 0.3,
      ambientVolume: 0.3,
      timerMode: "custom",
      focusMinutes: 45,
      breakMinutes: 0,
      endAction: "fade_out",
      revision: 1,
      updatedAt: now,
    },
    {
      id: "fp_relax",
      name: "Relax",
      isDefault: true,
      playlistId: null,
      ambientMode: "waves",
      musicVolume: 0.4,
      ambientVolume: 0.35,
      timerMode: "continuous",
      focusMinutes: 30,
      breakMinutes: 0,
      endAction: "continue",
      revision: 1,
      updatedAt: now,
    },
    {
      id: "fp_sleep",
      name: "Sleep",
      isDefault: true,
      playlistId: null,
      ambientMode: "waves",
      musicVolume: 0.25,
      ambientVolume: 0.25,
      timerMode: "custom",
      focusMinutes: 30,
      breakMinutes: 0,
      endAction: "fade_out",
      revision: 1,
      updatedAt: now,
    },
  ];
}

export function createIdleFocusSession(
  profile?: FocusProfile | null
): FocusSessionState {
  return {
    phase: "idle",
    mode: profile?.timerMode ?? "pomodoro",
    profileId: profile?.id ?? null,
    paused: false,
    cycleNumber: 1,
    cyclesBeforeLongBreak: 4,
    focusMinutes: profile?.focusMinutes ?? 25,
    shortBreakMinutes: profile?.breakMinutes ?? 5,
    longBreakMinutes: Math.max(10, (profile?.breakMinutes ?? 5) * 3),
    endAction: profile?.endAction ?? "fade_out",
    deadlineMs: null,
    continuousStartMs: null,
    pausedFrozenMs: 0,
  };
}

export function startFocusSession(
  state: FocusSessionState,
  nowMs: number = Date.now()
): FocusSessionState {
  if (state.mode === "continuous") {
    return {
      ...state,
      phase: "focus",
      paused: false,
      deadlineMs: null,
      continuousStartMs: nowMs,
      pausedFrozenMs: 0,
    };
  }
  const durationMs = Math.max(1, state.focusMinutes) * 60_000;
  return {
    ...state,
    phase: "focus",
    paused: false,
    deadlineMs: nowMs + durationMs,
    continuousStartMs: null,
    pausedFrozenMs: 0,
  };
}

export function getFocusDisplayMs(
  state: FocusSessionState,
  nowMs: number = Date.now()
): number {
  if (state.phase === "idle" || state.phase === "completed") {
    return state.mode === "continuous"
      ? 0
      : Math.max(1, state.focusMinutes) * 60_000;
  }
  if (state.paused) {
    return Math.max(0, state.pausedFrozenMs);
  }
  if (state.mode === "continuous") {
    return Math.max(0, nowMs - (state.continuousStartMs ?? nowMs));
  }
  return Math.max(0, (state.deadlineMs ?? nowMs) - nowMs);
}

export function togglePauseFocusSession(
  state: FocusSessionState,
  nowMs: number = Date.now()
): FocusSessionState {
  if (state.phase === "idle" || state.phase === "completed") return state;
  if (!state.paused) {
    return {
      ...state,
      paused: true,
      pausedFrozenMs: getFocusDisplayMs(state, nowMs),
    };
  }
  if (state.mode === "continuous") {
    return {
      ...state,
      paused: false,
      continuousStartMs: nowMs - state.pausedFrozenMs,
    };
  }
  return {
    ...state,
    paused: false,
    deadlineMs: nowMs + state.pausedFrozenMs,
  };
}

export function extendFocusSession(
  state: FocusSessionState,
  extraMinutes: number,
  nowMs: number = Date.now()
): FocusSessionState {
  if (
    state.phase === "idle" ||
    state.phase === "completed" ||
    state.mode === "continuous"
  ) {
    return state;
  }
  const addMs = Math.max(1, extraMinutes) * 60_000;
  if (state.paused) {
    return {
      ...state,
      pausedFrozenMs: state.pausedFrozenMs + addMs,
    };
  }
  return {
    ...state,
    deadlineMs: Math.max(nowMs, state.deadlineMs ?? nowMs) + addMs,
  };
}

/**
 * Pure deadline evaluator (FR-17): survives browser minimize & laptop sleep without timer drift.
 */
export function evaluateFocusTick(
  state: FocusSessionState,
  nowMs: number = Date.now()
): {
  nextState: FocusSessionState;
  phaseEnded: boolean;
  triggerEndAction: boolean;
} {
  if (
    state.phase === "idle" ||
    state.phase === "completed" ||
    state.paused ||
    state.mode === "continuous" ||
    state.deadlineMs === null
  ) {
    return { nextState: state, phaseEnded: false, triggerEndAction: false };
  }

  if (nowMs < state.deadlineMs) {
    return { nextState: state, phaseEnded: false, triggerEndAction: false };
  }

  // Countdown reached zero!
  if (state.mode === "pomodoro") {
    if (state.phase === "focus") {
      const isLongBreak =
        state.cycleNumber % Math.max(1, state.cyclesBeforeLongBreak) === 0;
      const breakMin = isLongBreak
        ? state.longBreakMinutes
        : state.shortBreakMinutes;
      if (breakMin > 0) {
        return {
          nextState: {
            ...state,
            phase: isLongBreak ? "long_break" : "short_break",
            deadlineMs: nowMs + breakMin * 60_000,
          },
          phaseEnded: true,
          triggerEndAction: true,
        };
      }
    } else {
      // Break ended -> advance to next focus cycle
      return {
        nextState: {
          ...state,
          phase: "focus",
          cycleNumber: state.cycleNumber + 1,
          deadlineMs: nowMs + Math.max(1, state.focusMinutes) * 60_000,
        },
        phaseEnded: true,
        triggerEndAction: false,
      };
    }
  }

  return {
    nextState: {
      ...state,
      phase: "completed",
      paused: false,
      deadlineMs: null,
      pausedFrozenMs: 0,
    },
    phaseEnded: true,
    triggerEndAction: true,
  };
}

export function skipFocusBreak(
  state: FocusSessionState,
  nowMs: number = Date.now()
): FocusSessionState {
  if (state.phase !== "short_break" && state.phase !== "long_break") {
    return state;
  }
  return {
    ...state,
    phase: "focus",
    paused: false,
    cycleNumber: state.cycleNumber + 1,
    deadlineMs: nowMs + Math.max(1, state.focusMinutes) * 60_000,
    pausedFrozenMs: 0,
  };
}

export function saveActiveFocusSession(state: FocusSessionState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SESSION_LS_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function loadActiveFocusSession(): FocusSessionState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(SESSION_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FocusSessionState;
    if (!parsed || typeof parsed.phase !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function loadFocusProfiles(): Promise<FocusProfile[]> {
  let list: FocusProfile[] = [];
  if (isIndexedDbAvailable()) {
    try {
      list = await idbGetAll<FocusProfile>(STORE_NAMES.focusProfiles);
    } catch {
      list = [];
    }
  }
  if (list.length === 0 && typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(PROFILES_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed as FocusProfile[];
      }
    } catch {
      list = [];
    }
  }

  const active = list.filter((p) => !p.deletedAt);
  if (active.length === 0) {
    const defaults = getDefaultFocusProfiles();
    await saveFocusProfiles(defaults);
    return defaults;
  }
  return active;
}

export async function saveFocusProfiles(
  profiles: FocusProfile[]
): Promise<void> {
  if (isIndexedDbAvailable()) {
    try {
      for (const p of profiles) {
        await idbPut(STORE_NAMES.focusProfiles, p);
      }
    } catch {
      // ignore
    }
  }
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(PROFILES_LS_KEY, JSON.stringify(profiles));
    } catch {
      // ignore
    }
  }
}
