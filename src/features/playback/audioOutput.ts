const OUTPUT_DEVICE_LS_KEY = "betimusic_audio_output_device_v2";

export interface AudioOutputDeviceInfo {
  deviceId: string;
  label: string;
  isDefault: boolean;
}

type SinkCapableElement = HTMLMediaElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
  sinkId?: string;
};

export function isAudioOutputSelectionSupported(): boolean {
  if (typeof window === "undefined" || typeof HTMLMediaElement === "undefined") {
    return false;
  }
  const hasSetSinkId =
    typeof (HTMLMediaElement.prototype as SinkCapableElement).setSinkId ===
    "function";
  const hasEnumerate =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.enumerateDevices === "function";
  return hasSetSinkId && hasEnumerate;
}

export function loadSavedAudioOutputId(): string {
  if (typeof window === "undefined") return "";
  return localStorage.getItem(OUTPUT_DEVICE_LS_KEY) || "";
}

export function saveAudioOutputId(deviceId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (!deviceId) {
      localStorage.removeItem(OUTPUT_DEVICE_LS_KEY);
    } else {
      localStorage.setItem(OUTPUT_DEVICE_LS_KEY, deviceId);
    }
  } catch {
    // ignore
  }
}

export async function listAudioOutputDevices(): Promise<
  AudioOutputDeviceInfo[]
> {
  if (!isAudioOutputSelectionSupported()) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === "audiooutput");
    let unnamedIndex = 1;
    return outputs
      .filter((d) => d.deviceId && d.deviceId !== "default")
      .map((d) => ({
        deviceId: d.deviceId,
        label: d.label?.trim() || `Audio Output ${unnamedIndex++}`,
        isDefault: d.deviceId === "default",
      }));
  } catch {
    return [];
  }
}

export async function applyAudioOutputToElements(
  elements: Array<HTMLMediaElement | null | undefined>,
  deviceId: string
): Promise<{ ok: boolean; fallbackToDefault: boolean; error?: string }> {
  if (!isAudioOutputSelectionSupported()) {
    return {
      ok: false,
      fallbackToDefault: true,
      error: "Output device switching is not supported in this browser.",
    };
  }

  const sinkId = deviceId || "";
  try {
    for (const el of elements) {
      if (!el) continue;
      const sinkEl = el as SinkCapableElement;
      if (typeof sinkEl.setSinkId === "function") {
        await sinkEl.setSinkId(sinkId);
      }
    }
    return { ok: true, fallbackToDefault: false };
  } catch {
    // Device may have been unplugged or permission revoked -> fall back safely to System Default
    for (const el of elements) {
      if (!el) continue;
      const sinkEl = el as SinkCapableElement;
      if (typeof sinkEl.setSinkId === "function") {
        try {
          await sinkEl.setSinkId("");
        } catch {
          // ignore secondary fallback error
        }
      }
    }
    saveAudioOutputId("");
    return {
      ok: false,
      fallbackToDefault: true,
      error:
        "Selected audio output became unavailable. Restored System Default.",
    };
  }
}

export function subscribeAudioDeviceChanges(callback: () => void): () => void {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.addEventListener !== "function"
  ) {
    return () => {};
  }
  navigator.mediaDevices.addEventListener("devicechange", callback);
  return () => {
    navigator.mediaDevices.removeEventListener("devicechange", callback);
  };
}
