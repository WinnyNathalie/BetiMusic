const NOISE_TAG_RE =
  /\s*[\(\[]\s*(?:official(?:\s+(?:music|lyric|lyrics|audio|video|visualizer|mv|m\/v|hd|4k|full))*\s*(?:video|audio|lyric|lyrics|visualizer|mv|m\/v)?|music\s+video|lyric\s+video|lyrics\s+video|lyrics|audio|full\s+audio|visualizer|mv|m\/v|hd|hq|4k|explicit|clean\s+version|radio\s+edit)\s*[\)\]]/gi;

const TRAILING_NOISE_RE =
  /\s*(?:\||-|–|—)\s*(?:official(?:\s+(?:music|lyric|lyrics|audio|video|visualizer|mv))*\s*(?:video|audio|lyric|lyrics|visualizer|mv)?|music\s+video|lyric\s+video|lyrics\s+video|official\s+audio)\s*$/i;

/**
 * Strips common YouTube/upload noise tags like "(Official Video)" or "[Official Lyric Video]"
 * for display while preserving meaningful tags like "(Acoustic)", "(Live)", or "(feat. ...)".
 */
export function cleanTrackTitle(rawTitle: string): string {
  if (!rawTitle) return rawTitle;
  let cleaned = rawTitle.replace(NOISE_TAG_RE, "");
  cleaned = cleaned.replace(TRAILING_NOISE_RE, "");
  cleaned = cleaned.replace(/\s{2,}/g, " ").trim();
  return cleaned || rawTitle;
}

export function formatTrackTitle(rawTitle: string, cleanEnabled: boolean): string {
  return cleanEnabled ? cleanTrackTitle(rawTitle) : rawTitle;
}
