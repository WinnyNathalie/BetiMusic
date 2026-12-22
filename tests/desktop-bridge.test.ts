import { describe, expect, it } from "vitest";
import {
  isAllowedDesktopCommand,
  normalizeDesktopMonitors,
  isValidDesktopBridgeOrigin,
  sanitizeDesktopConfigPatch,
} from "@/types/bridge";

describe("Phase 4 Windows Desktop WebView2 Bridge Contract (FR-12..FR-16)", () => {
  it("maps WPF monitor fields and uses the primary display for missing targets", () => {
    const screens = [
      { id: "right", width: 1536, height: 960, label: "Display 1", isPrimary: false, dpiPercent: 125 },
      { id: "left", width: 1920, height: 1080, label: "Display 2", isPrimary: true, dpiPercent: 100 },
    ];
    const result = normalizeDesktopMonitors(screens, "");
    expect(result.targetMonitorId).toBe("left");
    expect(result.monitors[0]).toMatchObject({ name: "Display 1", primary: false, dpiScale: 1.25 });
    expect(normalizeDesktopMonitors(screens, "removed").targetMonitorId).toBe("left");
    expect(normalizeDesktopMonitors(result.monitors, "right").targetMonitorId).toBe("right");
    expect(normalizeDesktopMonitors([], "removed").targetMonitorId).toBe("");
  });

  it("validates allowed WebView2 origins and rejects untrusted third-party origins", () => {
    expect(
      isValidDesktopBridgeOrigin("https://beti-music.vercel.app/", "beti-music.vercel.app")
    ).toBe(true);
    expect(
      isValidDesktopBridgeOrigin("http://localhost:3000", "beti-music.vercel.app")
    ).toBe(true);
    expect(
      isValidDesktopBridgeOrigin("http://127.0.0.1:3000/home", "beti-music.vercel.app")
    ).toBe(true);
    expect(
      isValidDesktopBridgeOrigin("https://evil.example.com", "beti-music.vercel.app")
    ).toBe(false);
    expect(
      isValidDesktopBridgeOrigin("javascript:alert(1)", "beti-music.vercel.app")
    ).toBe(false);
  });

  it("enforces command action allowlist across native Island, Global Hotkeys, and Power lifecycle", () => {
    expect(isAllowedDesktopCommand({ type: "togglePlay" })).toBe(true);
    expect(isAllowedDesktopCommand({ type: "volumeUp" })).toBe(true);
    expect(isAllowedDesktopCommand({ type: "powerSuspend" })).toBe(true);
    expect(isAllowedDesktopCommand({ type: "powerResume" })).toBe(true);
    expect(isAllowedDesktopCommand({ type: "arbitraryEval" })).toBe(false);
    expect(isAllowedDesktopCommand(null)).toBe(false);
  });

  it("sanitizes DesktopConfigPatch bounds (opacity 0.5..1.0, valid presets, monitor modes)", () => {
    const valid = sanitizeDesktopConfigPatch({
      miniPreset: "lyrics_widget",
      opacity: 0.2, // should clamp to 0.5
      sizeScale: "large",
      clickThrough: true,
      monitorMode: "follow_active",
    });
    expect(valid).toEqual({
      miniPreset: "lyrics_widget",
      opacity: 0.5,
      sizeScale: "large",
      clickThrough: true,
      monitorMode: "follow_active",
    });

    const invalidOnly = sanitizeDesktopConfigPatch({
      miniPreset: "hacked_preset",
      monitorMode: "invalid_mode",
    });
    expect(invalidOnly).toBeNull();
  });
});
