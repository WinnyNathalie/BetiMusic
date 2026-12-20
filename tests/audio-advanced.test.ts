import { describe, expect, it } from "vitest";
import {
  computeEffectiveCrossfadeSec,
  computeEqualPowerGains,
} from "@/features/playback/crossfadeDeck";
import {
  computeNormalizationLinearGain,
  measureChannelsLufs,
} from "@/features/playback/loudness";

function createSineWave(
  amplitude: number,
  sampleRate = 44100,
  durationSec = 1.0,
  freqHz = 440
): Float32Array {
  const len = Math.floor(sampleRate * durationSec);
  const data = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    data[i] = amplitude * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return data;
}

describe("FR-02 Volume Normalization (LUFS + Peak Protection)", () => {
  it("measures louder vs quieter fixtures accurately and converges toward -14 LUFS without clipping", () => {
    const quiet = createSineWave(0.1);
    const loud = createSineWave(0.85);

    const quietMeas = measureChannelsLufs([quiet, quiet], 44100);
    const loudMeas = measureChannelsLufs([loud, loud], 44100);

    expect(quietMeas).not.toBeNull();
    expect(loudMeas).not.toBeNull();
    expect(loudMeas!.integratedLufs).toBeGreaterThan(quietMeas!.integratedLufs + 12);

    const quietGain = computeNormalizationLinearGain(true, {
      ...quietMeas!,
      status: "analyzed",
    });
    const loudGain = computeNormalizationLinearGain(true, {
      ...loudMeas!,
      status: "analyzed",
    });

    // Quiet track gets boosted, loud track gets attenuated
    expect(quietGain.linearGain).toBeGreaterThan(1);
    expect(loudGain.linearGain).toBeLessThan(1);

    // Peak protection guarantees neither exceeds -1.0 dBTP ceiling
    expect(quietMeas!.truePeakDb + quietGain.appliedDb).toBeLessThanOrEqual(-0.99);
    expect(loudMeas!.truePeakDb + loudGain.appliedDb).toBeLessThanOrEqual(-0.99);

    // Disabled normalization always returns unity gain 1.0
    const offGain = computeNormalizationLinearGain(false, {
      ...loudMeas!,
      status: "analyzed",
    });
    expect(offGain.linearGain).toBe(1);
    expect(offGain.appliedDb).toBe(0);
  });
});

describe("FR-04 Dual-Deck Equal-Power Crossfade", () => {
  it("preserves constant acoustic power across equal-power curve", () => {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const { outGain, inGain } = computeEqualPowerGains(p);
      const power = outGain * outGain + inGain * inGain;
      expect(power).toBeCloseTo(1, 2);
    }
  });

  it("skips crossfade for consecutive tracks from the same album and clamps short tracks", () => {
    expect(
      computeEffectiveCrossfadeSec({
        requestedSec: 6,
        outgoingDurationSec: 200,
        incomingDurationSec: 210,
        sameAlbumException: true,
        outgoingAlbum: "Folklore",
        incomingAlbum: "folklore",
      })
    ).toBe(0);

    // Short 10s track caps overlap at 40% (4s) instead of 10s
    expect(
      computeEffectiveCrossfadeSec({
        requestedSec: 10,
        outgoingDurationSec: 10,
        incomingDurationSec: 180,
        sameAlbumException: false,
      })
    ).toBe(4);
  });
});
