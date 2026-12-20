const CROSSFADE_ALBUM_EX_KEY = "betimusic_crossfade_album_ex_v2";

export function loadCrossfadeAlbumException(): boolean {
  if (typeof window === "undefined") return true;
  const raw = localStorage.getItem(CROSSFADE_ALBUM_EX_KEY);
  return raw === null ? true : raw === "1";
}

export function saveCrossfadeAlbumException(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CROSSFADE_ALBUM_EX_KEY, enabled ? "1" : "0");
  } catch {
    // ignore
  }
}

/**
 * Equal-power crossfade curve: cos(t * pi/2) & sin(t * pi/2).
 * Maintains constant acoustic power (outGain^2 + inGain^2 == 1).
 */
export function computeEqualPowerGains(progress01: number): {
  outGain: number;
  inGain: number;
} {
  const t = Math.max(0, Math.min(1, progress01));
  const angle = t * (Math.PI / 2);
  return {
    outGain: Number(Math.cos(angle).toFixed(4)),
    inGain: Number(Math.sin(angle).toFixed(4)),
  };
}

/**
 * Determines safe effective crossfade duration for a specific transition (FR-04).
 * - Clamps to [0, 12] seconds.
 * - Returns 0 when album sequential exception applies to consecutive tracks from the same album.
 * - Caps effective overlap to <= 40% of the shorter track so short tracks never glitch.
 */
export function computeEffectiveCrossfadeSec(params: {
  requestedSec: number;
  outgoingDurationSec: number;
  incomingDurationSec?: number;
  sameAlbumException: boolean;
  outgoingAlbum?: string;
  incomingAlbum?: string;
}): number {
  const req = Math.max(0, Math.min(12, params.requestedSec));
  if (req <= 0) return 0;

  if (
    params.sameAlbumException &&
    params.outgoingAlbum &&
    params.incomingAlbum &&
    params.outgoingAlbum.trim().toLowerCase() ===
      params.incomingAlbum.trim().toLowerCase()
  ) {
    return 0;
  }

  const durations = [params.outgoingDurationSec];
  if (params.incomingDurationSec && params.incomingDurationSec > 0) {
    durations.push(params.incomingDurationSec);
  }
  const minDur = Math.min(...durations.filter((d) => Number.isFinite(d) && d > 0));
  if (!Number.isFinite(minDur) || minDur <= 2) return 0;

  return Number(Math.min(req, minDur * 0.4).toFixed(2));
}

export interface ActiveCrossfadeSession {
  incomingTrackId: string;
  incomingSrc: string;
  isBlobUrl: boolean;
  durationSec: number;
}

/**
 * Dual-Deck Equal-Power Crossfade Controller (FR-04).
 * Runs a real secondary HTMLAudioElement overlapped with the primary deck using
 * equal-power gain ramps, cleanly canceling and releasing all resources on skip,
 * seek, pause, or error so zero ghost audio ever remains.
 */
export class DualDeckCrossfader {
  private secondaryEl: HTMLAudioElement | null = null;
  private rafId: number | null = null;
  private activeSession: ActiveCrossfadeSession | null = null;
  private startedAtMs = 0;

  isActive(): boolean {
    return this.activeSession !== null;
  }

  getIncomingTrackId(): string | null {
    return this.activeSession?.incomingTrackId ?? null;
  }

  getSecondaryElement(): HTMLAudioElement | null {
    return this.secondaryEl;
  }

  async startOverlap(params: {
    primaryEl: HTMLAudioElement;
    incomingTrackId: string;
    incomingSrc: string;
    durationSec: number;
    targetVolume: number;
    playbackRate: number;
    sinkId?: string;
    onComplete: (handoffPositionSec: number, incomingSrc: string) => void;
    onCancel?: () => void;
  }): Promise<boolean> {
    this.cancel();
    if (typeof window === "undefined" || typeof Audio === "undefined") {
      return false;
    }

    const dur = Math.max(0.5, Math.min(12, params.durationSec));
    const el = new Audio();
    el.preload = "auto";
    el.crossOrigin = "anonymous";
    el.playbackRate = params.playbackRate;
    el.volume = 0;
    el.src = params.incomingSrc;

    if (params.sinkId) {
      const sinkCapable = el as HTMLAudioElement & {
        setSinkId?: (id: string) => Promise<void>;
      };
      if (typeof sinkCapable.setSinkId === "function") {
        try {
          await sinkCapable.setSinkId(params.sinkId);
        } catch {
          // ignore and use default
        }
      }
    }

    this.secondaryEl = el;
    this.activeSession = {
      incomingTrackId: params.incomingTrackId,
      incomingSrc: params.incomingSrc,
      isBlobUrl: params.incomingSrc.startsWith("blob:"),
      durationSec: dur,
    };

    try {
      await el.play();
    } catch {
      this.cancel();
      params.onCancel?.();
      return false;
    }

    this.startedAtMs = performance.now();
    const baseVol = Math.max(0, Math.min(1, params.targetVolume));

    const step = () => {
      if (!this.activeSession || !this.secondaryEl) return;
      if (params.primaryEl.paused) {
        // Sync pause across both decks cleanly
        this.secondaryEl.pause();
        this.rafId = requestAnimationFrame(step);
        return;
      } else if (this.secondaryEl.paused) {
        void this.secondaryEl.play().catch(() => {});
      }

      const elapsedSec = (performance.now() - this.startedAtMs) / 1000;
      const progress = Math.min(1, elapsedSec / dur);
      const { outGain, inGain } = computeEqualPowerGains(progress);

      params.primaryEl.volume = Math.max(0, Math.min(1, baseVol * outGain));
      this.secondaryEl.volume = Math.max(0, Math.min(1, baseVol * inGain));

      if (progress >= 1) {
        const handoffTime = this.secondaryEl.currentTime || dur;
        const src = this.activeSession.incomingSrc;
        // Release secondary deck WITHOUT revoking blob URL (ownership passes to primary deck)
        this.secondaryEl.pause();
        this.secondaryEl.removeAttribute("src");
        this.secondaryEl.load();
        this.secondaryEl = null;
        this.activeSession = null;
        this.rafId = null;
        params.primaryEl.volume = baseVol;
        params.onComplete(handoffTime, src);
        return;
      }

      this.rafId = requestAnimationFrame(step);
    };

    this.rafId = requestAnimationFrame(step);
    return true;
  }

  cancel(primaryEl?: HTMLAudioElement | null, restoreVolume?: number): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.activeSession?.isBlobUrl) {
      try {
        URL.revokeObjectURL(this.activeSession.incomingSrc);
      } catch {
        // ignore
      }
    }
    this.activeSession = null;
    if (this.secondaryEl) {
      try {
        this.secondaryEl.pause();
        this.secondaryEl.removeAttribute("src");
        this.secondaryEl.load();
      } catch {
        // ignore
      }
      this.secondaryEl = null;
    }
    if (primaryEl && typeof restoreVolume === "number") {
      primaryEl.volume = Math.max(0, Math.min(1, restoreVolume));
    }
  }
}
