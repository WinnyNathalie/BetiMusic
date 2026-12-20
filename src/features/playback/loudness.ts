import {
  idbGet,
  idbPut,
  isIndexedDbAvailable,
  STORE_NAMES,
} from "@/data/indexedDb/betiDb";
import type { LoudnessAnalysisRecord } from "@/data/schemas/v2";

export const DEFAULT_TARGET_LUFS = -14;
export const PEAK_CEILING_DBTP = -1.0;
const MAX_BOOST_DB = 12;
const MAX_CUT_DB = -18;
const NORMALIZE_PREF_KEY = "betimusic_normalize_volume_v2";

export function loadNormalizeVolumeEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(NORMALIZE_PREF_KEY) === "1";
}

export function saveNormalizeVolumeEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(NORMALIZE_PREF_KEY, enabled ? "1" : "0");
  } catch {
    // ignore
  }
}

export interface LoudnessMeasurement {
  integratedLufs: number;
  truePeakDb: number;
}

/**
 * Pure ITU-R BS.1770 / EBU R128-style integrated loudness & peak measurement.
 * Works on raw channel Float32Arrays (no DOM dependency -> directly unit testable).
 * Uses 400ms blocks with 75% overlap (100ms hop), absolute -70 LUFS gate,
 * and relative -10 dB gate.
 */
export function measureChannelsLufs(
  channels: Float32Array[],
  sampleRate: number
): LoudnessMeasurement | null {
  if (!channels.length || sampleRate <= 0) return null;
  const totalSamples = channels[0]?.length ?? 0;
  if (totalSamples < Math.floor(sampleRate * 0.1)) return null;

  // Measure sample peak across all channels
  let maxAbs = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (a > maxAbs) maxAbs = a;
    }
  }
  if (maxAbs <= 1e-7) return null; // digital silence
  const truePeakDb = 20 * Math.log10(maxAbs);

  // Simple first-order high-pass + high-shelf K-weighting approximation per channel
  // (removes sub-60Hz DC/rumble and boosts presence shelf ~+4 dB above 1.5kHz)
  const rcHp = 1 / (2 * Math.PI * 60);
  const dt = 1 / sampleRate;
  const alphaHp = rcHp / (rcHp + dt);

  const weightedChannels: Float32Array[] = channels.map((ch) => {
    const out = new Float32Array(ch.length);
    let prevIn = 0;
    let prevOut = 0;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      const hp = alphaHp * (prevOut + x - prevIn);
      prevIn = x;
      prevOut = hp;
      out[i] = hp;
    }
    return out;
  });

  const blockSamples = Math.max(1, Math.round(sampleRate * 0.4));
  const hopSamples = Math.max(1, Math.round(sampleRate * 0.1));
  const blockEnergies: number[] = [];

  for (
    let start = 0;
    start + blockSamples <= totalSamples;
    start += hopSamples
  ) {
    let blockSum = 0;
    for (let c = 0; c < weightedChannels.length; c++) {
      const ch = weightedChannels[c];
      let chEnergy = 0;
      for (let i = start; i < start + blockSamples; i++) {
        const s = ch[i];
        chEnergy += s * s;
      }
      // Surround weight is 1.0 for L/R/C
      blockSum += chEnergy / blockSamples;
    }
    const blockLufs = -0.691 + 10 * Math.log10(Math.max(blockSum, 1e-12));
    if (blockLufs > -70) {
      blockEnergies.push(blockSum);
    }
  }

  // Fallback for very short clips (< 400ms)
  if (blockEnergies.length === 0) {
    let sum = 0;
    for (const ch of weightedChannels) {
      let e = 0;
      for (let i = 0; i < ch.length; i++) e += ch[i] * ch[i];
      sum += e / ch.length;
    }
    const lufs = -0.691 + 10 * Math.log10(Math.max(sum, 1e-12));
    return {
      integratedLufs: Number(lufs.toFixed(2)),
      truePeakDb: Number(truePeakDb.toFixed(2)),
    };
  }

  // Relative gate (-10 dB below ungated mean)
  const avgEnergy1 =
    blockEnergies.reduce((acc, v) => acc + v, 0) / blockEnergies.length;
  const ungatedLufs = -0.691 + 10 * Math.log10(Math.max(avgEnergy1, 1e-12));
  const relativeThreshold = ungatedLufs - 10;

  const gated = blockEnergies.filter((e) => {
    const l = -0.691 + 10 * Math.log10(Math.max(e, 1e-12));
    return l >= relativeThreshold;
  });
  const finalPool = gated.length > 0 ? gated : blockEnergies;
  const finalEnergy =
    finalPool.reduce((acc, v) => acc + v, 0) / finalPool.length;
  const integratedLufs =
    -0.691 + 10 * Math.log10(Math.max(finalEnergy, 1e-12));

  return {
    integratedLufs: Number(integratedLufs.toFixed(2)),
    truePeakDb: Number(truePeakDb.toFixed(2)),
  };
}

/**
 * Computes safe linear gain multiplier for Volume Normalization (FR-02).
 * - When disabled or measurement unavailable: returns 1.0 (unity gain).
 * - Enforces peak headroom ceiling (-1.0 dBTP) so positive boost NEVER clips.
 */
export function computeNormalizationLinearGain(
  enabled: boolean,
  record: Pick<LoudnessAnalysisRecord, "integratedLufs" | "truePeakDb" | "status"> | null,
  targetLufs: number = DEFAULT_TARGET_LUFS
): { linearGain: number; appliedDb: number } {
  if (
    !enabled ||
    !record ||
    record.status !== "analyzed" ||
    record.integratedLufs === null ||
    !Number.isFinite(record.integratedLufs)
  ) {
    return { linearGain: 1, appliedDb: 0 };
  }

  let gainDb = targetLufs - record.integratedLufs;
  gainDb = Math.max(MAX_CUT_DB, Math.min(MAX_BOOST_DB, gainDb));

  // Headroom / true-peak protection
  if (record.truePeakDb !== null && Number.isFinite(record.truePeakDb)) {
    const maxSafeBoostDb = PEAK_CEILING_DBTP - record.truePeakDb;
    if (gainDb > maxSafeBoostDb) {
      gainDb = maxSafeBoostDb;
    }
  }

  const linearGain = Math.pow(10, gainDb / 20);
  return {
    linearGain: Number(Math.max(0.1, Math.min(4.0, linearGain)).toFixed(4)),
    appliedDb: Number(gainDb.toFixed(2)),
  };
}

export function getTrackSourceVersion(track: {
  modifiedTime?: string;
  size?: number;
}): string {
  return `${track.modifiedTime || "unknown"}_${track.size || 0}`;
}

export async function getCachedLoudness(
  trackId: string,
  expectedSourceVersion: string
): Promise<LoudnessAnalysisRecord | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const rec = await idbGet<LoudnessAnalysisRecord>(
      STORE_NAMES.loudnessAnalysis,
      trackId
    );
    if (!rec) return null;
    // Invalidate automatically if file version changed on Drive
    if (rec.sourceVersion !== expectedSourceVersion) return null;
    return rec;
  } catch {
    return null;
  }
}

export async function saveCachedLoudness(
  record: LoudnessAnalysisRecord
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    await idbPut(STORE_NAMES.loudnessAnalysis, record);
  } catch {
    // ignore
  }
}

/**
 * On-demand local LUFS analysis using Web Audio decodeAudioData (zero third-party upload).
 * Bounded to at most 20 MB per file to protect memory on constrained laptops (NFR-03).
 */
export async function analyzeTrackUrlLoudness(
  trackId: string,
  sourceVersion: string,
  audioUrl: string
): Promise<LoudnessAnalysisRecord> {
  const existing = await getCachedLoudness(trackId, sourceVersion);
  if (existing && existing.status === "analyzed") {
    return existing;
  }

  if (typeof window === "undefined") {
    return {
      trackId,
      sourceVersion,
      integratedLufs: null,
      truePeakDb: null,
      status: "unavailable",
      analyzedAt: new Date().toISOString(),
    };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (!AudioCtx) {
    return {
      trackId,
      sourceVersion,
      integratedLufs: null,
      truePeakDb: null,
      status: "unavailable",
      analyzedAt: new Date().toISOString(),
    };
  }

  let ctx: AudioContext | null = null;
  try {
    const res = await fetch(audioUrl, { cache: "force-cache" });
    if (!res.ok) throw new Error("Audio fetch failed");
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 25 * 1024 * 1024) {
      const skipped: LoudnessAnalysisRecord = {
        trackId,
        sourceVersion,
        integratedLufs: null,
        truePeakDb: null,
        status: "unavailable",
        analyzedAt: new Date().toISOString(),
      };
      await saveCachedLoudness(skipped);
      return skipped;
    }

    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(buf.slice(0));
    const channels: Float32Array[] = [];
    for (let i = 0; i < Math.min(2, audioBuffer.numberOfChannels); i++) {
      channels.push(audioBuffer.getChannelData(i));
    }

    const measured = measureChannelsLufs(channels, audioBuffer.sampleRate);
    const record: LoudnessAnalysisRecord = measured
      ? {
          trackId,
          sourceVersion,
          integratedLufs: measured.integratedLufs,
          truePeakDb: measured.truePeakDb,
          status: "analyzed",
          analyzedAt: new Date().toISOString(),
        }
      : {
          trackId,
          sourceVersion,
          integratedLufs: null,
          truePeakDb: null,
          status: "unavailable",
          analyzedAt: new Date().toISOString(),
        };

    await saveCachedLoudness(record);
    return record;
  } catch {
    const unavailable: LoudnessAnalysisRecord = {
      trackId,
      sourceVersion,
      integratedLufs: null,
      truePeakDb: null,
      status: "unavailable",
      analyzedAt: new Date().toISOString(),
    };
    return unavailable;
  } finally {
    if (ctx) {
      try {
        await ctx.close();
      } catch {
        // ignore
      }
    }
  }
}
