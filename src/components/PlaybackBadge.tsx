import type { PlaybackSource } from "@/lib/offlineCache";

const colors = { Offline: "#48bd89", Cached: "#63a9ee", Streaming: "#efa344" };
const descriptions = {
  Offline: "Playing a saved offline copy",
  Cached: "Playing locally cached audio",
  Streaming: "Playing from the cloud stream",
};

export function PlaybackBadge({ source }: { source: PlaybackSource | null }) {
  if (!source) return null;
  return (
    <span
      data-playback-source={source}
      title={descriptions[source]}
      aria-label={descriptions[source]}
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-tight align-middle"
      style={{ backgroundColor: colors[source] + "22", whiteSpace: "nowrap" }}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: colors[source] }} />
      {source}
    </span>
  );
}
