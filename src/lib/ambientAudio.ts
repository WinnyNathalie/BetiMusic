import type { AmbientMode } from "@/types/music";

class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeSources: AudioScheduledSourceNode[] = [];
  private rainBuffer: AudioBuffer | null = null;
  private wavesBuffer: AudioBuffer | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | null = null;
  private mode: AmbientMode = "off";
  private volume = 0.25;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private stopCurrentNodes(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.activeSources = [];
    this.activeNodes = [];
  }

  private createPinkNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    }
    return buffer;
  }

  private createBrownNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 2.1;
      }
    }
    return buffer;
  }

  public setMode(nextMode: AmbientMode, nextVolume?: number): void {
    if (typeof nextVolume === "number") {
      this.volume = Math.min(0.7, Math.max(0.02, nextVolume));
    }

    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

    if (nextMode === "off") {
      this.mode = "off";
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(0, now + 0.18);
        this.stopTimer = setTimeout(() => {
          this.stopTimer = null;
          if (this.mode === "off") {
            this.stopCurrentNodes();
          }
        }, 200);
      } else {
        this.stopCurrentNodes();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.mode = nextMode;
    this.stopCurrentNodes();

    const now = ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(0, now);

    if (nextMode === "rain") {
      if (!this.rainBuffer) {
        this.rainBuffer = this.createPinkNoiseBuffer(ctx, 4);
      }
      const source = ctx.createBufferSource();
      source.buffer = this.rainBuffer;
      source.loop = true;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.setValueAtTime(1450, now);

      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.setValueAtTime(180, now);

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(this.masterGain);
      source.start(now);

      this.activeSources.push(source);
      this.activeNodes.push(highpass, lowpass);
    } else if (nextMode === "waves") {
      if (!this.wavesBuffer) {
        this.wavesBuffer = this.createBrownNoiseBuffer(ctx, 6);
      }
      const source = ctx.createBufferSource();
      source.buffer = this.wavesBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(420, now);
      filter.Q.setValueAtTime(0.7, now);

      const swellGain = ctx.createGain();
      swellGain.gain.setValueAtTime(0.62, now);

      // Slow ocean swell LFO (~9 second wave cycle)
      const lfo = ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.setValueAtTime(0.11, now);

      const freqDepth = ctx.createGain();
      freqDepth.gain.setValueAtTime(210, now);

      const ampDepth = ctx.createGain();
      ampDepth.gain.setValueAtTime(0.28, now);

      lfo.connect(freqDepth);
      freqDepth.connect(filter.frequency);
      lfo.connect(ampDepth);
      ampDepth.connect(swellGain.gain);

      source.connect(filter);
      filter.connect(swellGain);
      swellGain.connect(this.masterGain);

      source.start(now);
      lfo.start(now);

      this.activeSources.push(source, lfo);
      this.activeNodes.push(filter, swellGain, freqDepth, ampDepth);
    }

    this.masterGain.gain.linearRampToValueAtTime(this.volume, now + 0.35);
  }

  public setVolume(nextVolume: number): void {
    this.volume = Math.min(0.7, Math.max(0.02, nextVolume));
    if (this.mode !== "off" && this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(this.volume, now + 0.1);
    }
  }

  public dispose(): void {
    this.mode = "off";
    this.stopCurrentNodes();
    this.rainBuffer = null;
    this.wavesBuffer = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }
}

export const ambientEngine = new AmbientAudioEngine();
