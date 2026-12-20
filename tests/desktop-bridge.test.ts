import { describe, expect, it } from "vitest";
import {
  isAllowedDesktopCommand,
  isValidDesktopBridgeOrigin,
  sanitizeDesktopConfigPatch,
} from "@/types/bridge";

describe("Phase 4 Windows Desktop WebView2 Bridge Contract (FR-12..FR-16)", () => {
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
