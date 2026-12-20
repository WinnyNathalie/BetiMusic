import type { QueueItem } from "@/data/schemas/v2";
import type { DriveTrack } from "@/types/music";

let queueSeq = 0;

export function makeQueueItemId(trackId: string): string {
  queueSeq += 1;
  return `qi_${trackId.slice(0, 10)}_${Date.now().toString(36)}_${queueSeq}`;
}

export function createQueueItems(tracks: DriveTrack[]): QueueItem[] {
  return tracks.map((t) => ({
    queueItemId: makeQueueItemId(t.id),
    trackId: t.id,
  }));
}

export function insertTrackNextInQueue(
  queue: QueueItem[],
  currentQueueItemId: string | null,
  trackId: string
): { queue: QueueItem[]; inserted: QueueItem } {
  const inserted: QueueItem = {
    queueItemId: makeQueueItemId(trackId),
    trackId,
    addedManually: true,
  };
  const curIdx = currentQueueItemId
    ? queue.findIndex((q) => q.queueItemId === currentQueueItemId)
    : -1;
  const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
  return {
    queue: [...queue.slice(0, insertAt), inserted, ...queue.slice(insertAt)],
    inserted,
  };
}

export function reorderQueueItems(
  queue: QueueItem[],
  fromIdx: number,
  toIdx: number
): QueueItem[] {
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= queue.length ||
    toIdx >= queue.length ||
    fromIdx === toIdx
  ) {
    return queue;
  }
  const next = [...queue];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function removeQueueItemById(
  queue: QueueItem[],
  queueItemId: string,
  currentQueueItemId: string | null
): QueueItem[] {
  if (queue.length <= 1 || queueItemId === currentQueueItemId) {
    return queue;
  }
  return queue.filter((q) => q.queueItemId !== queueItemId);
}

export function resolveQueueTracks(
  items: QueueItem[],
  catalogById: ReadonlyMap<string, DriveTrack>
): { resolved: { item: QueueItem; track: DriveTrack }[]; missingIds: string[] } {
  const resolved: { item: QueueItem; track: DriveTrack }[] = [];
  const missingIds: string[] = [];

  for (const item of items) {
    const track = catalogById.get(item.trackId);
    if (track) {
      resolved.push({ item, track });
    } else {
      missingIds.push(item.trackId);
    }
  }

  return { resolved, missingIds };
}
