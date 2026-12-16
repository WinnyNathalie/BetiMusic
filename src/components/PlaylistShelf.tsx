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
    const isDarkSurface = t.dark || Boolean(expandedItem.coverImage);
    return (
      <section aria-label="Playlist detail" className="morph-in shrink-0 max-w-[740px]">
        <div className="flex flex-col sm:flex-row items-stretch gap-3 sm:h-[168px]">
          <div className="sm:w-12 sm:h-full shrink-0 flex sm:flex-col items-center justify-start gap-1.5 overflow-x-auto sm:overflow-y-auto sm:overflow-x-hidden shelf-scroll pb-1.5 sm:pb-0 sm:border-r border-[var(--hairline)] sm:pr-1.5">
            <div className="flex sm:flex-col items-center gap-1.5 shrink-0">
              {items.map((item) => {
                const active = item.id === expandedItem.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenPlaylist(item.id)}
                    style={
                      active
                        ? {
                            backgroundColor: "var(--nav-active-bg)",
                            color: "var(--nav-active-text)",
                          }
                        : undefined
                    }
                    className={`rail-btn px-2 py-1.5 rounded-lg text-[11px] font-bold transition-colors shrink-0 ${
                      active
                        ? "shadow-sm"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    {item.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            style={{ background: t.bg, color: expandedItem.coverImage ? "#FFFFFF" : t.text }}
            className={`relative overflow-hidden flex-1 min-w-0 rounded-tl-3xl rounded-r-2xl rounded-bl-2xl px-5 py-4 flex flex-col sm:flex-row items-center gap-4 sm:gap-5 shadow-[0_18px_32px_-14px_rgba(0,0,0,0.55)] ${
              isDarkSurface ? "on-dark" : ""
            }`}
          >
            {/* Top-right compact actions inside banner */}
            <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1">
              {expandedItem.isCustom && onEditPlaylist && (
                <button
                  type="button"
                  onClick={() => onEditPlaylist(expandedItem.id)}
                  style={{
                    color: expandedItem.coverImage ? "#FFFFFF" : t.text,
                    backgroundColor: isDarkSurface
                      ? "rgba(255, 255, 255, 0.14)"
                      : "rgba(10, 19, 31, 0.10)",
                  }}
                  className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-semibold hover:opacity-85 transition-opacity"
                >
                  Edit
                </button>
              )}
              <button
                type="button"
                onClick={onCloseExpanded}
                aria-label="Close playlist detail"
                style={{
                  color: expandedItem.coverImage ? "#FFFFFF" : t.text,
                  backgroundColor: isDarkSurface
                    ? "rgba(255, 255, 255, 0.14)"
                    : "rgba(10, 19, 31, 0.10)",
                }}
                className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold hover:opacity-85 transition-opacity"
              >
                &times; Close
              </button>
            </div>

            {expandedItem.coverImage ? (
              <>
                <img
                  src={expandedItem.coverImage}
                  alt=""
                  width={480}
                  height={480}
                  className="absolute inset-0 w-full h-full object-cover opacity-35 scale-105 blur-sm pointer-events-none"
                />
                <div
                  className="absolute inset-0 bg-gradient-to-r from-[#0A131F]/85 via-[#0A131F]/70 to-[#0A131F]/55 pointer-events-none"
                  aria-hidden="true"
                />
              </>
            ) : (
              <CoastalRelief
                wave1={t.wave1}
                wave2={t.wave2}
                idSuffix={`exp-${expandedItem.id}`}
              />
            )}
            <div className="jacket-sheen" />

            <div className="relative flex items-center shrink-0 z-10 pr-6">
              <div
                style={{ background: t.bg }}
                className="w-20 h-20 sm:w-[92px] sm:h-[92px] rounded-xl shadow-[0_10px_18px_-6px_rgba(10,20,32,0.5)] border border-white/30 relative z-10 overflow-hidden flex items-end p-2"
              >
                {expandedItem.coverImage ? (
                  <img
                    src={expandedItem.coverImage}
                    alt=""
                    width={96}
                    height={96}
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
              <div className="w-20 h-20 sm:w-[92px] sm:h-[92px] -ml-11 rounded-full relative z-0">
                <VinylDisc
                  labelColor={t.labelColor}
                  spinning={isPlaying}
                  className="vinyl-disc-inline"
                />
              </div>
            </div>

            <div className="flex-1 min-w-0 text-center sm:text-left relative z-10 sm:pr-24">
              <h2 className="heading-tight text-xl sm:text-2xl font-bold truncate">
                {expandedItem.name}
              </h2>
              <p className="text-xs mt-0.5 opacity-90">
                {expandedItem.trackCount}{" "}
                {expandedItem.trackCount === 1 ? "track" : "tracks"}
              </p>
              <div className="mt-3 flex flex-wrap justify-center sm:justify-start gap-2">
                <button
                  type="button"
                  disabled={expandedItem.trackCount === 0}
                  onClick={() => onPlayAll(expandedItem.id)}
                  style={{ backgroundColor: t.btnBg, color: t.btnText }}
                  className="min-h-[38px] px-4 rounded-xl text-xs font-bold shadow-sm transition-transform active:scale-95 inline-flex items-center gap-1.5"
                >
                  <PlayIcon size={12} />
                  <span>Play All</span>
                </button>
                <button
                  type="button"
                  disabled={expandedItem.trackCount === 0}
                  onClick={() => onShufflePlay(expandedItem.id)}
                  style={{
                    color: expandedItem.coverImage ? "#FFFFFF" : t.text,
                    borderColor: isDarkSurface
                      ? "rgba(255, 255, 255, 0.35)"
                      : "rgba(10, 19, 31, 0.28)",
                    backgroundColor: isDarkSurface
                      ? "rgba(255, 255, 255, 0.12)"
                      : "rgba(10, 19, 31, 0.08)",
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl border text-xs font-bold transition-transform active:scale-95 hover:opacity-90 inline-flex items-center gap-1.5"
                >
                  <ShuffleIcon size={13} />
                  <span>Shuffle</span>
                </button>
              </div>
            </div>
          </div>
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
