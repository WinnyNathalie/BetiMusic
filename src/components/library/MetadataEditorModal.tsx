"use client";

import React, { useEffect, useState } from "react";
import type { MetadataPatch } from "@/data/schemas/v2";
import {
  lookupMusicBrainzCandidates,
  type EffectiveTrack,
  type MetadataLookupCandidate,
} from "@/features/library/metadataService";

interface MetadataEditorModalProps {
  track: EffectiveTrack | null;
  bulkTracks?: EffectiveTrack[];
  onClose: () => void;
  onSaveSingle: (trackId: string, patch: MetadataPatch) => Promise<void>;
  onRestoreOriginal: (trackId: string) => Promise<void>;
  onSaveBulk?: (trackIds: string[], patch: MetadataPatch) => Promise<void>;
}

export function MetadataEditorModal({
  track,
  bulkTracks,
  onClose,
  onSaveSingle,
  onRestoreOriginal,
  onSaveBulk,
}: MetadataEditorModalProps) {
  const isBulk = Boolean(bulkTracks && bulkTracks.length > 1);
  const open = Boolean(track || isBulk);

  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [genre, setGenre] = useState("");
  const [year, setYear] = useState("");

  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [candidates, setCandidates] = useState<MetadataLookupCandidate[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (track && !isBulk) {
      setTitle(track.title);
      setArtist(track.artist);
      setAlbum(track.album || "");
      setGenre(track.genre || "");
      setYear(track.year ? String(track.year) : "");
      setCandidates([]);
      setLookupError("");
    } else if (isBulk) {
      setTitle("");
      setArtist("");
      setAlbum("");
      setGenre("");
      setYear("");
      setCandidates([]);
      setLookupError("");
    }
  }, [track, isBulk]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleLookup = async () => {
    if (!track) return;
    setLookupBusy(true);
    setLookupError("");
    setCandidates([]);
    const res = await lookupMusicBrainzCandidates(
      title || track.originalTitle,
      artist || track.originalArtist
    );
    setLookupBusy(false);
    if (!res.ok) {
      setLookupError(res.error || "Lookup failed.");
    } else if (res.candidates.length === 0) {
      setLookupError("No matching recordings found on MusicBrainz.");
    } else {
      setCandidates(res.candidates);
    }
  };

  const applyCandidate = (c: MetadataLookupCandidate) => {
    setTitle(c.title);
    if (c.artist) setArtist(c.artist);
    if (c.album) setAlbum(c.album);
    if (c.year) setYear(String(c.year));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedYear = year.trim() ? Number(year.trim()) : undefined;
      const patch: MetadataPatch = {
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(artist.trim() ? { artist: artist.trim() } : {}),
        ...(album.trim() ? { album: album.trim() } : {}),
        ...(genre.trim() ? { genre: genre.trim() } : {}),
        ...(parsedYear && Number.isFinite(parsedYear) ? { year: parsedYear } : {}),
      };
      if (isBulk && bulkTracks && onSaveBulk) {
        await onSaveBulk(
          bulkTracks.map((t) => t.id),
          patch
        );
      } else if (track) {
        await onSaveSingle(track.id, patch);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async () => {
    if (!track) return;
    setSaving(true);
    try {
      await onRestoreOriginal(track.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="metadata-editor-title"
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-3xl p-6 w-full max-w-lg max-h-[88dvh] overflow-y-auto shelf-scroll space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <div>
            <h2
              id="metadata-editor-title"
              className="heading-tight text-lg font-bold text-[var(--text-primary)]"
            >
              {isBulk
                ? `Bulk Edit Metadata (${bulkTracks?.length} tracks)`
                : "Edit Track Metadata"}
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Saved non-destructively as local &amp; synced overrides. Original Drive
              files are never modified.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close metadata editor"
            className="min-h-[36px] min-w-[36px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        {track && !isBulk && (
          <div className="rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-2 text-[11px] text-[var(--text-secondary)] space-y-0.5">
            <p className="truncate">
              <strong className="text-[var(--text-primary)]">Drive file:</strong>{" "}
              {track.name}
            </p>
            <p className="truncate">
              <strong className="text-[var(--text-primary)]">Original:</strong>{" "}
              {track.originalTitle} · {track.originalArtist}
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {!isBulk && (
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--text-primary)]"
                placeholder="Track title"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Artist {isBulk && "(leave blank to keep existing)"}
            </label>
            <input
              type="text"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--text-primary)]"
              placeholder="Artist name"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Album
              </label>
              <input
                type="text"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--text-primary)]"
                placeholder="Album name"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Genre
              </label>
              <input
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--text-primary)]"
                placeholder="e.g. Indie, Worship, Lo-fi"
              />
            </div>
          </div>

          <div className="w-32">
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Year
            </label>
            <input
              type="number"
              min={1900}
              max={2100}
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="w-full rounded-xl bg-[var(--surface-subtle)] border border-[var(--hairline)] px-3 py-2 text-sm text-[var(--text-primary)]"
              placeholder="2024"
            />
          </div>

          {!isBulk && track && (
            <div className="pt-2 border-t border-[var(--hairline)] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleLookup}
                  disabled={lookupBusy}
                  className="min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-primary)]"
                >
                  {lookupBusy ? "Searching MusicBrainz..." : "Lookup on MusicBrainz"}
                </button>
                <span className="text-[10.5px] text-[var(--text-secondary)]">
                  Text query only, never uploads audio
                </span>
              </div>

              {lookupError && (
                <p className="text-xs text-rose-300" role="status">
                  {lookupError}
                </p>
              )}

              {candidates.length > 0 && (
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                  <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Select a match to preview before saving:
                  </p>
                  {candidates.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => applyCandidate(c)}
                      className="w-full text-left rounded-xl bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] border border-[var(--hairline)] px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {c.title}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)] truncate">
                          {c.artist}
                          {c.album ? ` · ${c.album}` : ""}
                          {c.year ? ` (${c.year})` : ""}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          c.confidence === "high"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : c.confidence === "medium"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-white/10 text-[var(--text-secondary)]"
                        }`}
                      >
                        {c.score}%
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-[var(--hairline)] flex flex-wrap items-center justify-between gap-2">
            {!isBulk && track?.hasOverride ? (
              <button
                type="button"
                onClick={handleRestore}
                disabled={saving}
                className="min-h-[38px] px-3 rounded-xl subtle-btn text-xs font-semibold text-amber-300"
              >
                Restore Original
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] px-3.5 rounded-xl subtle-btn text-xs font-semibold text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] px-4 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold"
              >
                {saving ? "Saving..." : "Save Override"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
