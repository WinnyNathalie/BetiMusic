export type MiniPlayerPresetKey =
  | "minimal_pill"
  | "control_bar"
  | "album_card"
  | "lyrics_widget";

export type IslandSizeScale = "compact" | "normal" | "large";

export type MonitorPlacementMode = "primary" | "specific" | "follow_active";

export interface DesktopMonitorInfo {
  id: string;
  name: string;
  primary: boolean;
  width: number;
  height: number;
  dpiScale: number;
}

// Older WPF builds use label/isPrimary/dpiPercent instead of the web fields.
type MonitorPayload = Pick<DesktopMonitorInfo, "id" | "width" | "height"> &
  Partial<DesktopMonitorInfo> & { label?: string; isPrimary?: boolean; dpiPercent?: number };

export function normalizeDesktopMonitors(monitors: MonitorPayload[], targetId: string) {
  const displays = monitors.map((m, i) => {
    const scale = m.dpiScale ?? (m.dpiPercent ?? 100) / 100;
    return {
      id: m.id, width: m.width, height: m.height,
      name: m.name || m.label || `Display ${i + 1}`,
      primary: m.primary ?? m.isPrimary ?? false,
      dpiScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    };
  });
  const target = displays.find(m => m.id === targetId) ??
    displays.find(m => m.primary) ?? displays[0];
  return { monitors: displays, targetMonitorId: target?.id ?? "" };
}

export interface DesktopHotkeyStatus {
  action: string;
  label?: string;
  shortcut: string;
  registered: boolean;
  conflict: boolean;
}

const ALLOWED_DESKTOP_COMMANDS: ReadonlySet<string> = new Set([
  "togglePlay",
  "next",
  "prev",
  "seek",
  "setVolume",
  "volumeUp",
  "volumeDown",
  "toggleShuffle",
  "toggleRepeat",
  "toggleFavorite",
  "setAmbientMode",
  "setAmbientVolume",
  "setSleepTimer",
  "toggleOffline",
  "selectQueueTrack",
  "powerSuspend",
  "powerResume",
]);

export function isValidDesktopBridgeOrigin(
  sourceUrl: string | null | undefined,
  allowedHost: string
): boolean {
  if (!sourceUrl || !allowedHost) return false;
  try {
    const parsed = new URL(sourceUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    const expected = allowedHost.trim().toLowerCase();
    return (
      host === expected ||
      host === "localhost" ||
      host === "127.0.0.1"
    );
  } catch {
    return false;
  }
}

export function isAllowedDesktopCommand(
  cmd: unknown
): cmd is { type: string; payload?: unknown } {
  if (!cmd || typeof cmd !== "object" || Array.isArray(cmd)) return false;
  const type = (cmd as { type?: unknown }).type;
  return typeof type === "string" && ALLOWED_DESKTOP_COMMANDS.has(type);
}

export function sanitizeDesktopConfigPatch(
  raw: unknown
): DesktopConfigPatch | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: DesktopConfigPatch = {};

  if (
    r.miniPreset === "minimal_pill" ||
    r.miniPreset === "control_bar" ||
    r.miniPreset === "album_card" ||
    r.miniPreset === "lyrics_widget"
  ) {
    out.miniPreset = r.miniPreset;
  }
  if (typeof r.opacity === "number" && Number.isFinite(r.opacity)) {
    out.opacity = Math.max(0.5, Math.min(1, Number(r.opacity.toFixed(2))));
  }
  if (
    r.sizeScale === "compact" ||
    r.sizeScale === "normal" ||
    r.sizeScale === "large"
  ) {
    out.sizeScale = r.sizeScale;
  }
  if (typeof r.alwaysOnTop === "boolean") out.alwaysOnTop = r.alwaysOnTop;
  if (typeof r.autoHideFullscreen === "boolean") {
    out.autoHideFullscreen = r.autoHideFullscreen;
  }
  if (typeof r.clickThrough === "boolean") out.clickThrough = r.clickThrough;
  if (
    r.monitorMode === "primary" ||
    r.monitorMode === "specific" ||
    r.monitorMode === "follow_active"
  ) {
    out.monitorMode = r.monitorMode;
  }
  if (typeof r.targetMonitorId === "string" && r.targetMonitorId.length <= 120) {
    out.targetMonitorId = r.targetMonitorId;
  }
  if (typeof r.hotkeysEnabled === "boolean") {
    out.hotkeysEnabled = r.hotkeysEnabled;
  }
  if (typeof r.startWithWindows === "boolean") {
    out.startWithWindows = r.startWithWindows;
  }

  return Object.keys(out).length > 0 ? out : null;
}

export interface DesktopConfigSnapshot {
  protocolVersion: number;
  miniPreset: MiniPlayerPresetKey;
  opacity: number;
  sizeScale: "compact" | "normal" | "large";
  alwaysOnTop: boolean;
  autoHideFullscreen: boolean;
  clickThrough: boolean;
  monitorMode: MonitorPlacementMode;
  targetMonitorId: string;
  hotkeysEnabled: boolean;
  startWithWindows: boolean;
  monitors: DesktopMonitorInfo[];
  hotkeys: DesktopHotkeyStatus[];
}

export interface DesktopConfigPatch {
  miniPreset?: MiniPlayerPresetKey;
  opacity?: number;
  sizeScale?: "compact" | "normal" | "large";
  alwaysOnTop?: boolean;
  autoHideFullscreen?: boolean;
  clickThrough?: boolean;
  monitorMode?: MonitorPlacementMode;
  targetMonitorId?: string;
  hotkeysEnabled?: boolean;
  startWithWindows?: boolean;
}

export interface BetiDesktopBridge {
  isDesktop?: boolean;
  protocolVersion?: number;
  sendState: (state: Record<string, unknown>) => void;
  onCommand: (
    handler: (cmd: { type: string; payload?: unknown }) => void
  ) => () => void;
  onLyricsRequest?: (
    handler: (req: { reqId: string; queryString: string }) => void
  ) => () => void;
  sendLyricsResponse?: (res: { reqId: string; data: unknown }) => void;
  requestDesktopConfig?: () => void;
  updateDesktopConfig?: (patch: DesktopConfigPatch) => void;
  onDesktopConfig?: (
    handler: (cfg: DesktopConfigSnapshot) => void
  ) => () => void;
}
