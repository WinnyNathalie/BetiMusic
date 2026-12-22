"use client";

import { PlaybackBadge } from "./PlaybackBadge";
import type { PlaybackSource } from "@/lib/offlineCache";

import React, { useEffect, useState } from "react";
import type { DriveTrack } from "@/types/music";
import { formatTrackTitle } from "@/lib/trackDisplay";

interface QueueModalProps {
  open: boolean;
  queue: DriveTrack[];
  audioSource: PlaybackSource | null;
  currentTrackId: string | null;
  isPlaying: boolean;
  cleanTitles: boolean;
  onClose: () => void;
  onSelectTrack: (track: DriveTrack) => void;
  onReorderQueue: (fromIdx: number, toIdx: number) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onSaveAsPlaylist: () => void;
}

export function QueueModal({
  open,
  queue,
  audioSource,
  currentTrackId,
  isPlaying,
  cleanTitles,
  onClose,
  onSelectTrack,
  onReorderQueue,
  onRemoveFromQueue,
  onSaveAsPlaylist,
}: QueueModalProps) {
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="queue-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-3xl p-5 w-full max-w-lg max-h-[82dvh] flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--hairline)] shrink-0">
          <div className="flex items-baseline gap-2 min-w-0">
            <h2
              id="queue-modal-title"
              className="heading-tight text-lg font-bold text-[var(--text-primary)]"
            >
              Up Next Queue
            </h2>
            <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
              {queue.length} {queue.length === 1 ? "track" : "tracks"}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {queue.length > 0 && (
              <button
                type="button"
                onClick={onSaveAsPlaylist}
                style={{
                  backgroundColor: "var(--nav-active-bg)",
                  color: "var(--nav-active-text)",
                }}
                className="min-h-[34px] px-3 rounded-xl text-xs font-bold hover:opacity-90 transition-opacity"
              >
                Save as Playlist
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close queue"
              className="min-h-[34px] min-w-[34px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
            >
              &times;
            </button>
          </div>
        </div>

        <p className="text-[11px] text-[var(--text-secondary)] -mt-1 shrink-0">
          Drag rows or use arrow buttons to reorder upcoming songs.
        </p>

        {queue.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-secondary)]">
            Queue is empty. Play a track to start a queue.
          </div>
        ) : (
          <ul
            role="list"
            className="flex-1 min-h-0 overflow-y-auto shelf-scroll space-y-1 pr-1"
          >
            {queue.map((item, idx) => {
              const active = currentTrackId === item.id;
              const isDropTarget =
                overIdx === idx && dragIdx !== null && dragIdx !== idx;
              const shownTitle = formatTrackTitle(item.title, cleanTitles);

              return (
                <li
                  key={`${item.id}-${idx}`}
                  draggable
                  onDragStart={(e) => {
                    setDragIdx(idx);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(idx));
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (overIdx !== idx) setOverIdx(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIdx !== null && dragIdx !== idx) {
                      onReorderQueue(dragIdx, idx);
                    }
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
                    isDropTarget
                      ? "border-t-2 border-t-[var(--nav-active-bg)] bg-[var(--surface-hover)]"
                      : active
                      ? "track-row-active border-[var(--row-active-border)]"
                      : "border-transparent hover:bg-[var(--surface-subtle)]"
                  } ${dragIdx === idx ? "opacity-45" : ""}`}
                >
                  <span
                    className="cursor-grab active:cursor-grabbing text-[var(--text-secondary)] opacity-55 hover:opacity-100 select-none text-xs px-0.5 shrink-0"
                    title="Drag to reorder"
                    aria-hidden="true"
                  >
                    &#8942;&#8942;
                  </span>

                  <span className="w-5 text-[11px] font-bold text-[var(--text-secondary)] tabular-nums shrink-0 text-center">
                    {active && isPlaying ? (
                      <span
                        className="inline-flex items-center gap-0.5 eq-playing"
                        aria-label="Playing"
                      >
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                      </span>
                    ) : (
                      String(idx + 1).padStart(2, "0")
                    )}
                  </span>

                  <button
                    type="button"
                    onClick={() => onSelectTrack(item)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <span className="block text-xs font-semibold text-[var(--text-primary)] truncate">
                      {shownTitle}
                    </span>
                    <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                      {active && <PlaybackBadge source={audioSource} />} {item.artist}
                    </span>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorderQueue(idx, idx - 1)}
                      aria-label={`Move ${shownTitle} up`}
                      title="Move up"
                      className="w-7 h-7 rounded-lg text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-25"
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      disabled={idx === queue.length - 1}
                      onClick={() => onReorderQueue(idx, idx + 1)}
                      aria-label={`Move ${shownTitle} down`}
                      title="Move down"
                      className="w-7 h-7 rounded-lg text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-25"
                    >
                      &darr;
                    </button>
                    {!active && queue.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveFromQueue(item.id)}
                        aria-label={`Remove ${shownTitle} from queue`}
                        title="Remove from queue"
                        className="w-7 h-7 rounded-lg text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                      >
                        &times;
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
