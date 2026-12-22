import { discardSource } from "@/lib/offlineCache";
import type { DriveTrack } from "@/types/music";

export type PlaybackLifecycleState =
  | "idle"
  | "loading"
  | "playing"
  | "paused"
  | "preparingNext"
  | "transitioning"
  | "buffering"
  | "error";

export interface PreparedTrackDeck {
  trackId: string;
  src: string;
  isBlobUrl: boolean;
  ready: boolean;
}

/**
 * Bounded single-track next-up preloader for Gapless Playback (FR-03).
 * Keeps at most ONE secondary audio element warm, invalidates cleanly whenever
 * the queue/next track changes, and always revokes blob URLs on release.
 */
export class GaplessPreloader {
  private audioEl: HTMLAudioElement | null = null;
  private prepared: PreparedTrackDeck | null = null;
  private prepSeq = 0;
  private attempted: string | null = null;

  private ensureAudioEl(): HTMLAudioElement | null {
    if (typeof window === "undefined" || typeof Audio === "undefined") {
      return null;
    }
    if (!this.audioEl) {
      const el = new Audio();
      el.preload = "auto";
      this.audioEl = el;
    }
    return this.audioEl;
  }

  getPreparedTrackId(): string | null {
    return this.prepared?.trackId ?? this.attempted;
  }

  getPreloadedTrackId(): string | null {
    return this.getPreparedTrackId();
  }

  isTrackReady(trackId: string): boolean {
    if (!this.prepared || this.prepared.trackId !== trackId) return false;
    return Boolean(
      this.prepared.ready || (this.audioEl && this.audioEl.readyState >= 3)
    );
  }

  async preload(
    track: DriveTrack,
    resolveSrc: (track: DriveTrack) => Promise<string>
  ): Promise<void> {
    if (this.getPreparedTrackId() === track.id) return;

    this.clear();
    this.attempted = track.id;
    const seq = this.prepSeq;

    const el = this.ensureAudioEl();
    if (!el) return;

    try {
      const src = await resolveSrc(track);
      if (!src) return;
      const isBlobUrl = src.startsWith("blob:");
      if (seq !== this.prepSeq) {
        discardSource(src);
        return;
      }

      const deck: PreparedTrackDeck = {
        trackId: track.id,
        src,
        isBlobUrl,
        ready: false,
      };
      this.prepared = deck;

      const onReady = () => {
        if (this.prepared === deck) deck.ready = true;
      };
      el.addEventListener("canplaythrough", onReady, { once: true });
      el.addEventListener("canplay", onReady, { once: true });
      el.src = src;
      el.load();
    } catch {
      if (seq === this.prepSeq) {
        this.clear();
      }
    }
  }

  /**
   * Consumes the preloaded source URL if it matches the requested track ID,
   * transferring blob URL ownership to the caller.
   */
  consumeIfMatches(trackId: string): string | null {
    if (!this.prepared || this.prepared.trackId !== trackId) {
      return null;
    }
    const { src } = this.prepared;
    this.attempted = null;
    this.prepared = null;
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute("src");
      this.audioEl.load();
    }
    return src;
  }

  clear(): void {
    this.attempted = null;
    this.prepSeq += 1;
    if (this.prepared?.isBlobUrl) {
      try {
        URL.revokeObjectURL(this.prepared.src);
      } catch {
        // Ignore already-revoked object URLs
      }
    }
    this.prepared = null;
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.removeAttribute("src");
        this.audioEl.load();
      } catch {
        // Ignore disposal errors
      }
    }
  }
}
