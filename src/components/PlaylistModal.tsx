"use client";

import React, { useEffect, useState } from "react";
import {
  JACKET_THEMES,
  type CustomPlaylist,
  type DriveTrack,
  type JacketThemeKey,
} from "@/types/music";

interface PlaylistEditorModalProps {
  open: boolean;
  editingPlaylist: CustomPlaylist | null;
  onClose: () => void;
  onSave: (
    name: string,
    theme: JacketThemeKey,
    existingId?: string,
    coverImage?: string
  ) => void;
  onDelete?: (id: string) => void;
}

function compressCoverImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export function PlaylistEditorModal({
  open,
  editingPlaylist,
  onClose,
  onSave,
  onDelete,
}: PlaylistEditorModalProps) {
  const [name, setName] = useState("");
  const [theme, setTheme] = useState<JacketThemeKey>("dune");
  const [coverImage, setCoverImage] = useState<string | undefined>(undefined);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setName(editingPlaylist ? editingPlaylist.name : "");
      setTheme(editingPlaylist ? editingPlaylist.theme : "dune");
      setCoverImage(editingPlaylist?.coverImage);
      setError("");
    }
  }, [open, editingPlaylist]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a playlist name.");
      return;
    }
    onSave(trimmed, theme, editingPlaylist?.id, coverImage);
    onClose();
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (JPG, PNG, WebP).");
      return;
    }
    try {
      const compressed = await compressCoverImage(file);
      setCoverImage(compressed);
      setError("");
    } catch {
      setError("Could not process image. Try another file.");
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="playlist-modal-title"
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-2xl p-6 w-full max-w-sm">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <h2
            id="playlist-modal-title"
            className="heading-tight text-lg font-bold text-[var(--text-primary)]"
          >
            {editingPlaylist ? "Edit Playlist" : "New Playlist"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[36px] min-w-[36px] rounded-lg text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="playlist-name-input"
              className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
            >
              Playlist Name
            </label>
            <input
              id="playlist-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
              placeholder="e.g. Night Drive"
              autoFocus
              className="w-full min-h-[44px] px-3.5 rounded-xl subtle-btn text-sm"
            />
            {error && (
              <p className="text-xs font-semibold text-[#E07A85] mt-1.5">
                {error}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                Jacket Color
              </span>
              <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                {JACKET_THEMES[theme]?.label}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-2">
              {(Object.keys(JACKET_THEMES) as JacketThemeKey[]).map((key) => {
                const spec = JACKET_THEMES[key];
                const selected = theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTheme(key)}
                    aria-label={spec.label}
                    title={spec.label}
                    aria-pressed={selected}
                    style={{ background: spec.bg }}
                    className={`min-h-[40px] rounded-xl border-2 transition-transform ${
                      selected
                        ? "border-[#F2EFE9] scale-105 shadow-md"
                        : "border-transparent opacity-85 hover:opacity-100"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-2">
              Cover Image (Optional)
            </span>
            <div className="flex items-center gap-3">
              {coverImage ? (
                <img
                  src={coverImage}
                  alt="Playlist cover preview"
                  width={56}
                  height={56}
                  className="w-14 h-14 rounded-xl object-cover border border-[var(--hairline)] shrink-0"
                />
              ) : (
                <span
                  style={{ background: JACKET_THEMES[theme].bg }}
                  className="w-14 h-14 rounded-xl border border-[var(--hairline)] shrink-0"
                  aria-hidden="true"
                />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="playlist-cover-upload"
                  className="min-h-[40px] px-3.5 rounded-xl subtle-btn text-xs font-semibold inline-flex items-center"
                >
                  {coverImage ? "Change Image" : "Upload Image"}
                </label>
                <input
                  id="playlist-cover-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleCoverUpload}
                  className="sr-only"
                />
                {coverImage && (
                  <button
                    type="button"
                    onClick={() => setCoverImage(undefined)}
                    className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#E07A85] hover:bg-white/5"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-2">
            {editingPlaylist && onDelete ? (
              <button
                type="button"
                onClick={() => {
                  onDelete(editingPlaylist.id);
                  onClose();
                }}
                className="min-h-[44px] px-3.5 rounded-xl text-xs font-bold text-[#E07A85] hover:bg-white/5"
              >
                Delete
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl subtle-btn text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{
                  backgroundColor: "var(--nav-active-bg)",
                  color: "var(--nav-active-text)",
                }}
                className="min-h-[44px] px-5 rounded-xl text-xs font-bold hover:opacity-90"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

interface AssignTrackModalProps {
  track: DriveTrack | null;
  playlists: CustomPlaylist[];
  onClose: () => void;
  onToggleTrackInPlaylist: (playlistId: string, trackId: string) => void;
  onCreateNew: () => void;
}

export function AssignTrackModal({
  track,
  playlists,
  onClose,
  onToggleTrackInPlaylist,
  onCreateNew,
}: AssignTrackModalProps) {
  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [track, onClose]);

  if (!track) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="assign-modal-title"
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-2xl p-5 w-full max-w-xs">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <h2
            id="assign-modal-title"
            className="heading-tight text-base font-bold text-[var(--text-primary)] truncate pr-2"
          >
            {track.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[36px] min-w-[36px] rounded-lg text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        <div className="mt-3 space-y-1.5 max-h-60 overflow-y-auto">
          {playlists.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-3">
              No custom playlists yet.
            </p>
          ) : (
            playlists.map((pl) => {
              const included = pl.trackIds.includes(track.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onToggleTrackInPlaylist(pl.id, track.id)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl subtle-btn text-sm font-semibold flex items-center justify-between"
                >
                  <span className="truncate">{pl.name}</span>
                  <span
                    className={`text-xs font-bold shrink-0 ${
                      included
                        ? "text-[#6F9FC8]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {included ? "Added" : "+ Add"}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onCreateNew();
          }}
          className="mt-3 w-full min-h-[44px] rounded-xl border border-dashed border-[var(--hairline)] text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
        >
          + New Playlist
        </button>
      </div>
    </div>
  );
}

interface AddSongsToPlaylistModalProps {
  playlist: CustomPlaylist | null;
  allTracks: DriveTrack[];
  onClose: () => void;
  onToggleTrackInPlaylist: (playlistId: string, trackId: string) => void;
}

export function AddSongsToPlaylistModal({
  playlist,
  allTracks,
  onClose,
  onToggleTrackInPlaylist,
}: AddSongsToPlaylistModalProps) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (playlist) setQuery("");
  }, [playlist]);

  useEffect(() => {
    if (!playlist) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playlist, onClose]);

  if (!playlist) return null;

  const q = query.trim().toLowerCase();
  const filtered = q
    ? allTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q)
      )
    : allTracks;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-songs-modal-title"
      className="fixed inset-0 z-50 bg-[#050A12]/65 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="modal-glass rounded-3xl p-5 sm:p-6 w-full max-w-md flex flex-col max-h-[82dvh]">
        <div className="flex items-center justify-between pb-3 border-b border-[var(--hairline)]">
          <div className="min-w-0 pr-2">
            <h2
              id="add-songs-modal-title"
              className="heading-tight text-base font-bold text-[var(--text-primary)] truncate"
            >
              Add Songs to {playlist.name}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {playlist.trackIds.length} selected
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[36px] min-w-[36px] rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            &times;
          </button>
        </div>

        <div className="mt-3">
          <label htmlFor="add-songs-search" className="sr-only">
            Filter songs
          </label>
          <input
            id="add-songs-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs or artist..."
            autoFocus
            className="w-full min-h-[42px] px-3.5 rounded-xl subtle-btn text-sm placeholder:text-[var(--text-secondary)]"
          />
        </div>

        <ul className="mt-3 flex-1 overflow-y-auto space-y-1.5 pr-0.5" role="list">
          {filtered.length === 0 ? (
            <li className="py-8 text-center text-xs text-[var(--text-secondary)]">
              {allTracks.length === 0
                ? "No tracks synced from Google Drive yet."
                : `No songs match "${query}".`}
            </li>
          ) : (
            filtered.map((t) => {
              const included = playlist.trackIds.includes(t.id);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => onToggleTrackInPlaylist(playlist.id, t.id)}
                    style={
                      included
                        ? {
                            borderColor: "var(--nav-active-bg)",
                            backgroundColor: "var(--surface-hover)",
                          }
                        : undefined
                    }
                    className="w-full min-h-[48px] px-3 py-1.5 rounded-xl subtle-btn text-left flex items-center justify-between gap-3 transition-colors"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[var(--text-primary)] truncate">
                        {t.title}
                      </span>
                      <span className="block text-xs text-[var(--text-secondary)] truncate">
                        {t.artist}
                      </span>
                    </span>
                    <span
                      className={`text-xs font-bold shrink-0 px-2.5 py-1 rounded-lg ${
                        included
                          ? "bg-[#6F9FC8]/20 text-[#6F9FC8]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {included ? "Added" : "+ Add"}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="pt-3 mt-3 border-t border-[var(--hairline)] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            style={{
              backgroundColor: "var(--nav-active-bg)",
              color: "var(--nav-active-text)",
            }}
            className="min-h-[42px] px-5 rounded-xl text-xs font-bold hover:opacity-90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
