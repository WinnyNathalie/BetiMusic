import type { EqPresetKey } from "@/types/music";

interface EqBandGains {
  low: number;
  mid: number;
  high: number;
}

export const EQ_PRESET_SPECS: Record<
  EqPresetKey,
  { label: string; description: string; gains: EqBandGains }
> = {
  normal: {
    label: "Normal",
    description: "Balanced flat response",
    gains: { low: 0, mid: 0, high: 0 },
  },
  bass: {
    label: "Bass Boost",
    description: "Warmer low-end punch",
    gains: { low: 5.5, mid: -0.5, high: 1.0 },
  },
  vocal: {
    label: "Vocal & Acoustic",
    description: "Clear voice and guitar presence",
    gains: { low: -1.5, mid: 4.0, high: 2.0 },
  },
  latenight: {
    label: "Late Night",
    description: "Softened highs and gentle lows",
    gains: { low: -2.5, mid: 1.5, high: -3.5 },
  },
};

class BetiAudioEngine {
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private attachedEl: HTMLAudioElement | null = null;
  private lowFilter: BiquadFilterNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private highFilter: BiquadFilterNode | null = null;
  private fadeGain: GainNode | null = null;
  private currentPreset: EqPresetKey = "normal";

  attach(audioEl: HTMLAudioElement): boolean {
    if (typeof window === "undefined") return false;
    if (this.attachedEl === audioEl && this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return true;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return false;

      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audioEl);

      const low = ctx.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 110;

      const mid = ctx.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1400;
      mid.Q.value = 1.0;

      const high = ctx.createBiquadFilter();
      high.type = "highshelf";
      high.frequency.value = 7500;

      const fadeGain = ctx.createGain();
      fadeGain.gain.value = 1;

      source.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(fadeGain);
      fadeGain.connect(ctx.destination);

      this.ctx = ctx;
      this.source = source;
      this.attachedEl = audioEl;
      this.lowFilter = low;
      this.midFilter = mid;
      this.highFilter = high;
      this.fadeGain = fadeGain;

      this.setPreset(this.currentPreset);
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  setPreset(preset: EqPresetKey) {
    this.currentPreset = preset;
    if (!this.ctx || !this.lowFilter || !this.midFilter || !this.highFilter) {
      return;
    }
    const { low, mid, high } = EQ_PRESET_SPECS[preset].gains;
    const now = this.ctx.currentTime;
    this.lowFilter.gain.setTargetAtTime(low, now, 0.08);
    this.midFilter.gain.setTargetAtTime(mid, now, 0.08);
    this.highFilter.gain.setTargetAtTime(high, now, 0.08);
  }

  fadeTo(targetGain: number, durationSec: number) {
    if (!this.ctx || !this.fadeGain) return;
    const clamped = Math.max(0.001, Math.min(1, targetGain));
    const now = this.ctx.currentTime;
    try {
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setValueAtTime(
        Math.max(0.001, this.fadeGain.gain.value),
        now
      );
      this.fadeGain.gain.linearRampToValueAtTime(
        clamped,
        now + Math.max(0.05, durationSec)
      );
    } catch {
      this.fadeGain.gain.value = clamped;
    }
  }

  fadeInFrom(startGain: number, durationSec: number) {
    if (!this.ctx || !this.fadeGain) return;
    const now = this.ctx.currentTime;
    try {
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setValueAtTime(Math.max(0.02, startGain), now);
      this.fadeGain.gain.linearRampToValueAtTime(1, now + Math.max(0.1, durationSec));
    } catch {
      this.fadeGain.gain.value = 1;
    }
  }

  resetGain() {
    if (!this.ctx || !this.fadeGain) return;
    const now = this.ctx.currentTime;
    try {
      this.fadeGain.gain.cancelScheduledValues(now);
      this.fadeGain.gain.setValueAtTime(1, now);
    } catch {
      this.fadeGain.gain.value = 1;
    }
  }
}

export const audioEngine = new BetiAudioEngine();
