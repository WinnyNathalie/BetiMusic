"use client";

import React, { useEffect, useRef, useState } from "react";
import { JACKET_THEMES, type JacketThemeSpec } from "@/types/music";
import { loadShelfCollapsed, saveShelfCollapsed } from "@/lib/storage";
import { ChevronUpIcon, PlayIcon, ShuffleIcon } from "./Icons";
import { CoastalRelief, VinylDisc } from "./VinylDisc";

export interface ShelfPlaylistItem {
  id: string;
  name: string;
  trackCount: number;
  theme: JacketThemeSpec;
  coverImage?: string;
  isCustom: boolean;
}

interface PlaylistShelfProps {
  items: ShelfPlaylistItem[];
  expandedId: string | null;
  isPlaying: boolean;
  onOpenPlaylist: (id: string) => void;
  onCloseExpanded: () => void;
  onPlayAll: (id: string) => void;
  onShufflePlay: (id: string) => void;
  onEditPlaylist?: (id: string) => void;
  onAddSongs?: (id: string) => void;
}

export function PlaylistShelf({
  items,
  expandedId,
  isPlaying,
  onOpenPlaylist,
  onCloseExpanded,
  onPlayAll,
  onShufflePlay,
  onEditPlaylist,
  onAddSongs,
}: PlaylistShelfProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(loadShelfCollapsed());
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      saveShelfCollapsed(next);
      return next;
    });
  };

  const scrollShelf = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 190, behavior: "smooth" });
  };

  const expandedItem = expandedId
    ? items.find((i) => i.id === expandedId) || items[0]
    : null;

  if (expandedItem) {
    const t = expandedItem.theme || JACKET_THEMES.midnight;

    return (
      <section aria-label="Playlist detail" className="morph-in shrink-0 w-full">
        <div className="relative flex items-center justify-between gap-6 py-1">
          {/* Left: Editorial Vinyl Sleeve + Spinning Disc + Playlist Title & Actions */}
          <div className="flex items-center gap-6 min-w-0">
            {/* Vinyl Sleeve + Disc (with soft color-matched ambient halo) */}
            <div className="relative flex items-center shrink-0">
              <div
                aria-hidden="true"
                style={{ background: t.bg }}
                className="pointer-events-none absolute -inset-3 rounded-full opacity-25 blur-2xl"
              />
              <div
                style={{ background: t.bg, color: expandedItem.coverImage ? "#FFFFFF" : t.text }}
                className="w-[104px] h-[104px] rounded-2xl shadow-[0_18px_32px_-10px_rgba(10,20,32,0.52)] border border-white/25 relative z-10 overflow-hidden flex items-end p-2.5"
              >
                {expandedItem.coverImage ? (
                  <img
                    src={expandedItem.coverImage}
                    alt=""
                    width={120}
                    height={120}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <>
                    <CoastalRelief
                      wave1={t.wave1}
                      wave2={t.wave2}
                      idSuffix={`slv-${expandedItem.id}`}
                    />
                    <span className="relative z-10 text-[9px] font-bold uppercase tracking-wider opacity-90 truncate">
                      {expandedItem.name}
                    </span>
                  </>
                )}
                <div className="jacket-spine" style={{ left: "6px" }} />
                <div className="jacket-sheen" />
              </div>
              <div className="w-[104px] h-[104px] -ml-12 rounded-full relative z-0">
                <VinylDisc
                  labelColor={t.labelColor}
                  spinning={isPlaying}
                  className="vinyl-disc-inline"
                />
              </div>
            </div>

            {/* Playlist Identity & Action Row */}
            <div className="min-w-0 space-y-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--text-secondary)]">
                  {expandedItem.isCustom ? "Playlist" : "Library"} &middot;{" "}
                  {expandedItem.trackCount}{" "}
                  {expandedItem.trackCount === 1 ? "track" : "tracks"}
                </p>
                <h2 className="heading-tight text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] truncate leading-tight mt-0.5">
                  {expandedItem.name}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={expandedItem.trackCount === 0}
                  onClick={() => onPlayAll(expandedItem.id)}
                  className="min-h-[36px] px-4 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold shadow-sm transition-transform active:scale-95 hover:opacity-90 inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <PlayIcon size={12} />
                  <span>Play All</span>
                </button>
                <button
                  type="button"
                  disabled={expandedItem.trackCount === 0}
                  onClick={() => onShufflePlay(expandedItem.id)}
                  className="min-h-[36px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)] transition-transform active:scale-95 inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <ShuffleIcon size={13} />
                  <span>Shuffle</span>
                </button>
                {expandedItem.isCustom && onAddSongs && (
                  <button
                    type="button"
                    onClick={() => onAddSongs(expandedItem.id)}
                    className="min-h-[36px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)] transition-transform active:scale-95"
                  >
                    + Add Songs
                  </button>
                )}
                {expandedItem.isCustom && onEditPlaylist && (
                  <button
                    type="button"
                    onClick={() => onEditPlaylist(expandedItem.id)}
                    className="min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-transform active:scale-95"
                  >
                    Edit
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Quiet Return-to-Shelf Button */}
          <button
            type="button"
            onClick={onCloseExpanded}
            aria-label="Back to playlist shelf"
            className="self-start min-h-[34px] px-3 rounded-full subtle-btn text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0 transition-colors"
          >
            &larr; Shelf
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Playlist shelf" className="shrink-0">
      <div className="flex items-center justify-between mb-1.5">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          aria-controls="playlist-shelf-strip"
          className="min-h-[36px] px-1 -ml-1 rounded-xl flex items-center gap-2 text-left hover:opacity-85 transition-opacity"
        >
          <h2 className="heading-tight text-lg font-bold text-[var(--text-primary)]">
            Playlists
          </h2>
          <span
            className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-[var(--text-secondary)] transition-transform duration-200 ${
              collapsed ? "rotate-180" : "rotate-0"
            }`}
            aria-hidden="true"
          >
            <ChevronUpIcon size={14} />
          </span>
        </button>

        {!collapsed && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollShelf(-1)}
              aria-label="Scroll playlists left"
              className="min-h-[38px] min-w-[38px] rounded-xl subtle-btn text-sm font-bold transition-colors"
            >
              &lt;
            </button>
            <button
              type="button"
              onClick={() => scrollShelf(1)}
              aria-label="Scroll playlists right"
              className="min-h-[38px] min-w-[38px] rounded-xl subtle-btn text-sm font-bold transition-colors"
            >
              &gt;
            </button>
          </div>
        )}
      </div>

      {!collapsed && (
        <div
          id="playlist-shelf-strip"
          ref={scrollRef}
          className="shelf-grid shelf-scroll flex items-stretch gap-4 overflow-x-auto pb-2 pt-1 snap-x snap-mandatory"
        >
        {items.map((pl) => {
          const t = pl.theme;
          return (
            <div key={pl.id} className="jacket-wrap w-[152px] shrink-0 snap-start">
              <VinylDisc labelColor={t.labelColor} />
              <button
                type="button"
                onClick={() => onOpenPlaylist(pl.id)}
                style={{ background: t.bg, color: pl.coverImage ? "#FFFFFF" : t.text }}
                className={`jacket-card aspect-square ${t.dark || pl.coverImage ? "on-dark" : ""} p-3.5 pl-5 flex flex-col justify-between`}
              >
                {pl.coverImage ? (
                  <>
                    <img
                      src={pl.coverImage}
                      alt=""
                      width={480}
                      height={480}
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                    />
                    <div
                      className="absolute inset-0 bg-gradient-to-t from-[#0A131F]/90 via-[#0A131F]/40 to-transparent pointer-events-none"
                      aria-hidden="true"
                    />
                  </>
                ) : (
                  <CoastalRelief
                    wave1={t.wave1}
                    wave2={t.wave2}
                    idSuffix={pl.id}
                  />
                )}
                <div className="jacket-spine" />
                <div className="jacket-sheen" />
                {!pl.coverImage ? (
                  <div className="cover-fan relative z-10" aria-hidden="true">
                    <span
                      className="mini-cover mini-cover-1"
                      style={{ background: t.covers[0] }}
                    />
                    <span
                      className="mini-cover mini-cover-2"
                      style={{ background: t.covers[1] }}
                    />
                    <span
                      className="mini-cover mini-cover-3"
                      style={{ background: t.covers[2] }}
                    />
                  </div>
                ) : (
                  <span className="h-[32px]" aria-hidden="true" />
                )}
                <div className="relative z-10 mt-3">
                  <span className="heading-tight block text-base font-bold leading-tight truncate">
                    {pl.name}
                  </span>
                  <span className="text-[11px] opacity-90 font-medium mt-0.5 block">
                    {pl.trackCount} {pl.trackCount === 1 ? "track" : "tracks"}
                  </span>
                </div>
              </button>
            </div>
          );
        })}
        </div>
      )}
    </section>
  );
}
