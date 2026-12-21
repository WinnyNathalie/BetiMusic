"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  JACKET_THEMES,
  type AmbientMode,
  type CustomPlaylist,
  type DriveTrack,
  type EqPresetKey,
  type JacketThemeKey,
  type ListeningStats,
  type PageThemeKey,
  type TrackSortKey,
} from "@/types/music";
import {
  loadAmbientVolume,
  loadAutoResumePlayback,
  loadCleanTitles,
  loadCrossfadeSec,
  loadEqPreset,
  loadFavorites,
  loadGaplessEnabled,
  loadLastPlayed,
  loadListeningStats,
  loadOfflineTracksMeta,
  loadPlaybackRate,
  loadPlaylists,
  loadResumeEnabled,
  loadShuffleMode,
  loadSortMode,
  loadTheme,
  loadVolume,
  loadWebIslandPrefs,
  saveAmbientVolume,
  saveAutoResumePlayback,
  saveCleanTitles,
  saveCrossfadeSec,
  saveEqPreset,
  saveFavorites,
  saveGaplessEnabled,
  saveLastPlayed,
  saveListeningStats,
  savePlaybackRate,
  savePlaylists,
  saveResumeEnabled,
  saveShuffleMode,
  saveSortMode,
  saveTheme,
  saveVolume,
  saveWebIslandPrefs,
  type StoredWebIslandPrefs,
} from "@/lib/storage";
import { audioEngine } from "@/lib/audioEngine";
import { ensureV1ToV2Migration } from "@/data/repositories/migration";
import type {
  FocusEndAction,
  FocusProfile,
  FocusTimerMode,
  ListeningEvent,
  MetadataOverride,
  MetadataPatch,
  PlaybackCheckpoint,
  ShuffleMode,
} from "@/data/schemas/v2";
import {
  listPersistedListeningEvents,
  PlaybackEventRecorder,
  recordListeningEvent,
} from "@/features/insights/eventRecorder";
import {
  downloadManager,
  type DownloadManagerSnapshot,
} from "@/features/downloads/downloadManager";
import {
  applyAudioOutputToElements,
  isAudioOutputSelectionSupported,
  listAudioOutputDevices,
  loadSavedAudioOutputId,
  saveAudioOutputId,
  subscribeAudioDeviceChanges,
  type AudioOutputDeviceInfo,
} from "@/features/playback/audioOutput";
import {
  computeEffectiveCrossfadeSec,
  DualDeckCrossfader,
  loadCrossfadeAlbumException,
  saveCrossfadeAlbumException,
} from "@/features/playback/crossfadeDeck";
import {
  analyzeTrackUrlLoudness,
  computeNormalizationLinearGain,
  getCachedLoudness,
  getTrackSourceVersion,
  loadNormalizeVolumeEnabled,
  saveNormalizeVolumeEnabled,
} from "@/features/playback/loudness";
import {
  loadAllMetadataOverrides,
  resolveEffectiveTrack,
  restoreOriginalMetadata,
  saveMetadataOverride,
  type EffectiveTrack,
} from "@/features/library/metadataService";
import {
  createIdleFocusSession,
  evaluateFocusTick,
  extendFocusSession,
  getDefaultFocusProfiles,
  getFocusDisplayMs,
  loadActiveFocusSession,
  loadFocusProfiles,
  saveActiveFocusSession,
  saveFocusProfiles,
  skipFocusBreak,
  startFocusSession,
  togglePauseFocusSession,
  type FocusSessionState,
} from "@/features/focus/focusEngine";
import {
  applyConflictResolution,
  clearOutboxOperations,
  computeSyncBackoffMs,
  enqueueSyncOperation,
  listPendingOutboxOperations,
  loadLastSyncedRevision,
  loadStoredTombstones,
  mergeSyncStates,
  saveLastSyncedRevision,
  saveStoredTombstones,
  type SyncableLibraryState,
  type SyncConflictItem,
  type SyncStatusSnapshot,
} from "@/features/sync/syncEngine";
import { createQueueItems } from "@/features/playback/queue";
import {
  getDeviceLabel,
  getOrCreateDeviceId,
  loadLocalPlaybackCheckpoint,
  resolveCheckpointAgainstLibrary,
  savePlaybackCheckpoint,
} from "@/features/playback/session";
import {
  generateShuffleOrder,
  pickNextInShuffleCycle,
} from "@/features/playback/shuffle";
import { GaplessPreloader } from "@/features/playback/transitions";
import { formatTrackTitle } from "@/lib/trackDisplay";
import { ambientEngine } from "@/lib/ambientAudio";
import {
  getOfflineTrackBlobUrl,
  isOfflineCacheSupported,
  listOfflineTrackIds,
} from "@/lib/offlineCache";
import { BackdropTexture } from "./BackdropTexture";
import { BetiMascot } from "./BetiMascot";
import { DynamicIsland } from "./DynamicIsland";
import {
  isDocumentPipSupported,
  MiniPipPlayer,
  openDocumentPipWindow,
} from "./MiniPipPlayer";
import {
  CheckIcon,
  DownloadIcon,
  HeartIcon,
  HomeIcon,
  PlayIcon,
  PlayNextIcon,
  SearchIcon,
  SettingsIcon,
  ShuffleIcon,
  SyncIcon,
  TracksIcon,
} from "./Icons";
import {
  isAllowedDesktopCommand,
  sanitizeDesktopConfigPatch,
  type BetiDesktopBridge,
  type DesktopConfigPatch,
  type DesktopConfigSnapshot,
} from "@/types/bridge";
import { DesktopSettingsModal } from "./desktop/DesktopSettingsModal";
import { DownloadsView } from "./downloads/DownloadsView";
import { FocusPanelView } from "./focus/FocusPanelView";
import { InsightsView } from "./insights/InsightsView";
import { MetadataEditorModal } from "./library/MetadataEditorModal";
import { SmartPlaylistsView } from "./library/SmartPlaylistsView";
import { PinGate } from "./PinGate";
import {
  AddSongsToPlaylistModal,
  AssignTrackModal,
  PlaylistEditorModal,
} from "./PlaylistModal";
import { AudioControlsModal } from "./AudioControlsModal";
import { FocusModeModal } from "./FocusModeModal";
import { PlaylistShelf, type ShelfPlaylistItem } from "./PlaylistShelf";
import { QueueModal } from "./QueueModal";
import { SettingsModal } from "./SettingsModal";
import { StatsModal } from "./StatsModal";

type NavKey =
  | "home"
  | "all"
  | "fav"
  | "recent"
  | "most"
  | "playlists"
  | "downloads"
  | "smart"
  | "insights"
  | "focus";
const TRACKS_PER_PAGE = 20;

function getDesktopBridge(): BetiDesktopBridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { betiDesktop?: BetiDesktopBridge };
  return w.betiDesktop && typeof w.betiDesktop.sendState === "function"
    ? w.betiDesktop
    : null;
}

export function TideApp() {
  // Auth state
  const [authChecked, setAuthChecked] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [pinLength, setPinLength] = useState(4);

  // Theme & UI state
  const [theme, setTheme] = useState<PageThemeKey>("midnight");
  const [cleanTitles, setCleanTitles] = useState(true);
  const [activeNav, setActiveNav] = useState<NavKey>("home");
  const [activeFilter, setActiveFilter] = useState<string>("all");
  const [artistFilter, setArtistFilter] = useState<string | null>(null);
  const [expandedPlaylistId, setExpandedPlaylistId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortMode, setSortMode] = useState<TrackSortKey>("recent");
  const [currentPage, setCurrentPage] = useState(1);
  const [statusMsg, setStatusMsg] = useState("");
  const [draggingTrackId, setDraggingTrackId] = useState<string | null>(null);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);

  // Library state
  const [tracks, setTracks] = useState<DriveTrack[]>([]);
  const [driveConfigured, setDriveConfigured] = useState(true);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [tracksError, setTracksError] = useState("");

  // Local & Cloud user organization
  const [favorites, setFavorites] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<CustomPlaylist[]>([]);
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState("");
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>({
    state: "not_configured",
    lastSyncedAt: null,
    pendingCount: 0,
    revision: 0,
    errorMessage: null,
    conflicts: [],
  });
  const [downloadSnapshot, setDownloadSnapshot] = useState<DownloadManagerSnapshot>(() =>
    downloadManager.getSnapshot()
  );
  const cloudHydratedRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncRetryCountRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const syncWithCloudRef = useRef<(opts?: { forcePush?: boolean }) => Promise<void>>(
    async () => {}
  );
  const lastCloudSyncAtRef = useRef(0);
  const favoritesRef = useRef<string[]>([]);
  const playlistsRef = useRef<CustomPlaylist[]>([]);
  const metadataOverridesRef = useRef<MetadataOverride[]>([]);
  const focusProfilesRef = useRef<FocusProfile[]>([]);
  const tracksRef = useRef<DriveTrack[]>([]);
  const isPlayingRef = useRef(false);
  const resumeEnabledRef = useRef(true);
  const offlineIdsRef = useRef<string[]>([]);
  const playReqSeqRef = useRef(0);
  const lastUiTimeRef = useRef(0);
  const lastBridgePushMsRef = useRef(0);
  const lastBridgeSigRef = useRef("");
  const tombstonesRef = useRef<{
    favorites: Record<string, string>;
    playlists: Record<string, string>;
  }>({ favorites: {}, playlists: {} });
  const syncedRevisionRef = useRef(0);
  const restoredLastPlayedRef = useRef(false);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const lastSavedTimeRef = useRef(-1);
  const priorityNextIdsRef = useRef<string[]>([]);

  // Modals
  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [editingPlaylist, setEditingPlaylist] = useState<CustomPlaylist | null>(null);
  const [assigningTrack, setAssigningTrack] = useState<DriveTrack | null>(null);
  const [addingSongsPlaylistId, setAddingSongsPlaylistId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [audioModalOpen, setAudioModalOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  // Audio DSP, Crossfade, Speed, A-B Loop, Offline Filter & Listening Stats
  const [eqPreset, setEqPreset] = useState<EqPresetKey>("normal");
  const [crossfadeSec, setCrossfadeSec] = useState(2);
  const [crossfadeAlbumException, setCrossfadeAlbumException] = useState(true);
  const [normalizeVolume, setNormalizeVolume] = useState(false);
  const [normalizationStatus, setNormalizationStatus] = useState("");
  const [audioOutputSupported, setAudioOutputSupported] = useState(false);
  const [audioOutputs, setAudioOutputs] = useState<AudioOutputDeviceInfo[]>([]);
  const [selectedOutputId, setSelectedOutputId] = useState("");
  const [playbackRate, setPlaybackRate] = useState(1);

  // Library Intelligence (FR-10 Metadata Overrides & FR-21 Listening Events)
  const [metadataOverrides, setMetadataOverrides] = useState<MetadataOverride[]>([]);
  const [editingMetadataTrack, setEditingMetadataTrack] =
    useState<EffectiveTrack | null>(null);
  const [listeningEvents, setListeningEvents] = useState<ListeningEvent[]>([]);

  // Focus Mode 2.0 & Focus Profiles (FR-17, FR-18)
  const [focusProfiles, setFocusProfiles] = useState<FocusProfile[]>(() =>
    getDefaultFocusProfiles()
  );
  const [activeFocusProfileId, setActiveFocusProfileId] = useState<string | null>(
    "fp_deep_work"
  );
  const [focusSession, setFocusSession] = useState<FocusSessionState>(() =>
    createIdleFocusSession(getDefaultFocusProfiles()[0])
  );
  const [focusNowMs, setFocusNowMs] = useState(0);
  const [minimalistUi, setMinimalistUi] = useState(false);
  const [desktopSettingsOpen, setDesktopSettingsOpen] = useState(false);
  const [desktopConfig, setDesktopConfig] =
    useState<DesktopConfigSnapshot | null>(null);
  const [webIslandPrefs, setWebIslandPrefs] = useState<StoredWebIslandPrefs>({
    miniPreset: "control_bar",
    opacity: 1,
    sizeScale: "normal",
  });
  const [islandResetToken, setIslandResetToken] = useState(0);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [offlineOnly, setOfflineOnly] = useState(false);
  const [resumeEnabled, setResumeEnabled] = useState(true);
  const [autoResumePlayback, setAutoResumePlayback] = useState(false);
  const [gaplessEnabled, setGaplessEnabled] = useState(true);
  const [shuffleMode, setShuffleMode] = useState<ShuffleMode>("balanced");
  const [continueBanner, setContinueBanner] = useState<{
    track: DriveTrack;
    positionSec: number;
    queueCount: number;
    sourceLabel?: string;
  } | null>(null);
  const [listeningStats, setListeningStats] = useState<ListeningStats>({
    playCounts: {},
    recentIds: [],
    totalListenSec: 0,
  });
  const crossfadeTriggeredForRef = useRef<string>("");
  const crossfadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listenAccumRef = useRef(0);
  const lastAudioSecRef = useRef(0);
  const shuffleSeedRef = useRef<number>(1337);
  const playedInCycleRef = useRef<string[]>([]);
  const checkpointRevisionRef = useRef(0);
  const gaplessPreloaderRef = useRef<GaplessPreloader | null>(null);
  const crossfaderRef = useRef<DualDeckCrossfader | null>(null);
  const eventRecorderRef = useRef<PlaybackEventRecorder | null>(null);

  // Optional Ambient Sound Layer (always defaults to OFF)
  const [ambientMode, setAmbientMode] = useState<AmbientMode>("off");
  const [ambientVolume, setAmbientVolume] = useState(0.25);

  // Offline audio cache state
  const [offlineSupported, setOfflineSupported] = useState(false);
  const [offlineIds, setOfflineIds] = useState<string[]>([]);
  const [savingOfflineId, setSavingOfflineId] = useState<string | null>(null);
  const [savingOfflineBatch, setSavingOfflineBatch] = useState(false);
  const activeBlobUrlRef = useRef<string | null>(null);

  // Desktop Document Picture-in-Picture & Native Desktop Shell
  const [pipSupported, setPipSupported] = useState(false);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [isDesktopShell, setIsDesktopShell] = useState(false);

  // Audio playback state
  const [currentTrack, setCurrentTrack] = useState<DriveTrack | null>(null);
  const [activeQueue, setActiveQueue] = useState<DriveTrack[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [isRepeat, setIsRepeat] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tracklistTopRef = useRef<HTMLElement | null>(null);

  // Hydrate persisted client preferences
  useEffect(() => {
    const savedTheme = loadTheme();
    setTheme(savedTheme);
    document.documentElement.setAttribute("data-theme", savedTheme);
    setCleanTitles(loadCleanTitles());
    const savedEq = loadEqPreset();
    setEqPreset(savedEq);
    audioEngine.setPreset(savedEq);
    setCrossfadeSec(loadCrossfadeSec());
    setCrossfadeAlbumException(loadCrossfadeAlbumException());
    setNormalizeVolume(loadNormalizeVolumeEnabled());
    setPlaybackRate(loadPlaybackRate());
    setResumeEnabled(loadResumeEnabled());
    setAutoResumePlayback(loadAutoResumePlayback());
    setGaplessEnabled(loadGaplessEnabled());
    setShuffleMode(loadShuffleMode());
    setWebIslandPrefs(loadWebIslandPrefs());
    setListeningStats(loadListeningStats());
    setFavorites(loadFavorites());
    setPlaylists(loadPlaylists());
    tombstonesRef.current = loadStoredTombstones();
    syncedRevisionRef.current = loadLastSyncedRevision();
    gaplessPreloaderRef.current = new GaplessPreloader();
    crossfaderRef.current = new DualDeckCrossfader();
    eventRecorderRef.current = new PlaybackEventRecorder(getOrCreateDeviceId());
    void ensureV1ToV2Migration().catch(() => {});
    void loadAllMetadataOverrides().then(setMetadataOverrides).catch(() => {});
    void listPersistedListeningEvents().then(setListeningEvents).catch(() => {});
    void loadFocusProfiles()
      .then((profs) => {
        setFocusProfiles(profs);
        const savedSession = loadActiveFocusSession();
        if (savedSession) {
          setFocusSession(savedSession);
          if (savedSession.profileId) setActiveFocusProfileId(savedSession.profileId);
        } else if (profs[0]) {
          setActiveFocusProfileId(profs[0].id);
          setFocusSession(createIdleFocusSession(profs[0]));
        }
      })
      .catch(() => {});
    setFocusNowMs(Date.now());

    // Phase 3: Audio Output Device capability & enumeration (FR-06)
    const outSupported = isAudioOutputSelectionSupported();
    setAudioOutputSupported(outSupported);
    let unsubAudioDevices = () => {};
    if (outSupported) {
      const savedOutId = loadSavedAudioOutputId();
      setSelectedOutputId(savedOutId);
      const refreshOutputs = async () => {
        const list = await listAudioOutputDevices();
        setAudioOutputs(list);
      };
      void refreshOutputs();
      unsubAudioDevices = subscribeAudioDeviceChanges(() => {
        void refreshOutputs();
      });
    }
    void listPendingOutboxOperations().then((ops) => {
      setSyncStatus((prev) => ({
        ...prev,
        revision: syncedRevisionRef.current,
        pendingCount: ops.length,
        state:
          ops.length > 0 && typeof navigator !== "undefined" && !navigator.onLine
            ? "pending_offline"
            : prev.state,
      }));
    });
    const unsubDownloads = downloadManager.subscribe((snap) => {
      setDownloadSnapshot(snap);
      setOfflineIds(snap.completedTrackIds);
      setSavingOfflineBatch(snap.activeCount > 0 || snap.queuedCount > 0);
    });
    setVolume(loadVolume());
    setSortMode(loadSortMode());
    setAmbientVolume(loadAmbientVolume());
    setPipSupported(isDocumentPipSupported());
    const bridgeMount = getDesktopBridge();
    setIsDesktopShell(Boolean(bridgeMount));
    const unsubDesktopCfg = bridgeMount?.onDesktopConfig?.((cfg) => {
      setDesktopConfig(cfg);
    });
    bridgeMount?.requestDesktopConfig?.();
    const hasOffline = isOfflineCacheSupported();
    setOfflineSupported(hasOffline);
    if (hasOffline) {
      void downloadManager.initialize([]).catch(() => {
        void listOfflineTrackIds().then(setOfflineIds);
      });
    }
    if (window.innerWidth < 1024) {
      setActiveNav("all");
    }
    return () => {
      unsubDownloads();
      unsubAudioDevices();
      unsubDesktopCfg?.();
      if (syncRetryTimerRef.current) clearTimeout(syncRetryTimerRef.current);
      ambientEngine.dispose();
      gaplessPreloaderRef.current?.clear();
      crossfaderRef.current?.cancel(audioRef.current, volume);
      const pendingEvt = eventRecorderRef.current?.finalize("stopped");
      if (pendingEvt) void recordListeningEvent(pendingEvt).catch(() => {});
      if (activeBlobUrlRef.current) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
        activeBlobUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      pipWindow?.close();
    };
  }, [pipWindow]);

  const handleTogglePip = useCallback(async () => {
    if (pipWindow) {
      pipWindow.close();
      setPipWindow(null);
      return;
    }
    try {
      const win = await openDocumentPipWindow(theme);
      if (!win) return;
      win.addEventListener("pagehide", () => setPipWindow(null));
      setPipWindow(win);
    } catch {
      setStatusMsg("Mini window blocked by browser");
      setTimeout(() => setStatusMsg(""), 2500);
    }
  }, [pipWindow, theme]);

  // Check PIN session on mount
  useEffect(() => {
    let active = true;
    fetch("/api/auth", { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { unlocked?: boolean; pinLength?: number }) => {
        if (!active) return;
        setUnlocked(Boolean(data.unlocked));
        if (typeof data.pinLength === "number") setPinLength(data.pinLength);
      })
      .catch(() => {
        if (!active) return;
        const cachedOffline = loadOfflineTracksMeta();
        if (cachedOffline.length > 0 && typeof navigator !== "undefined" && !navigator.onLine) {
          setUnlocked(true);
        } else {
          setUnlocked(false);
        }
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Fetch tracks from Google Drive API route
  const syncDriveTracks = useCallback(async () => {
    setLoadingTracks(true);
    setTracksError("");
    setStatusMsg("Syncing Drive...");
    try {
      const res = await fetch("/api/tracks", { cache: "no-store" });
      if (res.status === 401) {
        setUnlocked(false);
        return;
      }
      const data = (await res.json()) as {
        configured?: boolean;
        tracks?: DriveTrack[];
        error?: string;
      };
      setDriveConfigured(data.configured !== false);
      if (data.error) {
        setTracksError(data.error);
        setStatusMsg("");
      } else {
        const list = data.tracks || [];
        setTracks(list);
        setActiveQueue((prev) => (prev.length === 0 ? list : prev));
        if (isOfflineCacheSupported()) {
          void downloadManager.initialize(list).catch(() => {});
        }
        setStatusMsg(list.length > 0 ? `Synced ${list.length} tracks` : "");
        setTimeout(() => setStatusMsg(""), 2500);
      }
    } catch {
      const cachedOffline = loadOfflineTracksMeta();
      if (cachedOffline.length > 0) {
        setTracks(cachedOffline);
        setActiveQueue((prev) => (prev.length === 0 ? cachedOffline : prev));
        if (isOfflineCacheSupported()) {
          void downloadManager.initialize(cachedOffline).catch(() => {});
        }
        setTracksError("");
        setStatusMsg(`Offline mode (${cachedOffline.length} saved)`);
        setTimeout(() => setStatusMsg(""), 3500);
      } else {
        setTracksError("Could not reach the server. Check your connection.");
        setStatusMsg("");
      }
    } finally {
      setLoadingTracks(false);
    }
  }, []);

  // Keep refs synchronized for async sync callbacks without stale closures
  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);
  useEffect(() => {
    playlistsRef.current = playlists;
  }, [playlists]);
  useEffect(() => {
    metadataOverridesRef.current = metadataOverrides;
  }, [metadataOverrides]);
  useEffect(() => {
    focusProfilesRef.current = focusProfiles;
  }, [focusProfiles]);
  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    resumeEnabledRef.current = resumeEnabled;
  }, [resumeEnabled]);
  useEffect(() => {
    offlineIdsRef.current = offlineIds;
  }, [offlineIds]);

  const formatSyncError = (raw?: string): string => {
    if (!raw) return "Drive sync failed";
    if (raw.includes("storageQuotaExceeded")) {
      return "Upload betimusic-library.json to Drive folder";
    }
    return raw.length > 90 ? `${raw.slice(0, 87)}...` : raw;
  };

  const syncWithCloud = useCallback(async (opts?: { forcePush?: boolean }) => {
    if (syncInFlightRef.current) return;
    if (syncRetryTimerRef.current) {
      clearTimeout(syncRetryTimerRef.current);
      syncRetryTimerRef.current = null;
    }

    const pendingOps = await listPendingOutboxOperations();
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncStatus((prev) => ({
        ...prev,
        state: pendingOps.length > 0 ? "pending_offline" : prev.state,
        pendingCount: pendingOps.length,
        errorMessage: null,
      }));
      return;
    }

    syncInFlightRef.current = true;
    setSyncStatus((prev) => ({
      ...prev,
      state: "syncing",
      pendingCount: pendingOps.length,
      errorMessage: null,
    }));

    try {
      const res = await fetch("/api/library", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as {
        cloudEnabled?: boolean;
        status?: string;
        error?: string;
        library?: {
          revision?: number;
          updatedAt?: string;
          favorites: string[];
          favoriteTombstones?: Record<string, string>;
          playlists: CustomPlaylist[];
          playlistTombstones?: Record<string, string>;
          metadataOverrides?: SyncableLibraryState["metadataOverrides"];
          focusProfiles?: SyncableLibraryState["focusProfiles"];
          lastCheckpoint?: PlaybackCheckpoint | null;
          listeningEvents?: SyncableLibraryState["listeningEvents"];
        } | null;
      };

      if (!res.ok) {
        if (data.cloudEnabled) {
          setCloudSyncEnabled(true);
          const msg = formatSyncError(data.error);
          setCloudSyncError(msg);
          setSyncStatus((prev) => ({
            ...prev,
            state: "failed",
            pendingCount: pendingOps.length,
            errorMessage:
              data.status === "corrupt"
                ? "Cloud file appears corrupted. Automatic overwrite blocked for safety."
                : msg,
          }));
        }
        return;
      }

      const enabled = Boolean(data.cloudEnabled);
      setCloudSyncEnabled(enabled);
      if (!enabled) {
        setSyncStatus({
          state: "not_configured",
          lastSyncedAt: null,
          pendingCount: 0,
          revision: 0,
          errorMessage: null,
          conflicts: [],
        });
        return;
      }

      const localCheckpoint = await loadLocalPlaybackCheckpoint().catch(() => null);
      const localEvents = await listPersistedListeningEvents().catch(() => []);
      const localState: SyncableLibraryState = {
        revision: syncedRevisionRef.current,
        updatedAt: new Date().toISOString(),
        favorites: favoritesRef.current,
        favoriteTombstones: tombstonesRef.current.favorites,
        playlists: playlistsRef.current,
        playlistTombstones: tombstonesRef.current.playlists,
        metadataOverrides: metadataOverridesRef.current,
        focusProfiles: focusProfilesRef.current,
        lastCheckpoint: localCheckpoint,
        listeningEvents: localEvents.slice(-200),
      };

      let stateToPush: SyncableLibraryState = localState;
      let expectedRevision = 0;
      let detectedConflicts: SyncConflictItem[] = [];
      let needsPush = pendingOps.length > 0 || Boolean(opts?.forcePush);

      if (data.library) {
        const remoteState: SyncableLibraryState = {
          revision:
            typeof data.library.revision === "number" ? data.library.revision : 1,
          updatedAt: data.library.updatedAt || new Date().toISOString(),
          favorites: data.library.favorites || [],
          favoriteTombstones: data.library.favoriteTombstones || {},
          playlists: data.library.playlists || [],
          playlistTombstones: data.library.playlistTombstones || {},
          metadataOverrides: data.library.metadataOverrides || [],
          focusProfiles: data.library.focusProfiles || [],
          lastCheckpoint: data.library.lastCheckpoint ?? null,
          listeningEvents: data.library.listeningEvents || [],
        };
        expectedRevision = remoteState.revision;

        const mergedResult = mergeSyncStates(localState, remoteState, {
          localDeviceId: getOrCreateDeviceId(),
          isCurrentlyPlaying: isPlayingRef.current,
        });
        stateToPush = mergedResult.merged;
        detectedConflicts = mergedResult.conflicts;

        // Apply merged state locally without losing local edits
        setFavorites(stateToPush.favorites);
        saveFavorites(stateToPush.favorites);
        setPlaylists(stateToPush.playlists);
        savePlaylists(stateToPush.playlists);
        if (stateToPush.metadataOverrides.length > 0) {
          setMetadataOverrides(stateToPush.metadataOverrides);
        }
        if (stateToPush.focusProfiles.length > 0) {
          setFocusProfiles(stateToPush.focusProfiles);
          void saveFocusProfiles(stateToPush.focusProfiles).catch(() => {});
        }
        tombstonesRef.current = {
          favorites: stateToPush.favoriteTombstones,
          playlists: stateToPush.playlistTombstones,
        };
        saveStoredTombstones(tombstonesRef.current);

        // Offer newer checkpoint from another device (FR-01) without interrupting active playback
        if (
          mergedResult.remoteCheckpointOffer &&
          !isPlayingRef.current &&
          resumeEnabledRef.current
        ) {
          const resolvedRemote = resolveCheckpointAgainstLibrary(
            mergedResult.remoteCheckpointOffer,
            tracksRef.current
          );
          if (resolvedRemote) {
            pendingResumeTimeRef.current =
              resolvedRemote.positionSec > 0 ? resolvedRemote.positionSec : null;
            setContinueBanner({
              track: resolvedRemote.track,
              positionSec: resolvedRemote.positionSec,
              queueCount: resolvedRemote.queue.length,
              sourceLabel:
                mergedResult.remoteCheckpointOffer.deviceLabel || "Another device",
            });
          }
        }

        // Only push if local outbox had pending edits or forcePush requested
        if (!needsPush) {
          syncedRevisionRef.current = remoteState.revision;
          saveLastSyncedRevision(remoteState.revision);
        }
      } else {
        // Remote library file doesn't exist yet: seed safely if user has local data or pending edits
        needsPush =
          localState.favorites.length > 0 ||
          localState.playlists.length > 0 ||
          pendingOps.length > 0 ||
          Boolean(opts?.forcePush);
      }

      if (needsPush) {
        const putRes = await fetch("/api/library", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedRevision: data.library ? expectedRevision : undefined,
            favorites: stateToPush.favorites,
            favoriteTombstones: stateToPush.favoriteTombstones,
            playlists: stateToPush.playlists,
            playlistTombstones: stateToPush.playlistTombstones,
            metadataOverrides: stateToPush.metadataOverrides,
            focusProfiles: stateToPush.focusProfiles,
            lastCheckpoint: stateToPush.lastCheckpoint,
            listeningEvents: stateToPush.listeningEvents,
          }),
        });
        const putData = (await putRes.json().catch(() => ({}))) as {
          saved?: boolean;
          revision?: number;
          updatedAt?: string;
          conflict?: boolean;
          error?: string;
        };

        if (putRes.status === 409 && putData.conflict) {
          // Concurrent remote write occurred between GET and PUT: retry merge once after brief delay
          syncRetryCountRef.current += 1;
          const delay = computeSyncBackoffMs(syncRetryCountRef.current);
          syncRetryTimerRef.current = setTimeout(() => {
            void syncWithCloudRef.current({ forcePush: true });
          }, Math.min(delay, 2500));
          setSyncStatus((prev) => ({
            ...prev,
            state: "syncing",
            pendingCount: pendingOps.length,
          }));
          return;
        }

        if (!putRes.ok || !putData.saved) {
          const msg = formatSyncError(putData.error);
          setCloudSyncError(msg);
          syncRetryCountRef.current += 1;
          const delay = computeSyncBackoffMs(syncRetryCountRef.current);
          syncRetryTimerRef.current = setTimeout(() => {
            void syncWithCloudRef.current({ forcePush: true });
          }, delay);
          setSyncStatus((prev) => ({
            ...prev,
            state: "failed",
            pendingCount: pendingOps.length,
            errorMessage: msg,
          }));
          return;
        }

        const newRev =
          typeof putData.revision === "number"
            ? putData.revision
            : expectedRevision + 1;
        syncedRevisionRef.current = newRev;
        saveLastSyncedRevision(newRev);
        await clearOutboxOperations(pendingOps.map((op) => op.opId));
      }

      cloudHydratedRef.current = true;
      syncRetryCountRef.current = 0;
      setCloudSyncError("");
      lastCloudSyncAtRef.current = Date.now();
      const remainingOps = await listPendingOutboxOperations();
      setSyncStatus({
        state: detectedConflicts.length > 0 ? "conflict" : "synced",
        lastSyncedAt: new Date().toISOString(),
        pendingCount: remainingOps.length,
        revision: syncedRevisionRef.current,
        errorMessage: null,
        conflicts: detectedConflicts,
      });
    } catch {
      const offlineNow = typeof navigator !== "undefined" && !navigator.onLine;
      const opsNow = await listPendingOutboxOperations();
      if (!offlineNow) {
        syncRetryCountRef.current += 1;
        const delay = computeSyncBackoffMs(syncRetryCountRef.current);
        syncRetryTimerRef.current = setTimeout(() => {
          void syncWithCloudRef.current({ forcePush: opsNow.length > 0 });
        }, delay);
      }
      setCloudSyncError(
        offlineNow ? "" : "Network error while syncing with Google Drive"
      );
      setSyncStatus((prev) => ({
        ...prev,
        state: offlineNow ? "pending_offline" : "failed",
        pendingCount: opsNow.length,
        errorMessage: offlineNow
          ? null
          : "Network error while syncing. Will retry automatically.",
      }));
    } finally {
      syncInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    syncWithCloudRef.current = syncWithCloud;
  }, [syncWithCloud]);

  const scheduleCloudSync = useCallback(
    (
      domain: "favorites" | "playlists" | "metadataOverrides" | "focusProfiles",
      entityId: string,
      action: "upsert" | "delete"
    ) => {
      void enqueueSyncOperation({
        deviceId: getOrCreateDeviceId(),
        domain,
        entityId,
        action,
        baseRevision: syncedRevisionRef.current,
      }).then(async () => {
        const ops = await listPendingOutboxOperations();
        const offlineNow = typeof navigator !== "undefined" && !navigator.onLine;
        setSyncStatus((prev) => ({
          ...prev,
          pendingCount: ops.length,
          state:
            prev.state === "not_configured"
              ? "not_configured"
              : offlineNow
              ? "pending_offline"
              : prev.state,
        }));
      });

      if (!cloudSyncEnabled) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void syncWithCloud({ forcePush: true });
      }, 650);
    },
    [cloudSyncEnabled, syncWithCloud]
  );

  const loadCloudLibrary = useCallback(async () => {
    await syncWithCloud();
  }, [syncWithCloud]);

  const handleResolveSyncConflict = useCallback(
    (
      conflict: SyncConflictItem,
      choice: "keep_local" | "keep_remote" | "keep_both"
    ) => {
      const resolved = applyConflictResolution(
        playlistsRef.current,
        tombstonesRef.current.playlists,
        conflict,
        choice
      );
      setPlaylists(resolved.playlists);
      savePlaylists(resolved.playlists);
      tombstonesRef.current = {
        ...tombstonesRef.current,
        playlists: resolved.tombstones,
      };
      saveStoredTombstones(tombstonesRef.current);
      setSyncStatus((prev) => {
        const nextConflicts = prev.conflicts.filter(
          (c) => c.conflictId !== conflict.conflictId
        );
        return {
          ...prev,
          conflicts: nextConflicts,
          state: nextConflicts.length > 0 ? "conflict" : "syncing",
        };
      });
      scheduleCloudSync("playlists", conflict.entityId, "upsert");
    },
    [scheduleCloudSync]
  );

  useEffect(() => {
    if (unlocked) {
      void syncDriveTracks();
      void loadCloudLibrary();
    }
  }, [unlocked, syncDriveTracks, loadCloudLibrary]);

  // Auto-sync playlists & favorites when returning to the app or regaining connectivity
  useEffect(() => {
    if (!unlocked) return;
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (saveTimerRef.current) return;
      if (Date.now() - lastCloudSyncAtRef.current < 10000) return;
      void syncWithCloud();
    };
    const onOnline = () => {
      void syncWithCloud({ forcePush: true });
    };
    const onOffline = () => {
      void listPendingOutboxOperations().then((ops) => {
        setSyncStatus((prev) => ({
          ...prev,
          pendingCount: ops.length,
          state:
            prev.state === "not_configured"
              ? "not_configured"
              : "pending_offline",
        }));
      });
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [unlocked, syncWithCloud]);

  // Keep <audio> element volume & playback speed synced
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
      const el = audioRef.current as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      if ("preservesPitch" in el) el.preservesPitch = true;
      if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = true;
    }
  }, [playbackRate]);

  // Sleep timer countdown with gentle 5s fade-out
  useEffect(() => {
    if (sleepRemainingSec === null) return;
    if (sleepRemainingSec === 5) {
      audioEngine.fadeTo(0.02, 4.8);
    }
    if (sleepRemainingSec <= 0) {
      if (audioRef.current) audioRef.current.pause();
      audioEngine.resetGain();
      setIsPlaying(false);
      setSleepRemainingSec(null);
      setStatusMsg("Sleep timer paused playback");
      setTimeout(() => setStatusMsg(""), 3000);
      return;
    }
    const id = setInterval(() => {
      setSleepRemainingSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => clearInterval(id);
  }, [sleepRemainingSec]);

  // Derived track filtering
  // Phase 5 (FR-10): Non-destructive track metadata overrides (user override > Drive filename)
  const effectiveTracks: EffectiveTrack[] = useMemo(() => {
    const overrideMap = new Map(
      metadataOverrides.map((ov) => [ov.trackId, ov])
    );
    return tracks.map((t) => resolveEffectiveTrack(t, overrideMap.get(t.id)));
  }, [tracks, metadataOverrides]);

  const effectiveTrackMap = useMemo(
    () => new Map(effectiveTracks.map((t) => [t.id, t])),
    [effectiveTracks]
  );

  const getTracksForFilter = useCallback(
    (filterId: string): EffectiveTrack[] => {
      if (filterId === "all") return effectiveTracks;
      if (filterId === "fav") {
        const favSet = new Set(favorites);
        return effectiveTracks.filter((t) => favSet.has(t.id));
      }
      if (filterId === "recent") {
        const ordered: EffectiveTrack[] = [];
        for (const id of listeningStats.recentIds) {
          const match = effectiveTrackMap.get(id);
          if (match) ordered.push(match);
        }
        return ordered;
      }
      if (filterId === "most") {
        return effectiveTracks
          .filter((t) => (listeningStats.playCounts[t.id] || 0) > 0)
          .sort(
            (a, b) =>
              (listeningStats.playCounts[b.id] || 0) -
              (listeningStats.playCounts[a.id] || 0)
          );
      }
      const pl = playlists.find((p) => p.id === filterId);
      if (!pl) return effectiveTracks;
      const ordered: EffectiveTrack[] = [];
      for (const id of pl.trackIds) {
        const match = effectiveTrackMap.get(id);
        if (match) ordered.push(match);
      }
      return ordered;
    },
    [effectiveTracks, effectiveTrackMap, favorites, playlists, listeningStats]
  );

  const isCustomPlaylistView = useMemo(
    () => playlists.some((p) => p.id === activeFilter),
    [playlists, activeFilter]
  );
  const isSmartStatsView = activeFilter === "recent" || activeFilter === "most";

  const effectiveSortMode: TrackSortKey =
    sortMode === "custom" && !isCustomPlaylistView ? "recent" : sortMode;

  const visibleTracks = useMemo(() => {
    const base = artistFilter ? effectiveTracks : getTracksForFilter(activeFilter);
    const artistNorm = artistFilter ? artistFilter.trim().toLowerCase() : "";
    const afterArtist = artistNorm
      ? base.filter((t) => t.artist.trim().toLowerCase() === artistNorm)
      : base;

    const afterOffline = offlineOnly
      ? afterArtist.filter((t) => offlineIds.includes(t.id))
      : afterArtist;

    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? afterOffline.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            formatTrackTitle(t.title, cleanTitles).toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.name.toLowerCase().includes(q)
        )
      : [...afterOffline];

    if (
      (effectiveSortMode === "custom" && isCustomPlaylistView && !artistNorm) ||
      (isSmartStatsView && !artistNorm)
    ) {
      return filtered;
    }

    filtered.sort((a, b) => {
      const titleA = formatTrackTitle(a.title, cleanTitles);
      const titleB = formatTrackTitle(b.title, cleanTitles);
      if (effectiveSortMode === "recent") {
        const ta = Date.parse(a.createdTime || a.modifiedTime || "") || 0;
        const tb = Date.parse(b.createdTime || b.modifiedTime || "") || 0;
        if (tb !== ta) return tb - ta;
        return titleA.localeCompare(titleB, undefined, { sensitivity: "base" });
      }
      if (effectiveSortMode === "artist") {
        const cmp = a.artist.localeCompare(b.artist, undefined, {
          sensitivity: "base",
        });
        if (cmp !== 0) return cmp;
        return titleA.localeCompare(titleB, undefined, { sensitivity: "base" });
      }
      return titleA.localeCompare(titleB, undefined, { sensitivity: "base" });
    });

    return filtered;
  }, [
    getTracksForFilter,
    effectiveTracks,
    activeFilter,
    artistFilter,
    offlineOnly,
    offlineIds,
    searchQuery,
    effectiveSortMode,
    isCustomPlaylistView,
    isSmartStatsView,
    cleanTitles,
  ]);

  const totalPages = Math.max(1, Math.ceil(visibleTracks.length / TRACKS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = (safePage - 1) * TRACKS_PER_PAGE;
  const paginatedTracks = useMemo(
    () => visibleTracks.slice(pageStartIdx, pageStartIdx + TRACKS_PER_PAGE),
    [visibleTracks, pageStartIdx]
  );

  // Reset to page 1 when switching playlist, nav filter, artist filter, sort mode, or search query
  useEffect(() => {
    setCurrentPage(1);
  }, [activeFilter, artistFilter, searchQuery, activeNav, sortMode]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [sortMenuOpen]);

  const handleSortChange = (next: TrackSortKey) => {
    setSortMode(next);
    saveSortMode(next);
    setSortMenuOpen(false);
  };

  const goToPage = (page: number) => {
    const next = Math.min(Math.max(1, page), totalPages);
    setCurrentPage(next);
    tracklistTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const shelfItems: ShelfPlaylistItem[] = useMemo(() => {
    const builtIn: ShelfPlaylistItem[] = [
      {
        id: "all",
        name: "All Tracks",
        trackCount: tracks.length,
        theme: JACKET_THEMES.midnight,
        isCustom: false,
      },
      {
        id: "fav",
        name: "Favorites",
        trackCount: getTracksForFilter("fav").length,
        theme: JACKET_THEMES.coastal,
        isCustom: false,
      },
    ];
    const custom: ShelfPlaylistItem[] = playlists.map((p) => ({
      id: p.id,
      name: p.name,
      trackCount: getTracksForFilter(p.id).length,
      theme: JACKET_THEMES[p.theme] || JACKET_THEMES.dune,
      coverImage: p.coverImage,
      isCustom: true,
    }));
    return [...builtIn, ...custom];
  }, [tracks.length, playlists, getTracksForFilter]);

  const activeListTitle = useMemo(() => {
    if (artistFilter) return artistFilter;
    if (activeFilter === "recent") return "Recently Played";
    if (activeFilter === "most") return "Most Played";
    const found = shelfItems.find((i) => i.id === activeFilter);
    return found ? found.name : "All Tracks";
  }, [shelfItems, activeFilter, artistFilter]);

  const persistPlaybackProgress = useCallback(
    (track: DriveTrack | null, time: number, force = false) => {
      if (!track || !resumeEnabled) return;
      // Checkpoint every 10 seconds while playing, or immediately on pause/seek/track-change/hide
      if (!force && Math.abs(time - lastSavedTimeRef.current) < 10) return;
      lastSavedTimeRef.current = time;
      const safeTime = Math.max(0, Math.floor(time));

      // Keep v1 localStorage key updated for safe backward compatibility
      saveLastPlayed({
        trackId: track.id,
        time: safeTime,
        filter: activeFilter,
        savedAt: Date.now(),
      });

      const queueSnapshot = (activeQueue.length > 0 ? activeQueue : [track]).slice(0, 200);
      const queueItems = createQueueItems(queueSnapshot);
      const curItem = queueItems.find((q) => q.trackId === track.id) || queueItems[0] || null;

      checkpointRevisionRef.current += 1;
      const checkpoint: PlaybackCheckpoint = {
        deviceId: getOrCreateDeviceId(),
        deviceLabel: getDeviceLabel(),
        trackId: track.id,
        positionSec: safeTime,
        sourceContext: activeFilter,
        queue: queueItems,
        currentQueueItemId: curItem?.queueItemId ?? null,
        shuffleEnabled: isShuffle,
        shuffleMode,
        shuffleSeed: shuffleSeedRef.current,
        playedInCycleIds: playedInCycleRef.current.slice(-200),
        repeatMode: isRepeat ? "one" : "off",
        playbackRate,
        updatedAt: new Date().toISOString(),
        revision: checkpointRevisionRef.current,
      };
      void savePlaybackCheckpoint(checkpoint).catch(() => {});
    },
    [
      resumeEnabled,
      activeFilter,
      activeQueue,
      isShuffle,
      shuffleMode,
      isRepeat,
      playbackRate,
    ]
  );

  const resolveAudioSrc = useCallback(async (track: DriveTrack): Promise<string> => {
    const preloadedUrl = gaplessPreloaderRef.current?.consumeIfMatches(track.id);
    if (preloadedUrl) {
      if (activeBlobUrlRef.current && activeBlobUrlRef.current !== preloadedUrl) {
        URL.revokeObjectURL(activeBlobUrlRef.current);
      }
      activeBlobUrlRef.current = preloadedUrl.startsWith("blob:") ? preloadedUrl : null;
      return preloadedUrl;
    }

    const cachedUrl = await getOfflineTrackBlobUrl(track.id);
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
    if (cachedUrl) {
      activeBlobUrlRef.current = cachedUrl;
      return cachedUrl;
    }
    return `/api/stream/${encodeURIComponent(track.id)}`;
  }, []);

  // Smart Resume (FR-01): restore full v2 session checkpoint (with v1 fallback) once Drive tracks load
  useEffect(() => {
    if (!unlocked || tracks.length === 0 || restoredLastPlayedRef.current) return;
    restoredLastPlayedRef.current = true;
    if (currentTrack || !resumeEnabled) return;

    void (async () => {
      const checkpoint = await loadLocalPlaybackCheckpoint();
      if (checkpoint) {
        const resolved = resolveCheckpointAgainstLibrary(checkpoint, tracks);
        if (!resolved || !resolved.track) return;

        if (resolved.queue.length > 0) {
          setActiveQueue(resolved.queue);
        }
        setIsShuffle(checkpoint.shuffleEnabled);
        setShuffleMode(checkpoint.shuffleMode);
        setIsRepeat(checkpoint.repeatMode === "one");
        if (checkpoint.playbackRate >= 0.75 && checkpoint.playbackRate <= 1.5) {
          setPlaybackRate(checkpoint.playbackRate);
        }
        shuffleSeedRef.current = checkpoint.shuffleSeed || shuffleSeedRef.current;
        playedInCycleRef.current = checkpoint.playedInCycleIds || [];
        checkpointRevisionRef.current = checkpoint.revision || 1;

        const resumeSec = Math.max(0, checkpoint.positionSec || 0);
        setCurrentTrack(resolved.track);
        setCurrentTime(resumeSec);
        pendingResumeTimeRef.current = resumeSec > 0 ? resumeSec : null;
        setContinueBanner({
          track: resolved.track,
          positionSec: resumeSec,
          queueCount: resolved.queue.length,
        });

        const src = await resolveAudioSrc(resolved.track);
        if (audioRef.current) {
          audioRef.current.src = src;
          audioRef.current.playbackRate = checkpoint.playbackRate || 1;
          audioRef.current.load();
          if (autoResumePlayback) {
            audioRef.current
              .play()
              .then(() => {
                setIsPlaying(true);
                setContinueBanner(null);
              })
              .catch(() => {
                // Autoplay blocked by browser: keep paused with Continue Listening card ready
              });
          }
        }
        return;
      }

      // Legacy v1 fallback if IndexedDB has no checkpoint yet
      const saved = loadLastPlayed();
      if (!saved) return;
      const matched = tracks.find((t) => t.id === saved.trackId);
      if (!matched) return;

      const resumeSec = saved.time > 0 ? saved.time : 0;
      setCurrentTrack(matched);
      setCurrentTime(resumeSec);
      pendingResumeTimeRef.current = resumeSec > 0 ? resumeSec : null;
      setContinueBanner({
        track: matched,
        positionSec: resumeSec,
        queueCount: tracks.length,
      });

      const src = await resolveAudioSrc(matched);
      if (audioRef.current) {
        audioRef.current.src = src;
        audioRef.current.load();
      }
    })();
  }, [
    unlocked,
    tracks,
    currentTrack,
    resumeEnabled,
    autoResumePlayback,
    resolveAudioSrc,
  ]);

  // Save exact checkpoint right before tab closes, hides, or switches visibility
  useEffect(() => {
    const flush = () => {
      const audio = audioRef.current;
      if (currentTrack && audio) {
        persistPlaybackProgress(currentTrack, audio.currentTime, true);
      }
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [currentTrack, persistPlaybackProgress]);

  // Playback handlers
  const playTrack = useCallback(
    (track: DriveTrack, queueSource?: DriveTrack[]) => {
      const audio = audioRef.current;
      if (!audio) return;

      if (queueSource && queueSource.length > 0) {
        setActiveQueue(queueSource);
      } else if (activeQueue.length === 0) {
        setActiveQueue(visibleTracks.length > 0 ? visibleTracks : tracks);
      }

      pendingResumeTimeRef.current = null;
      priorityNextIdsRef.current = priorityNextIdsRef.current.filter(
        (id) => id !== track.id
      );
      if (crossfadeTimerRef.current) {
        clearTimeout(crossfadeTimerRef.current);
        crossfadeTimerRef.current = null;
      }
      crossfaderRef.current?.cancel(audioRef.current, volume);
      crossfadeTriggeredForRef.current = "";
      lastAudioSecRef.current = 0;
      setLoopA(null);
      setLoopB(null);
      setContinueBanner(null);

      // Finalize previous track's ListeningEvent (FR-21) before starting next track
      const prevEvt = eventRecorderRef.current?.finalize("skipped");
      if (prevEvt) {
        void recordListeningEvent(prevEvt)
          .then(() => listPersistedListeningEvents())
          .then(setListeningEvents)
          .catch(() => {});
      }
      eventRecorderRef.current?.startAttempt(track, activeFilter);
      eventRecorderRef.current?.setPlaying(true, 0);

      // Track cycle membership for Smart Shuffle (FR-09)
      if (!playedInCycleRef.current.includes(track.id)) {
        playedInCycleRef.current = [...playedInCycleRef.current, track.id];
      }

      // Record listening stats (play count + recently played)
      setListeningStats((prev) => {
        const next: ListeningStats = {
          playCounts: {
            ...prev.playCounts,
            [track.id]: (prev.playCounts[track.id] || 0) + 1,
          },
          recentIds: [
            track.id,
            ...prev.recentIds.filter((id) => id !== track.id),
          ].slice(0, 30),
          totalListenSec: prev.totalListenSec,
        };
        saveListeningStats(next);
        return next;
      });

      setCurrentTrack(track);
      isPlayingRef.current = true;
      setIsPlaying(true);
      lastUiTimeRef.current = 0;
      setCurrentTime(0);
      setDuration(0);
      setIsBuffering(true);
      persistPlaybackProgress(track, 0, true);

      audioEngine.attach(audio);
      audioEngine.setPreset(eqPreset);

      const seq = ++playReqSeqRef.current;
      const startAudioWithSrc = (src: string) => {
        if (seq !== playReqSeqRef.current || !audioRef.current) return;
        const el = audioRef.current;
        el.src = src;
        el.playbackRate = playbackRate;
        if (crossfadeSec > 0) {
          audioEngine.fadeInFrom(0.08, Math.min(1.5, crossfadeSec));
        } else {
          audioEngine.resetGain();
        }
        el.play()
          .then(() => {
            if (seq !== playReqSeqRef.current) return;
            isPlayingRef.current = true;
            setIsPlaying(true);
            setIsBuffering(false);
          })
          .catch(() => {
            if (seq !== playReqSeqRef.current) return;
            isPlayingRef.current = false;
            setIsPlaying(false);
            setIsBuffering(false);
          });
      };

      const preloadedUrl = gaplessPreloaderRef.current?.consumeIfMatches(track.id);
      if (preloadedUrl) {
        if (activeBlobUrlRef.current && activeBlobUrlRef.current !== preloadedUrl) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
        }
        activeBlobUrlRef.current = preloadedUrl.startsWith("blob:") ? preloadedUrl : null;
        startAudioWithSrc(preloadedUrl);
      } else if (!offlineIdsRef.current.includes(track.id)) {
        if (activeBlobUrlRef.current) {
          URL.revokeObjectURL(activeBlobUrlRef.current);
          activeBlobUrlRef.current = null;
        }
        startAudioWithSrc(`/api/stream/${encodeURIComponent(track.id)}`);
      } else {
        void resolveAudioSrc(track).then(startAudioWithSrc);
      }
    },
    [
      activeQueue.length,
      activeFilter,
      visibleTracks,
      tracks,
      persistPlaybackProgress,
      resolveAudioSrc,
      eqPreset,
      playbackRate,
      crossfadeSec,
      volume,
    ]
  );

  const handleAmbientModeChange = useCallback(
    (nextMode: AmbientMode) => {
      setAmbientMode(nextMode);
      ambientEngine.setMode(nextMode, ambientVolume);
    },
    [ambientVolume]
  );

  const handleAmbientVolumeChange = useCallback((nextVol: number) => {
    setAmbientVolume(nextVol);
    saveAmbientVolume(nextVol);
    ambientEngine.setVolume(nextVol);
  }, []);

  const handleToggleTrackOffline = useCallback(
    async (track: DriveTrack) => {
      if (!offlineSupported) return;
      const existing = downloadManager.getJobForTrack(track.id);
      if (existing?.status === "completed") {
        await downloadManager.removeLocalTrack(track.id);
        setStatusMsg("Removed local offline copy");
        setTimeout(() => setStatusMsg(""), 2200);
        return;
      }
      if (existing?.status === "downloading" || existing?.status === "queued") {
        downloadManager.cancelTrack(track.id);
        setStatusMsg("Download canceled");
        setTimeout(() => setStatusMsg(""), 2000);
        return;
      }
      const res = downloadManager.enqueueTracks([track]);
      if (res.quotaBlocked > 0) {
        setStatusMsg("Offline storage soft limit reached (check Downloads)");
      } else if (res.enqueued > 0) {
        setStatusMsg(`Queued offline download: ${formatTrackTitle(track.title, cleanTitles)}`);
      }
      setTimeout(() => setStatusMsg(""), 2600);
    },
    [offlineSupported, cleanTitles]
  );

  const handleToggleCurrentTrackOffline = useCallback(async () => {
    if (!currentTrack) return;
    setSavingOfflineId(currentTrack.id);
    try {
      await handleToggleTrackOffline(currentTrack);
    } finally {
      setSavingOfflineId(null);
    }
  }, [currentTrack, handleToggleTrackOffline]);

  const handleDownloadTrackBatch = useCallback(
    (batch: DriveTrack[], label: string) => {
      if (!offlineSupported || batch.length === 0) return;
      const res = downloadManager.enqueueTracks(batch);
      if (res.quotaBlocked > 0 && res.enqueued === 0) {
        setStatusMsg("Offline storage soft limit reached (adjust limit in Downloads)");
      } else if (res.enqueued === 0) {
        setStatusMsg(`${label} already saved offline`);
      } else {
        setStatusMsg(
          `Queued ${res.enqueued} track${res.enqueued === 1 ? "" : "s"} from ${label}`
        );
      }
      setTimeout(() => setStatusMsg(""), 2800);
    },
    [offlineSupported]
  );

  const handleSaveFavoritesOffline = useCallback(async () => {
    const favTracks = tracks.filter((t) => favorites.includes(t.id));
    if (favTracks.length === 0) {
      setStatusMsg("No favorite tracks to save");
      setTimeout(() => setStatusMsg(""), 2200);
      return;
    }
    handleDownloadTrackBatch(favTracks, "Favorites");
  }, [tracks, favorites, handleDownloadTrackBatch]);

  const handleClearOffline = useCallback(async () => {
    await downloadManager.clearAllLocalDownloads();
    setStatusMsg("Cleared local offline audio copies");
    setTimeout(() => setStatusMsg(""), 2200);
  }, []);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused && !isPlayingRef.current) {
      const seq = ++playReqSeqRef.current;
      isPlayingRef.current = true;
      setIsPlaying(true);
      setContinueBanner(null);
      audioEngine.attach(audio);
      audioEngine.setPreset(eqPreset);
      audioEngine.resetGain();
      audio.playbackRate = playbackRate;
      if (!eventRecorderRef.current?.hasActiveTrack()) {
        eventRecorderRef.current?.startAttempt(currentTrack, activeFilter);
      }
      eventRecorderRef.current?.setPlaying(true, audio.currentTime);

      const startPlay = () => {
        if (seq !== playReqSeqRef.current || !audioRef.current) return;
        if (audioRef.current.readyState < 3) {
          setIsBuffering(true);
        }
        audioRef.current
          .play()
          .then(() => {
            if (seq !== playReqSeqRef.current) return;
            isPlayingRef.current = true;
            setIsPlaying(true);
            setIsBuffering(false);
          })
          .catch(() => {
            if (seq !== playReqSeqRef.current) return;
            isPlayingRef.current = false;
            setIsPlaying(false);
            setIsBuffering(false);
          });
      };

      if (!audio.src) {
        setIsBuffering(true);
        if (offlineIdsRef.current.includes(currentTrack.id)) {
          void resolveAudioSrc(currentTrack).then((src) => {
            if (seq !== playReqSeqRef.current || !audioRef.current) return;
            audioRef.current.src = src;
            startPlay();
          });
          return;
        }
        audio.src = `/api/stream/${encodeURIComponent(currentTrack.id)}`;
      }
      startPlay();
    } else {
      ++playReqSeqRef.current;
      isPlayingRef.current = false;
      audio.pause();
      setIsPlaying(false);
      setIsBuffering(false);
      eventRecorderRef.current?.setPlaying(false, audio.currentTime);
      persistPlaybackProgress(currentTrack, audio.currentTime, true);
    }
  }, [
    currentTrack,
    activeFilter,
    persistPlaybackProgress,
    resolveAudioSrc,
    eqPreset,
    playbackRate,
  ]);

  const queuePlayNext = useCallback(
    (track: DriveTrack) => {
      if (!currentTrack) {
        const nextQueue = [
          track,
          ...visibleTracks.filter((t) => t.id !== track.id),
        ];
        playTrack(track, nextQueue);
        setStatusMsg(`Playing: ${track.title}`);
        setTimeout(() => setStatusMsg(""), 2200);
        return;
      }

      if (currentTrack.id === track.id) {
        setStatusMsg("Already playing");
        setTimeout(() => setStatusMsg(""), 2000);
        return;
      }

      setActiveQueue((prev) => {
        const base =
          prev.length > 0
            ? prev
            : visibleTracks.length > 0
            ? visibleTracks
            : tracks;
        const cleaned = base.filter((t) => t.id !== track.id);
        const curIdx = cleaned.findIndex((t) => t.id === currentTrack.id);
        const insertAt = curIdx >= 0 ? curIdx + 1 : 0;
        return [
          ...cleaned.slice(0, insertAt),
          track,
          ...cleaned.slice(insertAt),
        ];
      });

      priorityNextIdsRef.current = [
        track.id,
        ...priorityNextIdsRef.current.filter((id) => id !== track.id),
      ];

      setStatusMsg(`Playing next: ${track.title}`);
      setTimeout(() => setStatusMsg(""), 2200);
    },
    [currentTrack, visibleTracks, tracks, playTrack]
  );

  const peekNextTrack = useCallback((): DriveTrack | null => {
    const q = activeQueue.length > 0 ? activeQueue : tracks;
    if (q.length === 0) return null;

    for (const nextId of priorityNextIdsRef.current) {
      if (!nextId || nextId === currentTrack?.id) continue;
      const queuedTrack = q.find((t) => t.id === nextId);
      if (queuedTrack) return queuedTrack;
    }

    if (isShuffle && q.length > 1) {
      const picked = pickNextInShuffleCycle({
        queue: q,
        currentTrackId: currentTrack?.id ?? null,
        playedInCycleIds: playedInCycleRef.current,
        mode: shuffleMode,
        seed: shuffleSeedRef.current,
        favoriteIds: new Set(favorites),
      });
      return picked?.track ?? null;
    }

    const idx = q.findIndex((t) => t.id === currentTrack?.id);
    return q[(idx + 1) % q.length] ?? null;
  }, [activeQueue, tracks, isShuffle, currentTrack?.id, shuffleMode, favorites]);

  // Invalidate gapless preload whenever queue, shuffle, or repeat rules change (FR-03)
  useEffect(() => {
    gaplessPreloaderRef.current?.clear();
  }, [activeQueue, isShuffle, shuffleMode, isRepeat, gaplessEnabled, crossfadeSec]);

  const playNext = useCallback(() => {
    const q = activeQueue.length > 0 ? activeQueue : tracks;
    if (q.length === 0) return;

    while (priorityNextIdsRef.current.length > 0) {
      const nextId = priorityNextIdsRef.current.shift();
      if (!nextId || nextId === currentTrack?.id) continue;
      const queuedTrack = q.find((t) => t.id === nextId);
      if (queuedTrack) {
        playTrack(queuedTrack, q);
        return;
      }
    }

    if (isShuffle && q.length > 1) {
      const picked = pickNextInShuffleCycle({
        queue: q,
        currentTrackId: currentTrack?.id ?? null,
        playedInCycleIds: playedInCycleRef.current,
        mode: shuffleMode,
        seed: shuffleSeedRef.current,
        favoriteIds: new Set(favorites),
      });
      if (picked) {
        shuffleSeedRef.current = picked.nextSeed;
        playedInCycleRef.current = picked.nextPlayedInCycleIds;
        playTrack(picked.track, q);
        return;
      }
    }

    const idx = q.findIndex((t) => t.id === currentTrack?.id);
    const next = q[(idx + 1) % q.length];
    playTrack(next, q);
  }, [activeQueue, tracks, isShuffle, shuffleMode, favorites, currentTrack?.id, playTrack]);

  const playPrev = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      lastUiTimeRef.current = 0;
      setCurrentTime(0);
      return;
    }
    const q = activeQueue.length > 0 ? activeQueue : tracks;
    if (q.length === 0) return;
    const idx = q.findIndex((t) => t.id === currentTrack?.id);
    const prev = q[(idx - 1 + q.length) % q.length];
    playTrack(prev, q);
  }, [activeQueue, tracks, currentTrack?.id, playTrack]);

  const handleSeek = useCallback(
    (sec: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      crossfaderRef.current?.cancel(audio, volume);
      crossfadeTriggeredForRef.current = "";
      audio.currentTime = sec;
      lastUiTimeRef.current = sec;
      setCurrentTime(sec);
      lastAudioSecRef.current = sec;
      eventRecorderRef.current?.onSeek(sec);
      if (currentTrack) {
        persistPlaybackProgress(currentTrack, sec, true);
      }
    },
    [currentTrack, persistPlaybackProgress, volume]
  );

  const handleVolumeChange = useCallback((vol: number) => {
    setVolume(vol);
    saveVolume(vol);
  }, []);

  // Register lightweight PWA service worker for standalone app install
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // Media Session API for lock screen & hardware media keys
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (!currentTrack) return;

    const activeCustomPlaylist = playlists.find((p) => p.id === activeFilter);
    const artworkSrc =
      activeCustomPlaylist?.coverImage ||
      `${window.location.origin}/icons/betimusic-512.png`;

    navigator.mediaSession.metadata = new MediaMetadata({
      title: formatTrackTitle(currentTrack.title, cleanTitles),
      artist: currentTrack.artist,
      album: activeCustomPlaylist?.name || "BetiMusic",
      artwork: [
        {
          src: artworkSrc,
          sizes: "512x512",
          type: artworkSrc.startsWith("data:image/jpeg")
            ? "image/jpeg"
            : "image/png",
        },
      ],
    });
    navigator.mediaSession.setActionHandler("play", togglePlay);
    navigator.mediaSession.setActionHandler("pause", togglePlay);
    navigator.mediaSession.setActionHandler("previoustrack", playPrev);
    navigator.mediaSession.setActionHandler("nexttrack", playNext);
  }, [currentTrack, cleanTitles, playlists, activeFilter, togglePlay, playPrev, playNext]);

  // Global keyboard shortcuts
  useEffect(() => {
    if (!unlocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA";
      if (e.key === "/" && !inInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.code === "Space" && !inInput) {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight" && !inInput && audioRef.current) {
        const dur = audioRef.current.duration || 0;
        const cur = audioRef.current.currentTime || 0;
        handleSeek(dur > 0 ? Math.min(dur, cur + 5) : cur + 5);
      } else if (e.key === "ArrowLeft" && !inInput && audioRef.current) {
        const cur = audioRef.current.currentTime || 0;
        handleSeek(Math.max(0, cur - 5));
      } else if (e.key.toLowerCase() === "f" && !inInput && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setFocusOpen((v) => !v);
      } else if (e.key === "Escape" && artistFilter && !playlistModalOpen && !assigningTrack && !settingsOpen && !addingSongsPlaylistId && !queueOpen && !focusOpen && !audioModalOpen && !statsOpen) {
        setArtistFilter(null);
      } else if (e.key === "Escape" && expandedPlaylistId && !playlistModalOpen && !assigningTrack && !settingsOpen && !addingSongsPlaylistId && !queueOpen && !focusOpen && !audioModalOpen && !statsOpen) {
        setExpandedPlaylistId(null);
        setActiveFilter("all");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    unlocked,
    togglePlay,
    handleSeek,
    artistFilter,
    expandedPlaylistId,
    playlistModalOpen,
    assigningTrack,
    settingsOpen,
    addingSongsPlaylistId,
    queueOpen,
    focusOpen,
    audioModalOpen,
    statsOpen,
  ]);

  // Playlist & Favorites mutations (FR-26 tombstones + durable outbox)
  const toggleFavorite = useCallback(
    (trackId: string) => {
      const wasFav = favoritesRef.current.includes(trackId);
      const next = wasFav
        ? favoritesRef.current.filter((id) => id !== trackId)
        : [...favoritesRef.current, trackId];
      setFavorites(next);
      saveFavorites(next);

      if (wasFav) {
        tombstonesRef.current = {
          ...tombstonesRef.current,
          favorites: {
            ...tombstonesRef.current.favorites,
            [trackId]: new Date().toISOString(),
          },
        };
      } else {
        const nextFavTombs = { ...tombstonesRef.current.favorites };
        delete nextFavTombs[trackId];
        tombstonesRef.current = {
          ...tombstonesRef.current,
          favorites: nextFavTombs,
        };
        if (downloadManager.getSnapshot().autoDownloadFavorites) {
          const match = tracksRef.current.find((t) => t.id === trackId);
          if (match) downloadManager.enqueueTracks([match]);
        }
      }
      saveStoredTombstones(tombstonesRef.current);
      scheduleCloudSync("favorites", trackId, wasFav ? "delete" : "upsert");
    },
    [scheduleCloudSync]
  );

  const activeFocusCountdown = useMemo(() => {
    if (
      focusSession.phase === "idle" ||
      focusSession.phase === "completed"
    ) {
      return null;
    }
    const ms = getFocusDisplayMs(focusSession, focusNowMs || 0);
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(
        2,
        "0"
      )}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }, [focusSession, focusNowMs]);

  const bridgeCurrentTrack = useMemo(
    () =>
      currentTrack
        ? {
            ...currentTrack,
            title: formatTrackTitle(currentTrack.title, cleanTitles),
          }
        : null,
    [currentTrack, cleanTitles]
  );

  const bridgeQueue = useMemo(
    () =>
      activeQueue.slice(0, 18).map((item) => ({
        ...item,
        title: formatTrackTitle(item.title, cleanTitles),
      })),
    [activeQueue, cleanTitles]
  );

  // Bridge live player state & commands to BetiMusic Windows Desktop Floating Island
  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;
    const isFav = Boolean(currentTrack && favorites.includes(currentTrack.id));
    const isTrackOff = Boolean(currentTrack && offlineIds.includes(currentTrack.id));
    const isSavingOff = Boolean(currentTrack && savingOfflineId === currentTrack.id);
    const structSig = [
      unlocked ? 1 : 0,
      currentTrack?.id ?? "",
      cleanTitles ? 1 : 0,
      activeQueue.length,
      activeQueue[0]?.id ?? "",
      isPlaying ? 1 : 0,
      isBuffering ? 1 : 0,
      isShuffle ? 1 : 0,
      isRepeat ? 1 : 0,
      isFav ? 1 : 0,
      volume.toFixed(2),
      sleepRemainingSec ?? "",
      ambientMode,
      ambientVolume.toFixed(2),
      offlineSupported ? 1 : 0,
      isTrackOff ? 1 : 0,
      isSavingOff ? 1 : 0,
      activeFocusCountdown ?? "",
    ].join("|");

    const now = performance.now();
    const sigChanged = structSig !== lastBridgeSigRef.current;
    if (!sigChanged && now - lastBridgePushMsRef.current < 250) {
      return;
    }
    lastBridgeSigRef.current = structSig;
    lastBridgePushMsRef.current = now;

    bridge.sendState({
      unlocked,
      currentTrack: bridgeCurrentTrack,
      queue: bridgeQueue,
      isPlaying,
      isBuffering,
      isShuffle,
      isRepeat,
      isFavorite: isFav,
      currentTime,
      duration,
      volume,
      sleepRemainingSec,
      ambientMode,
      ambientVolume,
      offlineSupported,
      isTrackOffline: isTrackOff,
      isSavingOffline: isSavingOff,
      focusCountdown: activeFocusCountdown,
    });
  }, [
    unlocked,
    currentTrack,
    cleanTitles,
    activeQueue,
    bridgeCurrentTrack,
    bridgeQueue,
    isPlaying,
    isBuffering,
    isShuffle,
    isRepeat,
    favorites,
    currentTime,
    duration,
    volume,
    sleepRemainingSec,
    ambientMode,
    ambientVolume,
    offlineSupported,
    offlineIds,
    savingOfflineId,
    activeFocusCountdown,
  ]);

  useEffect(() => {
    const bridge = getDesktopBridge();
    if (!bridge) return;

    const unsubCmd = bridge.onCommand((cmd) => {
      if (!isAllowedDesktopCommand(cmd)) return;
      switch (cmd.type) {
        case "togglePlay":
          togglePlay();
          break;
        case "next":
          playNext();
          break;
        case "prev":
          playPrev();
          break;
        case "seek":
          if (typeof cmd.payload === "number") handleSeek(cmd.payload);
          break;
        case "setVolume":
          if (typeof cmd.payload === "number") handleVolumeChange(cmd.payload);
          break;
        case "volumeUp":
          handleVolumeChange(Math.min(1, Number((volume + 0.08).toFixed(2))));
          break;
        case "volumeDown":
          handleVolumeChange(Math.max(0, Number((volume - 0.08).toFixed(2))));
          break;
        case "powerSuspend":
          if (audioRef.current && currentTrack) {
            persistPlaybackProgress(
              currentTrack,
              audioRef.current.currentTime,
              true
            );
            if (!audioRef.current.paused) {
              audioRef.current.pause();
              setIsPlaying(false);
            }
          }
          break;
        case "powerResume":
          setFocusNowMs(Date.now());
          break;
        case "toggleShuffle":
          setIsShuffle((v) => !v);
          break;
        case "toggleRepeat":
          setIsRepeat((v) => !v);
          break;
        case "toggleFavorite":
          if (currentTrack) toggleFavorite(currentTrack.id);
          break;
        case "setAmbientMode":
          if (
            cmd.payload === "off" ||
            cmd.payload === "rain" ||
            cmd.payload === "waves"
          ) {
            handleAmbientModeChange(cmd.payload);
          }
          break;
        case "setAmbientVolume":
          if (typeof cmd.payload === "number") {
            handleAmbientVolumeChange(cmd.payload);
          }
          break;
        case "setSleepTimer":
          setSleepRemainingSec(
            typeof cmd.payload === "number" ? cmd.payload * 60 : null
          );
          break;
        case "toggleOffline":
          void handleToggleCurrentTrackOffline();
          break;
        case "selectQueueTrack":
          if (typeof cmd.payload === "string") {
            const match =
              activeQueue.find((t) => t.id === cmd.payload) ||
              tracks.find((t) => t.id === cmd.payload);
            if (match) playTrack(match, activeQueue);
          }
          break;
        default:
          break;
      }
    });

    const unsubLyrics =
      bridge.onLyricsRequest && bridge.sendLyricsResponse
        ? bridge.onLyricsRequest(async (req) => {
            try {
              const res = await fetch(`/api/lyrics?${req.queryString}`, {
                cache: "no-store",
              });
              const data = await res.json();
              bridge.sendLyricsResponse?.({ reqId: req.reqId, data });
            } catch {
              bridge.sendLyricsResponse?.({
                reqId: req.reqId,
                data: { found: false, error: "Unable to load lyrics." },
              });
            }
          })
        : undefined;

    return () => {
      unsubCmd?.();
      unsubLyrics?.();
    };
  }, [
    togglePlay,
    playNext,
    playPrev,
    handleSeek,
    handleVolumeChange,
    currentTrack,
    toggleFavorite,
    handleAmbientModeChange,
    handleAmbientVolumeChange,
    handleToggleCurrentTrackOffline,
    activeQueue,
    tracks,
    playTrack,
    volume,
    persistPlaybackProgress,
  ]);

  const handleSavePlaylist = (
    name: string,
    jacketTheme: JacketThemeKey,
    existingId?: string,
    coverImage?: string
  ) => {
    const nowIso = new Date().toISOString();
    const targetId = existingId || `pl-${Date.now().toString(36)}`;
    setPlaylists((prev) => {
      let next: CustomPlaylist[];
      if (existingId) {
        next = prev.map((p) =>
          p.id === existingId
            ? { ...p, name, theme: jacketTheme, coverImage, updatedAt: nowIso }
            : p
        );
      } else {
        const newPl: CustomPlaylist = {
          id: targetId,
          name,
          theme: jacketTheme,
          trackIds: [],
          coverImage,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        next = [...prev, newPl];
      }
      savePlaylists(next);
      return next;
    });
    const nextPlTombs = { ...tombstonesRef.current.playlists };
    delete nextPlTombs[targetId];
    tombstonesRef.current = { ...tombstonesRef.current, playlists: nextPlTombs };
    saveStoredTombstones(tombstonesRef.current);
    scheduleCloudSync("playlists", targetId, "upsert");
  };

  const handleDeletePlaylist = (id: string) => {
    setPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== id);
      savePlaylists(next);
      return next;
    });
    tombstonesRef.current = {
      ...tombstonesRef.current,
      playlists: {
        ...tombstonesRef.current.playlists,
        [id]: new Date().toISOString(),
      },
    };
    saveStoredTombstones(tombstonesRef.current);
    scheduleCloudSync("playlists", id, "delete");
    if (expandedPlaylistId === id) setExpandedPlaylistId(null);
    if (activeFilter === id) setActiveFilter("all");
  };

  const toggleTrackInPlaylist = (playlistId: string, trackId: string) => {
    const nowIso = new Date().toISOString();
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        if (p.id !== playlistId) return p;
        const exists = p.trackIds.includes(trackId);
        return {
          ...p,
          trackIds: exists
            ? p.trackIds.filter((id) => id !== trackId)
            : [...p.trackIds, trackId],
          updatedAt: nowIso,
        };
      });
      savePlaylists(next);
      return next;
    });
    scheduleCloudSync("playlists", playlistId, "upsert");
  };

  const handleSelectTheme = (next: PageThemeKey) => {
    setTheme(next);
    saveTheme(next);
    document.documentElement.setAttribute("data-theme", next);
  };

  const handleToggleCleanTitles = () => {
    setCleanTitles((prev) => {
      const next = !prev;
      saveCleanTitles(next);
      return next;
    });
  };

  const handleSelectEq = (preset: EqPresetKey) => {
    setEqPreset(preset);
    saveEqPreset(preset);
    if (audioRef.current) audioEngine.attach(audioRef.current);
    audioEngine.setPreset(preset);
  };

  // Phase 3 (FR-02): Apply cached LUFS Volume Normalization gain whenever track or toggle changes
  useEffect(() => {
    let active = true;
    if (!normalizeVolume || !currentTrack) {
      audioEngine.setNormalizationGain(1);
      setNormalizationStatus(
        normalizeVolume ? "Ready · play a track to balance loudness" : ""
      );
      return;
    }
    const sourceVersion = getTrackSourceVersion(currentTrack);
    void getCachedLoudness(currentTrack.id, sourceVersion).then((rec) => {
      if (!active) return;
      if (rec && rec.status === "analyzed" && rec.integratedLufs !== null) {
        const { linearGain, appliedDb } = computeNormalizationLinearGain(
          true,
          rec
        );
        audioEngine.setNormalizationGain(linearGain);
        const sign = appliedDb >= 0 ? "+" : "";
        setNormalizationStatus(
          `${rec.integratedLufs.toFixed(1)} LUFS · ${sign}${appliedDb.toFixed(1)} dB applied`
        );
      } else {
        audioEngine.setNormalizationGain(1);
        setNormalizationStatus("Not analyzed yet · tap Analyze below");
      }
    });
    return () => {
      active = false;
    };
  }, [normalizeVolume, currentTrack]);

  // Phase 3 (FR-06): Apply saved Audio Output device once <audio> is mounted
  useEffect(() => {
    if (!audioOutputSupported || !selectedOutputId || !audioRef.current) return;
    void applyAudioOutputToElements([audioRef.current], selectedOutputId).then(
      (res) => {
        if (res.fallbackToDefault) {
          setSelectedOutputId("");
          if (res.error) {
            setStatusMsg(res.error);
            setTimeout(() => setStatusMsg(""), 3000);
          }
        } else {
          void audioEngine.setOutputSinkId(selectedOutputId);
        }
      }
    );
  }, [audioOutputSupported, selectedOutputId, unlocked]);

  // Phase 6 (FR-17): Deadline-based Focus Mode 2.0 timer (survives minimize/sleep without drift)
  const executeFocusEndAction = useCallback(
    (action: FocusEndAction) => {
      if (action === "fade_out") {
        audioEngine.fadeTo(0.02, 2.5);
        setTimeout(() => {
          if (audioRef.current) audioRef.current.pause();
          audioEngine.resetGain();
          setIsPlaying(false);
          setAmbientMode("off");
          ambientEngine.setMode("off");
        }, 2500);
      } else if (action === "pause" || action === "pause_music") {
        if (audioRef.current) audioRef.current.pause();
        setIsPlaying(false);
      } else if (action === "stop_ambient") {
        setAmbientMode("off");
        ambientEngine.setMode("off");
      } else if (action === "stop_all") {
        if (audioRef.current) audioRef.current.pause();
        setIsPlaying(false);
        setAmbientMode("off");
        ambientEngine.setMode("off");
      }
    },
    []
  );

  useEffect(() => {
    const active =
      focusSession.phase !== "idle" &&
      focusSession.phase !== "completed" &&
      !focusSession.paused;
    if (!active) return;

    const tick = () => {
      const now = Date.now();
      setFocusNowMs(now);
      setFocusSession((prev) => {
        const res = evaluateFocusTick(prev, now);
        if (res.phaseEnded) {
          saveActiveFocusSession(res.nextState);
          if (res.triggerEndAction) {
            executeFocusEndAction(prev.endAction);
            setStatusMsg("Focus session phase completed");
            setTimeout(() => setStatusMsg(""), 3500);
          }
          return res.nextState;
        }
        return prev;
      });
    };

    const id = setInterval(tick, 1000);
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [focusSession.phase, focusSession.paused, executeFocusEndAction]);

  const handleSelectCrossfade = (sec: number) => {
    const clamped = Math.max(0, Math.min(12, Math.round(sec)));
    setCrossfadeSec(clamped);
    saveCrossfadeSec(clamped);
  };

  const handleToggleCrossfadeAlbumException = () => {
    setCrossfadeAlbumException((prev) => {
      const next = !prev;
      saveCrossfadeAlbumException(next);
      return next;
    });
  };

  const handleToggleNormalizeVolume = () => {
    setNormalizeVolume((prev) => {
      const next = !prev;
      saveNormalizeVolumeEnabled(next);
      if (!next) audioEngine.setNormalizationGain(1);
      return next;
    });
  };

  const handleAnalyzeCurrentTrack = async () => {
    if (!currentTrack) return;
    setNormalizationStatus("Analyzing loudness...");
    const src = await resolveAudioSrc(currentTrack);
    const sourceVersion = getTrackSourceVersion(currentTrack);
    const rec = await analyzeTrackUrlLoudness(currentTrack.id, sourceVersion, src);
    if (rec.status === "analyzed" && rec.integratedLufs !== null) {
      const { linearGain, appliedDb } = computeNormalizationLinearGain(
        normalizeVolume,
        rec
      );
      audioEngine.setNormalizationGain(linearGain);
      const sign = appliedDb >= 0 ? "+" : "";
      setNormalizationStatus(
        `${rec.integratedLufs.toFixed(1)} LUFS · ${sign}${appliedDb.toFixed(1)} dB applied`
      );
    } else {
      setNormalizationStatus("Loudness analysis unavailable for this track");
    }
  };

  const handleSelectAudioOutput = async (deviceId: string) => {
    setSelectedOutputId(deviceId);
    saveAudioOutputId(deviceId);
    const elements: Array<HTMLMediaElement | null | undefined> = [
      audioRef.current,
      crossfaderRef.current?.getSecondaryElement(),
    ];
    const res = await applyAudioOutputToElements(elements, deviceId);
    await audioEngine.setOutputSinkId(res.fallbackToDefault ? "" : deviceId);
    if (res.fallbackToDefault) {
      setSelectedOutputId("");
      setStatusMsg(res.error || "Restored System Default audio output");
    } else {
      setStatusMsg(deviceId ? "Audio output updated" : "Using System Default output");
    }
    setTimeout(() => setStatusMsg(""), 2500);
  };

  const handleSaveMetadataOverride = async (
    trackId: string,
    patch: MetadataPatch
  ) => {
    const target = tracks.find((t) => t.id === trackId);
    await saveMetadataOverride(
      trackId,
      patch,
      target ? getTrackSourceVersion(target) : undefined
    );
    const nextAll = await loadAllMetadataOverrides();
    setMetadataOverrides(nextAll);
    scheduleCloudSync("metadataOverrides", trackId, "upsert");
    setStatusMsg("Metadata override saved");
    setTimeout(() => setStatusMsg(""), 2200);
  };

  const handleRestoreOriginalMetadata = async (trackId: string) => {
    await restoreOriginalMetadata(trackId);
    const nextAll = await loadAllMetadataOverrides();
    setMetadataOverrides(nextAll);
    scheduleCloudSync("metadataOverrides", trackId, "delete");
    setStatusMsg("Restored original Drive metadata");
    setTimeout(() => setStatusMsg(""), 2200);
  };

  const handleSaveSmartPlaylist = (name: string, trackIds: string[]) => {
    const nowIso = new Date().toISOString();
    const newPl: CustomPlaylist = {
      id: `smart-${Date.now().toString(36)}`,
      name,
      theme: "coastal",
      trackIds,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setPlaylists((prev) => {
      const next = [...prev, newPl];
      savePlaylists(next);
      return next;
    });
    scheduleCloudSync("playlists", newPl.id, "upsert");
    setStatusMsg(`Saved "${name}" (${trackIds.length} tracks)`);
    setTimeout(() => setStatusMsg(""), 2500);
  };

  const handleSelectFocusProfile = (profile: FocusProfile) => {
    setActiveFocusProfileId(profile.id);
    const nextSession = createIdleFocusSession(profile);
    setFocusSession(nextSession);
    saveActiveFocusSession(nextSession);
    handleAmbientModeChange(profile.ambientMode);
    handleVolumeChange(profile.musicVolume);
    handleAmbientVolumeChange(profile.ambientVolume);
    if (profile.playlistId) {
      const list = getTracksForFilter(profile.playlistId);
      if (list.length > 0) {
        setActiveQueue(list);
      }
    }
    setStatusMsg(`Applied Focus Profile: ${profile.name}`);
    setTimeout(() => setStatusMsg(""), 2200);
  };

  const handleSaveFocusProfile = (profile: FocusProfile) => {
    setFocusProfiles((prev) => {
      const exists = prev.some((p) => p.id === profile.id);
      const next = exists
        ? prev.map((p) => (p.id === profile.id ? profile : p))
        : [...prev, profile];
      void saveFocusProfiles(next).catch(() => {});
      return next;
    });
    setActiveFocusProfileId(profile.id);
    scheduleCloudSync("focusProfiles", profile.id, "upsert");
    setStatusMsg(`Saved profile "${profile.name}"`);
    setTimeout(() => setStatusMsg(""), 2200);
  };

  const handleDeleteFocusProfile = (profileId: string) => {
    setFocusProfiles((prev) => {
      const next = prev.filter((p) => p.id !== profileId);
      const fallback = next.length > 0 ? next : getDefaultFocusProfiles();
      void saveFocusProfiles(fallback).catch(() => {});
      if (activeFocusProfileId === profileId && fallback[0]) {
        setActiveFocusProfileId(fallback[0].id);
      }
      return fallback;
    });
    scheduleCloudSync("focusProfiles", profileId, "delete");
  };

  const handleResetFocusProfiles = () => {
    const defaults = getDefaultFocusProfiles();
    setFocusProfiles(defaults);
    void saveFocusProfiles(defaults).catch(() => {});
    setActiveFocusProfileId(defaults[0].id);
    setFocusSession(createIdleFocusSession(defaults[0]));
    setStatusMsg("Restored default focus profiles");
    setTimeout(() => setStatusMsg(""), 2200);
  };

  const handleStartFocusSession = () => {
    const now = Date.now();
    setFocusNowMs(now);
    const started = startFocusSession(focusSession, now);
    setFocusSession(started);
    saveActiveFocusSession(started);
    const profile = focusProfiles.find((p) => p.id === activeFocusProfileId);
    if (profile?.playlistId && !isPlaying) {
      const list = getTracksForFilter(profile.playlistId);
      if (list.length > 0) {
        playTrack(list[0], list);
      }
    }
  };

  const handleTogglePauseFocus = () => {
    const now = Date.now();
    setFocusNowMs(now);
    const next = togglePauseFocusSession(focusSession, now);
    setFocusSession(next);
    saveActiveFocusSession(next);
  };

  const handleExtendFocus = (minutes: number) => {
    const now = Date.now();
    setFocusNowMs(now);
    const next = extendFocusSession(focusSession, minutes, now);
    setFocusSession(next);
    saveActiveFocusSession(next);
  };

  const handleSkipFocusBreak = () => {
    const now = Date.now();
    setFocusNowMs(now);
    const next = skipFocusBreak(focusSession, now);
    setFocusSession(next);
    saveActiveFocusSession(next);
  };

  const handleUpdateDesktopConfig = useCallback((patch: DesktopConfigPatch) => {
    const clean = sanitizeDesktopConfigPatch(patch);
    if (!clean) return;
    getDesktopBridge()?.updateDesktopConfig?.(clean);
    setDesktopConfig((prev) => (prev ? { ...prev, ...clean } : prev));
  }, []);

  const handleUpdateWebIslandPrefs = useCallback(
    (patch: Partial<StoredWebIslandPrefs>) => {
      setWebIslandPrefs((prev) => {
        const next: StoredWebIslandPrefs = { ...prev, ...patch };
        saveWebIslandPrefs(next);
        return next;
      });
    },
    []
  );

  const handleResetWebIslandPosition = useCallback(() => {
    setIslandResetToken((n) => n + 1);
    setStatusMsg("Dynamic Island position reset");
    setTimeout(() => setStatusMsg(""), 2000);
  }, []);

  const handleEndFocusSession = () => {
    const profile = focusProfiles.find((p) => p.id === activeFocusProfileId);
    const idle = createIdleFocusSession(profile);
    setFocusSession(idle);
    saveActiveFocusSession(idle);
  };

  const handleSelectSpeed = (rate: number) => {
    setPlaybackRate(rate);
    savePlaybackRate(rate);
  };

  const handleSetLoopA = () => {
    const t = audioRef.current?.currentTime ?? currentTime;
    setLoopA(t);
    if (loopB !== null && loopB <= t + 0.8) setLoopB(null);
  };

  const handleSetLoopB = () => {
    if (loopA === null) return;
    const t = audioRef.current?.currentTime ?? currentTime;
    if (t > loopA + 0.8) setLoopB(t);
  };

  const handleClearLoop = () => {
    setLoopA(null);
    setLoopB(null);
  };

  const handleCycleLoop = () => {
    if (loopA === null) {
      handleSetLoopA();
    } else if (loopB === null) {
      const t = audioRef.current?.currentTime ?? currentTime;
      if (t > loopA + 0.8) {
        setLoopB(t);
      } else {
        handleClearLoop();
      }
    } else {
      handleClearLoop();
    }
  };

  const handleResetStats = () => {
    const empty: ListeningStats = {
      playCounts: {},
      recentIds: [],
      totalListenSec: 0,
    };
    setListeningStats(empty);
    saveListeningStats(empty);
    setStatusMsg("Listening history cleared");
    setTimeout(() => setStatusMsg(""), 2200);
  };

  const handleSelectArtist = (artistName: string) => {
    const trimmed = artistName.trim();
    if (!trimmed) return;
    setArtistFilter(trimmed);
    setActiveFilter("all");
    setExpandedPlaylistId(null);
    if (activeNav === "playlists") {
      setActiveNav("all");
    }
    tracklistTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleReorderPlaylistTrack = (
    playlistId: string,
    fromTrackId: string,
    toTrackId: string
  ) => {
    if (fromTrackId === toTrackId) return;
    const baseOrderIds = visibleTracks.map((t) => t.id);
    setPlaylists((prev) => {
      const next = prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const currentIds =
          effectiveSortMode === "custom" ? [...pl.trackIds] : [...baseOrderIds];
        const fromIdx = currentIds.indexOf(fromTrackId);
        const toIdx = currentIds.indexOf(toTrackId);
        if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return pl;
        const [moved] = currentIds.splice(fromIdx, 1);
        currentIds.splice(toIdx, 0, moved);
        return { ...pl, trackIds: currentIds, updatedAt: new Date().toISOString() };
      });
      savePlaylists(next);
      return next;
    });
    scheduleCloudSync("playlists", playlistId, "upsert");
    if (sortMode !== "custom") {
      setSortMode("custom");
      saveSortMode("custom");
    }
    setStatusMsg("Playlist order updated");
    setTimeout(() => setStatusMsg(""), 1800);
  };

  const handleReorderQueue = (fromIdx: number, toIdx: number) => {
    setActiveQueue((prev) => {
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= prev.length ||
        toIdx >= prev.length ||
        fromIdx === toIdx
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const handleRemoveFromQueue = (trackId: string) => {
    setActiveQueue((prev) => {
      if (prev.length <= 1 || currentTrack?.id === trackId) return prev;
      return prev.filter((t) => t.id !== trackId);
    });
  };

  const handleSaveQueueAsPlaylist = () => {
    if (activeQueue.length === 0) return;
    const stamp = new Date().toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
    const nowIso = new Date().toISOString();
    const newPl: CustomPlaylist = {
      id: `queue-${Date.now()}`,
      name: `Queue (${stamp})`,
      theme: "midnight",
      trackIds: activeQueue.map((t) => t.id),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setPlaylists((prev) => {
      const next = [...prev, newPl];
      savePlaylists(next);
      return next;
    });
    scheduleCloudSync("playlists", newPl.id, "upsert");
    setStatusMsg(`Saved "${newPl.name}" (${newPl.trackIds.length} tracks)`);
    setTimeout(() => setStatusMsg(""), 2500);
  };

  const handleBackupRestored = useCallback(
    (message: string) => {
      const restoredTheme = loadTheme();
      setTheme(restoredTheme);
      document.documentElement.setAttribute("data-theme", restoredTheme);
      setCleanTitles(loadCleanTitles());
      const restoredEq = loadEqPreset();
      setEqPreset(restoredEq);
      audioEngine.setPreset(restoredEq);
      setCrossfadeSec(loadCrossfadeSec());
      setPlaybackRate(loadPlaybackRate());
      setResumeEnabled(loadResumeEnabled());
      setAutoResumePlayback(loadAutoResumePlayback());
      setGaplessEnabled(loadGaplessEnabled());
      setShuffleMode(loadShuffleMode());
      setFavorites(loadFavorites());
      setPlaylists(loadPlaylists());
      setListeningStats(loadListeningStats());
      setStatusMsg(message);
      setTimeout(() => setStatusMsg(""), 3500);
      scheduleCloudSync("playlists", "backup_restore", "upsert");
    },
    [scheduleCloudSync]
  );

  const handleLock = async () => {
    if (audioRef.current) audioRef.current.pause();
    setIsPlaying(false);
    setAmbientMode("off");
    ambientEngine.setMode("off");
    await fetch("/api/auth", { method: "DELETE" });
    setUnlocked(false);
  };

  const handleNavSelect = (nav: NavKey) => {
    setArtistFilter(null);
    setActiveNav(nav);
    if (nav === "all") {
      setActiveFilter("all");
      setExpandedPlaylistId(null);
    } else if (nav === "fav") {
      setActiveFilter("fav");
      setExpandedPlaylistId(null);
    } else if (nav === "recent") {
      setActiveFilter("recent");
      setExpandedPlaylistId(null);
    } else if (nav === "most") {
      setActiveFilter("most");
      setExpandedPlaylistId(null);
    } else if (nav === "playlists") {
      setExpandedPlaylistId(null);
    } else if (nav === "downloads" || nav === "smart" || nav === "insights" || nav === "focus") {
      setExpandedPlaylistId(null);
    } else {
      setActiveFilter(expandedPlaylistId || "all");
    }
  };

  const handleOpenPlaylist = (id: string) => {
    const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;
    setArtistFilter(null);
    setActiveNav(isMobile ? "all" : "home");
    setActiveFilter(id);
    setExpandedPlaylistId(isMobile ? null : id);
  };

  const handlePlayAllInPlaylist = (id: string) => {
    const list = getTracksForFilter(id);
    if (list.length > 0) {
      setIsShuffle(false);
      playTrack(list[0], list);
    }
  };

  const handleToggleResumeEnabled = () => {
    setResumeEnabled((prev) => {
      const next = !prev;
      saveResumeEnabled(next);
      if (!next) setContinueBanner(null);
      return next;
    });
  };

  const handleToggleAutoResumePlayback = () => {
    setAutoResumePlayback((prev) => {
      const next = !prev;
      saveAutoResumePlayback(next);
      return next;
    });
  };

  const handleToggleGapless = () => {
    setGaplessEnabled((prev) => {
      const next = !prev;
      saveGaplessEnabled(next);
      if (!next) gaplessPreloaderRef.current?.clear();
      return next;
    });
  };

  const handleSelectShuffleMode = (mode: ShuffleMode) => {
    setShuffleMode(mode);
    saveShuffleMode(mode);
    shuffleSeedRef.current = Math.floor(Date.now() % 1_000_000) || 4242;
    playedInCycleRef.current = currentTrack ? [currentTrack.id] : [];
  };

  const handleShufflePlayInPlaylist = (id: string) => {
    const list = getTracksForFilter(id);
    if (list.length > 0) {
      const seed = Math.floor(Date.now() % 1_000_000) || 1337;
      shuffleSeedRef.current = seed;
      playedInCycleRef.current = [];
      setIsShuffle(true);
      const ordered = generateShuffleOrder({
        tracks: list,
        mode: shuffleMode,
        seed,
        favoriteIds: new Set(favorites),
      });
      playTrack(ordered[0] || list[0], list);
    }
  };

  if (!authChecked) {
    return (
      <>
        <BackdropTexture />
        <main className="relative z-10 min-h-dvh flex items-center justify-center p-4">
          <p className="text-sm font-semibold text-[var(--text-secondary)]">
            Loading BetiMusic...
          </p>
        </main>
        <AddSongsToPlaylistModal
        playlist={
          addingSongsPlaylistId
            ? playlists.find((p) => p.id === addingSongsPlaylistId) || null
            : null
        }
        allTracks={tracks}
        onClose={() => setAddingSongsPlaylistId(null)}
        onToggleTrackInPlaylist={toggleTrackInPlaylist}
      />

      <QueueModal
        open={queueOpen}
        queue={activeQueue}
        currentTrackId={currentTrack?.id || null}
        isPlaying={isPlaying}
        cleanTitles={cleanTitles}
        onClose={() => setQueueOpen(false)}
        onSelectTrack={(track) => playTrack(track, activeQueue)}
        onReorderQueue={handleReorderQueue}
        onRemoveFromQueue={handleRemoveFromQueue}
        onSaveAsPlaylist={handleSaveQueueAsPlaylist}
      />

      <MetadataEditorModal
        track={editingMetadataTrack}
        onClose={() => setEditingMetadataTrack(null)}
        onSaveSingle={handleSaveMetadataOverride}
        onRestoreOriginal={handleRestoreOriginalMetadata}
      />

      <DesktopSettingsModal
        open={desktopSettingsOpen}
        config={desktopConfig}
        onClose={() => setDesktopSettingsOpen(false)}
        onUpdate={handleUpdateDesktopConfig}
      />

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        cleanTitles={cleanTitles}
        resumeEnabled={resumeEnabled}
        autoResumePlayback={autoResumePlayback}
        gaplessEnabled={gaplessEnabled}
        shuffleMode={shuffleMode}
        crossfadeSec={crossfadeSec}
        crossfadeAlbumException={crossfadeAlbumException}
        normalizeVolume={normalizeVolume}
        normalizationStatus={normalizationStatus}
        audioOutputSupported={audioOutputSupported}
        audioOutputs={audioOutputs}
        selectedOutputId={selectedOutputId}
        isDesktopShell={isDesktopShell}
        desktopConfig={desktopConfig}
        webIslandPrefs={webIslandPrefs}
        loadingTracks={loadingTracks}
        cloudSyncEnabled={cloudSyncEnabled}
        cloudSyncError={cloudSyncError}
        syncStatus={syncStatus}
        offlineSupported={offlineSupported}
        offlineCount={offlineIds.length}
        favoritesCount={favorites.length}
        savingOfflineBatch={savingOfflineBatch}
        onClose={() => setSettingsOpen(false)}
        onSelectTheme={handleSelectTheme}
        onToggleCleanTitles={handleToggleCleanTitles}
        onToggleResumeEnabled={handleToggleResumeEnabled}
        onToggleAutoResumePlayback={handleToggleAutoResumePlayback}
        onToggleGapless={handleToggleGapless}
        onSelectShuffleMode={handleSelectShuffleMode}
        onChangeCrossfadeSec={handleSelectCrossfade}
        onToggleCrossfadeAlbumException={handleToggleCrossfadeAlbumException}
        onToggleNormalizeVolume={handleToggleNormalizeVolume}
        onAnalyzeCurrentTrack={() => void handleAnalyzeCurrentTrack()}
        onSelectAudioOutput={(id) => void handleSelectAudioOutput(id)}
        onOpenDownloads={() => handleNavSelect("downloads")}
        onOpenDesktopSettings={() => setDesktopSettingsOpen(true)}
        onUpdateDesktopConfig={handleUpdateDesktopConfig}
        onUpdateWebIslandPrefs={handleUpdateWebIslandPrefs}
        onResetWebIslandPosition={handleResetWebIslandPosition}
        onBackupRestored={handleBackupRestored}
        onResolveSyncConflict={handleResolveSyncConflict}
        onSync={() => {
          void syncDriveTracks();
          void syncWithCloud({ forcePush: true });
        }}
        onSaveFavoritesOffline={() => void handleSaveFavoritesOffline()}
        onClearOffline={() => void handleClearOffline()}
        onLock={() => void handleLock()}
      />
    </>
    );
  }

  if (!unlocked) {
    return (
      <>
        <BackdropTexture />
        <PinGate pinLength={pinLength} onUnlocked={() => setUnlocked(true)} />
        <AddSongsToPlaylistModal
        playlist={
          addingSongsPlaylistId
            ? playlists.find((p) => p.id === addingSongsPlaylistId) || null
            : null
        }
        allTracks={tracks}
        onClose={() => setAddingSongsPlaylistId(null)}
        onToggleTrackInPlaylist={toggleTrackInPlaylist}
      />

      <QueueModal
        open={queueOpen}
        queue={activeQueue}
        currentTrackId={currentTrack?.id || null}
        isPlaying={isPlaying}
        cleanTitles={cleanTitles}
        onClose={() => setQueueOpen(false)}
        onSelectTrack={(track) => playTrack(track, activeQueue)}
        onReorderQueue={handleReorderQueue}
        onRemoveFromQueue={handleRemoveFromQueue}
        onSaveAsPlaylist={handleSaveQueueAsPlaylist}
      />

      <MetadataEditorModal
        track={editingMetadataTrack}
        onClose={() => setEditingMetadataTrack(null)}
        onSaveSingle={handleSaveMetadataOverride}
        onRestoreOriginal={handleRestoreOriginalMetadata}
      />

      <DesktopSettingsModal
        open={desktopSettingsOpen}
        config={desktopConfig}
        onClose={() => setDesktopSettingsOpen(false)}
        onUpdate={handleUpdateDesktopConfig}
      />

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        cleanTitles={cleanTitles}
        resumeEnabled={resumeEnabled}
        autoResumePlayback={autoResumePlayback}
        gaplessEnabled={gaplessEnabled}
        shuffleMode={shuffleMode}
        crossfadeSec={crossfadeSec}
        crossfadeAlbumException={crossfadeAlbumException}
        normalizeVolume={normalizeVolume}
        normalizationStatus={normalizationStatus}
        audioOutputSupported={audioOutputSupported}
        audioOutputs={audioOutputs}
        selectedOutputId={selectedOutputId}
        isDesktopShell={isDesktopShell}
        desktopConfig={desktopConfig}
        webIslandPrefs={webIslandPrefs}
        loadingTracks={loadingTracks}
        cloudSyncEnabled={cloudSyncEnabled}
        cloudSyncError={cloudSyncError}
        syncStatus={syncStatus}
        offlineSupported={offlineSupported}
        offlineCount={offlineIds.length}
        favoritesCount={favorites.length}
        savingOfflineBatch={savingOfflineBatch}
        onClose={() => setSettingsOpen(false)}
        onSelectTheme={handleSelectTheme}
        onToggleCleanTitles={handleToggleCleanTitles}
        onToggleResumeEnabled={handleToggleResumeEnabled}
        onToggleAutoResumePlayback={handleToggleAutoResumePlayback}
        onToggleGapless={handleToggleGapless}
        onSelectShuffleMode={handleSelectShuffleMode}
        onChangeCrossfadeSec={handleSelectCrossfade}
        onToggleCrossfadeAlbumException={handleToggleCrossfadeAlbumException}
        onToggleNormalizeVolume={handleToggleNormalizeVolume}
        onAnalyzeCurrentTrack={() => void handleAnalyzeCurrentTrack()}
        onSelectAudioOutput={(id) => void handleSelectAudioOutput(id)}
        onOpenDownloads={() => handleNavSelect("downloads")}
        onOpenDesktopSettings={() => setDesktopSettingsOpen(true)}
        onUpdateDesktopConfig={handleUpdateDesktopConfig}
        onUpdateWebIslandPrefs={handleUpdateWebIslandPrefs}
        onResetWebIslandPosition={handleResetWebIslandPosition}
        onBackupRestored={handleBackupRestored}
        onResolveSyncConflict={handleResolveSyncConflict}
        onSync={() => {
          void syncDriveTracks();
          void syncWithCloud({ forcePush: true });
        }}
        onSaveFavoritesOffline={() => void handleSaveFavoritesOffline()}
        onClearOffline={() => void handleClearOffline()}
        onLock={() => void handleLock()}
      />
    </>
    );
  }

  return (
    <>
      <BackdropTexture />

      {/* Hidden HTML5 Audio Engine */}
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const t = el.currentTime;
          const dur = el.duration || 0;
          if (t === 0 || Math.abs(t - lastUiTimeRef.current) >= 0.25) {
            lastUiTimeRef.current = t;
            setCurrentTime(t);
          }
          persistPlaybackProgress(currentTrack, t, false);

          // 1. A-B Section Loop
          if (loopA !== null && loopB !== null && t >= loopB) {
            el.currentTime = loopA;
            lastUiTimeRef.current = loopA;
            setCurrentTime(loopA);
            lastAudioSecRef.current = loopA;
            return;
          }

          // 2. Accumulate accurate listening time (FR-21 recorder + legacy aggregate)
          if (!el.paused) {
            eventRecorderRef.current?.onProgress(t, Date.now(), dur);
          }
          if (!el.paused && t > lastAudioSecRef.current) {
            const delta = t - lastAudioSecRef.current;
            if (delta > 0 && delta < 3) {
              listenAccumRef.current += delta;
              if (listenAccumRef.current >= 5) {
                const addSec = Math.round(listenAccumRef.current);
                listenAccumRef.current = 0;
                setListeningStats((prev) => {
                  const next: ListeningStats = {
                    ...prev,
                    totalListenSec: prev.totalListenSec + addSec,
                  };
                  saveListeningStats(next);
                  return next;
                });
              }
            }
          }
          lastAudioSecRef.current = t;

          // 2b. Gapless Preload of next track (FR-03; mutually exclusive with crossfade)
          if (
            gaplessEnabled &&
            crossfadeSec === 0 &&
            !isRepeat &&
            loopB === null &&
            dur > 8 &&
            (dur - t <= 20 || t / dur >= 0.55)
          ) {
            const upcoming = peekNextTrack();
            if (
              upcoming &&
              upcoming.id !== currentTrack?.id &&
              gaplessPreloaderRef.current &&
              gaplessPreloaderRef.current.getPreparedTrackId() !== upcoming.id
            ) {
              void gaplessPreloaderRef.current.preload(upcoming, async (tr) => {
                const offlineUrl = await getOfflineTrackBlobUrl(tr.id);
                return offlineUrl || `/api/stream/${encodeURIComponent(tr.id)}`;
              });
            }
          }

          // 3. True Dual-Deck Equal-Power Crossfade (FR-04) with album-sequential exception
          if (
            crossfadeSec > 0 &&
            !isRepeat &&
            loopB === null &&
            currentTrack &&
            dur > 6 &&
            crossfadeTriggeredForRef.current !== currentTrack.id
          ) {
            const upcoming = peekNextTrack();
            const curEff = effectiveTrackMap.get(currentTrack.id);
            const upEff = upcoming ? effectiveTrackMap.get(upcoming.id) : undefined;
            const effCrossfade = upcoming
              ? computeEffectiveCrossfadeSec({
                  requestedSec: crossfadeSec,
                  outgoingDurationSec: dur,
                  incomingDurationSec: upcoming.durationSec,
                  sameAlbumException: crossfadeAlbumException,
                  outgoingAlbum: curEff?.album,
                  incomingAlbum: upEff?.album,
                })
              : 0;

            if (effCrossfade > 0 && dur - t <= effCrossfade && upcoming && upcoming.id !== currentTrack.id) {
              crossfadeTriggeredForRef.current = currentTrack.id;
              const fadeDur = Math.max(0.5, Math.min(effCrossfade, dur - t));
              void resolveAudioSrc(upcoming).then((incomingSrc) => {
                if (!audioRef.current || !crossfaderRef.current) return;
                void crossfaderRef.current.startOverlap({
                  primaryEl: audioRef.current,
                  incomingTrackId: upcoming.id,
                  incomingSrc,
                  durationSec: fadeDur,
                  targetVolume: volume,
                  playbackRate,
                  sinkId: selectedOutputId || undefined,
                  onComplete: (handoffSec) => {
                    pendingResumeTimeRef.current = handoffSec;
                    playTrack(upcoming, activeQueue.length > 0 ? activeQueue : tracks);
                  },
                  onCancel: () => {
                    audioEngine.fadeTo(0.04, fadeDur);
                    if (crossfadeTimerRef.current) clearTimeout(crossfadeTimerRef.current);
                    crossfadeTimerRef.current = setTimeout(() => {
                      crossfadeTimerRef.current = null;
                      playNext();
                    }, Math.max(350, Math.round((fadeDur - 0.15) * 1000)));
                  },
                });
              });
            }
          }
        }}
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration || 0;
          setDuration(dur);
          if (pendingResumeTimeRef.current !== null && dur > 0) {
            const target = Math.min(
              pendingResumeTimeRef.current,
              Math.max(0, dur - 2)
            );
            e.currentTarget.currentTime = target;
            lastUiTimeRef.current = target;
            setCurrentTime(target);
            pendingResumeTimeRef.current = null;
          }
        }}
        onPlaying={() => {
          setIsBuffering(false);
          isPlayingRef.current = true;
          setIsPlaying(true);
          eventRecorderRef.current?.setBuffering(false, audioRef.current?.currentTime);
        }}
        onWaiting={() => {
          setIsBuffering(true);
          eventRecorderRef.current?.setBuffering(true, audioRef.current?.currentTime);
        }}
        onCanPlay={() => {
          setIsBuffering(false);
          eventRecorderRef.current?.setBuffering(false, audioRef.current?.currentTime);
        }}
        onEnded={() => {
          const completedEvt = eventRecorderRef.current?.finalize("completed");
          if (completedEvt) {
            void recordListeningEvent(completedEvt)
              .then(() => listPersistedListeningEvents())
              .then(setListeningEvents)
              .catch(() => {});
          }
          if (isRepeat && audioRef.current) {
            if (currentTrack) {
              eventRecorderRef.current?.startAttempt(currentTrack, activeFilter);
              eventRecorderRef.current?.setPlaying(true, 0);
            }
            audioRef.current.currentTime = 0;
            void audioRef.current.play();
          } else {
            playNext();
          }
        }}
      />

      <div className="relative z-10 min-h-dvh lg:h-dvh lg:overflow-hidden flex flex-col lg:flex-row w-full">
        {/* ==================== DESKTOP SLIM LEFT RAIL & CLEAN MOBILE HEADER ==================== */}
        <aside
          className="lg:w-64 shrink-0 lg:h-dvh lg:overflow-hidden lg:border-r border-[var(--hairline)] lg:bg-[var(--sidebar-bg)] px-4 sm:px-6 lg:px-5 pt-4 pb-1 lg:py-5 flex flex-col justify-between gap-4"
        >
          <div className="flex flex-col min-h-0 flex-1">
            <div className="flex items-center justify-between gap-2 lg:pb-5 lg:border-b border-[var(--hairline)]">
              <div className="flex items-center gap-3">
                <span
                  className="flex items-center justify-center shrink-0 text-[var(--nav-active-bg)]"
                  aria-hidden="true"
                >
                  <BetiMascot pose="sparkle" width={48} height={40} />
                </span>
                <span className="heading-tight text-lg font-extrabold text-[var(--text-primary)]">
                  BetiMusic
                </span>
              </div>

              {/* Minimal Mobile Header Action: Settings only */}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Open settings"
                className="lg:hidden min-h-[42px] min-w-[42px] rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
              >
                <SettingsIcon size={18} />
              </button>
            </div>

            {/* Desktop Primary Navigation */}
            <nav aria-label="Main navigation" className="hidden lg:flex mt-5 flex-col gap-1">
              {(
                [
                  { id: "home", label: "Home", icon: <HomeIcon /> },
                  { id: "all", label: "All Tracks", icon: <TracksIcon /> },
                  { id: "fav", label: "Favorites", icon: <HeartIcon /> },
                  { id: "downloads", label: "Downloads", icon: <DownloadIcon size={15} /> },
                ] as const
              ).map((item) => {
                const active = activeNav === item.id;
                const dlBadge =
                  downloadSnapshot.activeCount + downloadSnapshot.queuedCount > 0
                    ? `${downloadSnapshot.activeCount + downloadSnapshot.queuedCount}↓`
                    : offlineIds.length > 0
                    ? String(offlineIds.length)
                    : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavSelect(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={`min-h-[40px] px-3.5 rounded-xl text-sm font-semibold text-left flex items-center justify-between gap-2.5 transition-colors ${
                      active
                        ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                        : "bg-transparent text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {item.icon}
                      {item.label}
                    </span>
                    {item.id === "fav" && (
                      <span className="text-xs font-bold tabular-nums opacity-85">
                        {favorites.length}
                      </span>
                    )}
                    {item.id === "downloads" && dlBadge && (
                      <span className="text-xs font-bold tabular-nums opacity-85">
                        {dlBadge}
                      </span>
                    )}
                  </button>
                );
              })}

              {/* Smart Playlists, Focus 2.0 & Insights Navigation (Phases 5 & 6) */}
              <div className="pt-2 mt-1 border-t border-[var(--hairline)] flex flex-col gap-1">
                <button
                  type="button"
                  onClick={() => handleNavSelect("smart")}
                  aria-current={activeNav === "smart" ? "page" : undefined}
                  className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold text-left flex items-center justify-between transition-colors ${
                    activeNav === "smart"
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                      : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <span>Smart Playlists</span>
                  <span className="text-[10px] opacity-75">8</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavSelect("focus")}
                  aria-current={activeNav === "focus" ? "page" : undefined}
                  className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold text-left flex items-center justify-between transition-colors ${
                    activeNav === "focus"
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                      : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <span>Focus Timer</span>
                  {focusSession.phase !== "idle" &&
                    focusSession.phase !== "completed" && (
                      <span className="text-[10px] font-bold tabular-nums">
                        {Math.ceil(
                          getFocusDisplayMs(focusSession, focusNowMs || 0) /
                            60000
                        )}
                        m
                      </span>
                    )}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavSelect("insights")}
                  aria-current={activeNav === "insights" ? "page" : undefined}
                  className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold text-left flex items-center justify-between transition-colors ${
                    activeNav === "insights"
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                      : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <span>Insights</span>
                  {listeningEvents.length > 0 && (
                    <span className="tabular-nums opacity-80">
                      {listeningEvents.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavSelect("recent")}
                  aria-current={activeNav === "recent" ? "page" : undefined}
                  className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold text-left flex items-center justify-between transition-colors ${
                    activeNav === "recent"
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                      : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <span>Recently Played</span>
                  {listeningStats.recentIds.length > 0 && (
                    <span className="tabular-nums opacity-80">
                      {listeningStats.recentIds.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavSelect("most")}
                  aria-current={activeNav === "most" ? "page" : undefined}
                  className={`min-h-[34px] px-3.5 rounded-xl text-xs font-semibold text-left flex items-center justify-between transition-colors ${
                    activeNav === "most"
                      ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shadow-sm"
                      : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <span>Most Played</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatsOpen(true)}
                  className="min-h-[34px] px-3.5 rounded-xl text-xs font-semibold text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center justify-between transition-colors"
                >
                  <span>Wrapped Stats</span>
                  <span className="text-[10px] opacity-75">&rsaquo;</span>
                </button>
              </div>
            </nav>

            {/* Desktop Custom Playlists */}
            <div className="hidden lg:flex lg:flex-col min-h-0 flex-1 mt-6 pt-5 border-t border-[var(--hairline)]">
              <div className="flex items-center justify-between px-2 mb-2 shrink-0">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Playlists
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlaylist(null);
                    setPlaylistModalOpen(true);
                  }}
                  aria-label="Create new playlist"
                  className="min-h-[36px] min-w-[36px] rounded-lg text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                >
                  +
                </button>
              </div>
              <ul className="space-y-1 overflow-y-auto shelf-scroll pr-0.5 flex-1 min-h-0" role="list">
                {playlists.map((p) => {
                  const active = activeFilter === p.id;
                  const count = getTracksForFilter(p.id).length;
                  return (
                    <li key={p.id} className="flex items-center gap-1 group">
                      <button
                        type="button"
                        onClick={() => handleOpenPlaylist(p.id)}
                        style={
                          active
                            ? { backgroundColor: "var(--surface-hover)" }
                            : undefined
                        }
                        className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl text-xs font-semibold text-left text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center justify-between transition-colors"
                      >
                        <span className="truncate">{p.name}</span>
                        <span className="tabular-nums text-[var(--text-secondary)]">
                          {count}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPlaylist(p);
                          setPlaylistModalOpen(true);
                        }}
                        aria-label={`Edit playlist ${p.name}`}
                        title={`Edit ${p.name}`}
                        className="min-h-[36px] min-w-[32px] rounded-lg text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] opacity-70 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                      >
                        &hellip;
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {/* Desktop Footer: Drive Refresh */}
          <div className="hidden lg:flex items-center justify-between pt-4 border-t border-[var(--hairline)] text-xs text-[var(--text-secondary)]">
            <span>{cloudSyncEnabled ? "Drive Synced" : "Google Drive"}</span>
            <button
              type="button"
              disabled={loadingTracks}
              onClick={() => {
                void syncDriveTracks();
                void loadCloudLibrary();
              }}
              className="min-h-[34px] px-2.5 rounded-lg subtle-btn font-semibold transition-colors inline-flex items-center gap-1.5"
            >
              <SyncIcon size={12} />
              Refresh
            </button>
          </div>
        </aside>

        {/* ==================== OPEN MAIN CANVAS ==================== */}
        <main
          className={`flex-1 min-w-0 lg:h-dvh lg:overflow-hidden px-4 sm:px-8 lg:px-10 py-4 pt-4 pb-36 lg:pb-5 flex flex-col gap-6 ${
            isDesktopShell ? "lg:pt-7" : "lg:pt-16"
          }`}
        >
          {/* Minimal Modern Header */}
          <header className="relative z-30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-baseline gap-3 min-w-0">
              <h1 className="heading-tight text-2xl sm:text-[28px] font-extrabold text-[var(--text-primary)] truncate">
                {activeNav === "home"
                  ? "Home"
                  : activeNav === "fav"
                  ? "Favorites"
                  : activeNav === "recent"
                  ? "Recently Played"
                  : activeNav === "most"
                  ? "Most Played"
                  : activeNav === "playlists"
                  ? "Playlists"
                  : activeNav === "downloads"
                  ? "Downloads"
                  : activeNav === "smart"
                  ? "Smart Playlists"
                  : activeNav === "insights"
                  ? "Insights"
                  : activeNav === "focus"
                  ? "Focus Mode"
                  : "All Tracks"}
              </h1>
              <span
                role="status"
                className="text-xs font-medium text-[var(--text-secondary)] truncate"
              >
                {statusMsg || `${tracks.length} ${tracks.length === 1 ? "track" : "tracks"}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {minimalistUi && (
                <button
                  type="button"
                  onClick={() => setMinimalistUi(false)}
                  className="min-h-[38px] px-3 rounded-full bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold shrink-0"
                >
                  Exit Minimalist
                </button>
              )}

              {/* Sleek Pill Search */}
              <div className="min-w-[180px] flex-1 sm:flex-initial sm:w-60 relative">
                <label htmlFor="track-search" className="sr-only">
                  Search tracks
                </label>
                <input
                  ref={searchInputRef}
                  id="track-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tracks..."
                  className="w-full min-h-[42px] pl-10 pr-10 py-1.5 rounded-full subtle-btn text-sm placeholder:text-[var(--text-secondary)]"
                />
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none">
                  <SearchIcon />
                </span>
                {!searchQuery && (
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline-flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 rounded-md border border-[var(--hairline)] text-[10px] font-bold text-[var(--text-secondary)] pointer-events-none"
                  >
                    /
                  </kbd>
                )}
              </div>

              <button
                type="button"
                onClick={() => setFocusOpen(true)}
                aria-label="Open fullscreen focus lyrics mode"
                title="Focus Mode (F)"
                className="flex min-h-[42px] px-3 rounded-full subtle-btn items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
              >
                <span>Focus</span>
              </button>

              <button
                type="button"
                onClick={() => setAudioModalOpen(true)}
                aria-label="Open EQ, crossfade, speed and A-B loop controls"
                title="Sound: EQ, Crossfade, Speed, A-B Loop"
                className="relative flex min-h-[42px] px-3 rounded-full subtle-btn items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
              >
                <span>EQ</span>
                {(eqPreset !== "normal" ||
                  playbackRate !== 1 ||
                  loopA !== null) && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#6F9FC8]"
                    aria-hidden="true"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setStatsOpen(true)}
                aria-label="Open listening wrapped stats"
                title="Listening Stats"
                className="flex lg:hidden min-h-[42px] px-3 rounded-full subtle-btn items-center justify-center text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
              >
                Stats
              </button>

              <button
                type="button"
                onClick={() => setQueueOpen(true)}
                aria-label="Open Up Next queue"
                title="Up Next Queue"
                className="flex min-h-[42px] px-3 rounded-full subtle-btn items-center justify-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
              >
                <PlayNextIcon size={15} />
                <span className="hidden sm:inline">Queue</span>
                {activeQueue.length > 0 && (
                  <span className="text-[10px] font-bold tabular-nums opacity-80">
                    {activeQueue.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Open settings"
                title="Settings"
                className="hidden lg:flex min-h-[42px] min-w-[42px] rounded-full subtle-btn items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors shrink-0"
              >
                <SettingsIcon size={17} />
              </button>
            </div>
          </header>

          {/* Smart Resume: Continue Listening Card (FR-01 — shown only when a saved session is waiting) */}
          {continueBanner && !isPlaying && (activeNav === "home" || activeNav === "all") && (
            <section
              aria-label="Continue listening"
              className="shrink-0 rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] px-4 py-2.5 flex items-center justify-between gap-3"
            >
              <div className="min-w-0 flex items-center gap-3">
                <span className="text-[10.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] shrink-0">
                  Continue
                </span>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate">
                    {formatTrackTitle(continueBanner.track.title, cleanTitles)}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] truncate">
                    {continueBanner.track.artist} &middot;{" "}
                    {String(Math.floor(continueBanner.positionSec / 60)).padStart(2, "0")}:
                    {String(Math.floor(continueBanner.positionSec % 60)).padStart(2, "0")}
                    {continueBanner.queueCount > 1
                      ? ` · ${continueBanner.queueCount} in queue`
                      : ""}
                    {continueBanner.sourceLabel
                      ? ` · from ${continueBanner.sourceLabel}`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => togglePlay()}
                  className="min-h-[34px] px-3.5 rounded-xl bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:opacity-90"
                >
                  <PlayIcon size={11} />
                  <span>Resume</span>
                </button>
                <button
                  type="button"
                  onClick={() => setContinueBanner(null)}
                  aria-label="Dismiss continue listening"
                  className="min-h-[34px] min-w-[34px] rounded-xl subtle-btn text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  &times;
                </button>
              </div>
            </section>
          )}

          {/* Playlist Shelf (Desktop horizontal square scroll only; mobile uses Playlists tab) */}
          {activeNav === "home" && !minimalistUi && (
            <div className="hidden lg:block">
              <PlaylistShelf
                items={shelfItems}
                expandedId={expandedPlaylistId}
                isPlaying={isPlaying}
                onOpenPlaylist={handleOpenPlaylist}
                onCloseExpanded={() => {
                  setExpandedPlaylistId(null);
                  setActiveFilter("all");
                }}
                onPlayAll={handlePlayAllInPlaylist}
                onShufflePlay={handleShufflePlayInPlaylist}
                onAddSongs={(id) => setAddingSongsPlaylistId(id)}
                onEditPlaylist={(id) => {
                  const found = playlists.find((p) => p.id === id) || null;
                  setEditingPlaylist(found);
                  setPlaylistModalOpen(true);
                }}
              />
            </div>
          )}

          {/* Dedicated Playlists Directory View (mobile Playlists tab) */}
          {activeNav === "playlists" && (
            <section aria-label="Manage playlists" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="heading-tight text-base font-bold text-[var(--text-secondary)]">
                  Your Playlists ({playlists.length})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlaylist(null);
                    setPlaylistModalOpen(true);
                  }}
                  style={{
                    backgroundColor: "var(--nav-active-bg)",
                    color: "var(--nav-active-text)",
                  }}
                  className="min-h-[40px] px-4 rounded-xl text-xs font-bold"
                >
                  + New Playlist
                </button>
              </div>

              {playlists.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--text-secondary)]">
                  No playlists yet. Tap + New Playlist to create one.
                </div>
              ) : (
                <ul className="space-y-2.5" role="list">
                  {playlists.map((pl) => {
                    const count = getTracksForFilter(pl.id).length;
                    const spec = JACKET_THEMES[pl.theme] || JACKET_THEMES.dune;
                    return (
                      <li
                        key={pl.id}
                        className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-3.5 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenPlaylist(pl.id)}
                          className="min-h-[44px] flex-1 min-w-0 text-left flex items-center gap-3"
                        >
                          {pl.coverImage ? (
                            <img
                              src={pl.coverImage}
                              alt=""
                              width={40}
                              height={40}
                              className="w-10 h-10 rounded-xl shrink-0 object-cover border border-white/20 shadow-sm"
                            />
                          ) : (
                            <span
                              className="w-10 h-10 rounded-xl shrink-0 border border-white/20 shadow-sm"
                              style={{ background: spec.bg }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="min-w-0">
                            <span className="block text-sm font-bold text-[var(--text-primary)] truncate">
                              {pl.name}
                            </span>
                            <span className="block text-xs text-[var(--text-secondary)]">
                              {count} {count === 1 ? "track" : "tracks"}
                            </span>
                          </span>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setAddingSongsPlaylistId(pl.id)}
                            className="min-h-[38px] px-3 rounded-xl subtle-btn text-xs font-bold"
                          >
                            + Songs
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlaylist(pl);
                              setPlaylistModalOpen(true);
                            }}
                            aria-label={`Edit playlist ${pl.name}`}
                            className="min-h-[38px] px-2.5 rounded-xl subtle-btn text-xs font-bold"
                          >
                            Edit
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* Offline Downloads Manager View (FR-25) */}
          {activeNav === "downloads" && (
            <div className="flex-1 min-h-0 overflow-y-auto shelf-scroll pr-1">
              <DownloadsView
                snapshot={downloadSnapshot}
                tracks={tracks}
                cleanTitles={cleanTitles}
                offlineOnly={offlineOnly}
                offlineSupported={offlineSupported}
                onToggleOfflineOnly={() => setOfflineOnly((v) => !v)}
                onToggleAutoFavorites={() =>
                  downloadManager.setAutoDownloadFavorites(
                    !downloadSnapshot.autoDownloadFavorites
                  )
                }
                onChangeSoftLimitMb={(mb) => downloadManager.setSoftLimitMb(mb)}
                onPlayTrack={(track) => playTrack(track, tracks)}
                onCancelTrack={(trackId) => downloadManager.cancelTrack(trackId)}
                onRetryTrack={(trackId) => downloadManager.retryTrack(trackId)}
                onRemoveTrack={(trackId) =>
                  void downloadManager.removeLocalTrack(trackId)
                }
                onClearAll={() => void handleClearOffline()}
              />
            </div>
          )}

          {/* Smart Playlists View (FR-08) */}
          {activeNav === "smart" && (
            <div className="flex-1 min-h-0 overflow-y-auto shelf-scroll pr-1">
              <SmartPlaylistsView
                tracks={effectiveTracks}
                events={listeningEvents}
                favoriteIds={favorites}
                cleanTitles={cleanTitles}
                currentTrackId={currentTrack?.id || null}
                onPlayTracks={(list, shuffle) => {
                  if (list.length === 0) return;
                  setIsShuffle(shuffle);
                  const pick = shuffle
                    ? generateShuffleOrder({
                        tracks: list,
                        mode: shuffleMode,
                        seed: Math.floor(Date.now() % 1_000_000) || 1337,
                        favoriteIds: new Set(favorites),
                      })[0] || list[0]
                    : list[0];
                  playTrack(pick, list);
                }}
                onPlaySingleTrack={(track, queue) => playTrack(track, queue)}
                onSaveAsPlaylist={handleSaveSmartPlaylist}
              />
            </div>
          )}

          {/* Listening Insights View (FR-21) */}
          {activeNav === "insights" && (
            <div className="flex-1 min-h-0 overflow-y-auto shelf-scroll pr-1">
              <InsightsView
                events={listeningEvents}
                tracks={effectiveTracks}
                cleanTitles={cleanTitles}
                legacyStats={listeningStats}
                onPlayTrack={(track) => playTrack(track, effectiveTracks)}
              />
            </div>
          )}

          {/* Focus Mode 2.0 & Focus Profiles View (FR-17, FR-18) */}
          {activeNav === "focus" && (
            <div className="flex-1 min-h-0 overflow-y-auto shelf-scroll pr-1">
              <FocusPanelView
                profiles={focusProfiles}
                activeProfileId={activeFocusProfileId}
                session={focusSession}
                nowMs={focusNowMs || 0}
                playlists={playlists}
                ambientMode={ambientMode}
                musicVolume={volume}
                ambientVolume={ambientVolume}
                minimalistUi={minimalistUi}
                onSelectProfile={handleSelectFocusProfile}
                onSaveProfile={handleSaveFocusProfile}
                onDeleteProfile={handleDeleteFocusProfile}
                onResetDefaultProfiles={handleResetFocusProfiles}
                onChangeMode={(mode: FocusTimerMode) => {
                  const next = { ...focusSession, mode };
                  setFocusSession(next);
                  saveActiveFocusSession(next);
                }}
                onChangeFocusMinutes={(mins: number) => {
                  const next = { ...focusSession, focusMinutes: mins };
                  setFocusSession(next);
                  saveActiveFocusSession(next);
                }}
                onChangeEndAction={(action: FocusEndAction) => {
                  const next = { ...focusSession, endAction: action };
                  setFocusSession(next);
                  saveActiveFocusSession(next);
                }}
                onChangeAmbientMode={handleAmbientModeChange}
                onChangeMusicVolume={handleVolumeChange}
                onChangeAmbientVolume={handleAmbientVolumeChange}
                onToggleMinimalistUi={() => setMinimalistUi((v) => !v)}
                onStart={handleStartFocusSession}
                onTogglePause={handleTogglePauseFocus}
                onExtend={handleExtendFocus}
                onSkipBreak={handleSkipFocusBreak}
                onEnd={handleEndFocusSession}
                onOpenFullscreenLyrics={() => setFocusOpen(true)}
              />
            </div>
          )}

          {/* Tracklist Section with Loading, Error, Setup, and Empty States (R-27) */}
          {activeNav !== "playlists" &&
            activeNav !== "downloads" &&
            activeNav !== "smart" &&
            activeNav !== "insights" &&
            activeNav !== "focus" && (
          <section ref={tracklistTopRef} aria-label="Tracklist" className="flex-1 min-h-0 flex flex-col scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-2 border-b border-[var(--hairline)] shrink-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {artistFilter && (
                  <span
                    style={{
                      backgroundColor: "var(--nav-active-bg)",
                      color: "var(--nav-active-text)",
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
                  >
                    <span>Artist</span>
                    <button
                      type="button"
                      onClick={() => setArtistFilter(null)}
                      aria-label={`Clear artist filter ${artistFilter}`}
                      className="w-4 h-4 rounded-full bg-black/15 hover:bg-black/25 flex items-center justify-center leading-none"
                    >
                      &times;
                    </button>
                  </span>
                )}
                <h2 className="heading-tight text-lg font-bold text-[var(--text-primary)] truncate">
                  {activeNav !== "home" && !artistFilter && !isCustomPlaylistView
                    ? "Tracks"
                    : activeListTitle}
                </h2>
                <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums shrink-0">
                  {visibleTracks.length}{" "}
                  {visibleTracks.length === 1 ? "track" : "tracks"}
                </span>
                {isCustomPlaylistView && !artistFilter && !searchQuery.trim() && visibleTracks.length > 1 && (
                  <span className="hidden sm:inline text-[11px] text-[var(--text-secondary)] opacity-70">
                    &middot; Drag rows to reorder
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto max-w-full">
                {offlineSupported && (offlineIds.length > 0 || offlineOnly) && (
                  <button
                    type="button"
                    onClick={() => setOfflineOnly((v) => !v)}
                    aria-pressed={offlineOnly}
                    style={
                      offlineOnly
                        ? {
                            backgroundColor: "var(--nav-active-bg)",
                            color: "var(--nav-active-text)",
                          }
                        : undefined
                    }
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                      offlineOnly ? "font-bold shadow-sm" : "subtle-btn text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Offline Only ({offlineIds.length})
                  </button>
                )}

                {visibleTracks.length > 0 && (
                  <>
                    <div ref={sortMenuRef} className="relative inline-flex items-center">
                      <button
                        type="button"
                        aria-label="Sort tracks"
                        aria-haspopup="listbox"
                        aria-expanded={sortMenuOpen}
                        onClick={() => setSortMenuOpen((v) => !v)}
                        className="min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                      >
                        <span>
                          {effectiveSortMode === "custom"
                            ? "Playlist Order"
                            : effectiveSortMode === "title"
                            ? "A-Z"
                            : effectiveSortMode === "artist"
                            ? "Artist"
                            : "Recent"}
                        </span>
                        <svg
                          width={12}
                          height={12}
                          viewBox="0 0 16 16"
                          fill="none"
                          aria-hidden="true"
                          className={`text-[var(--text-secondary)] transition-transform duration-150 ${
                            sortMenuOpen ? "rotate-180" : ""
                          }`}
                        >
                          <path
                            d="M4 6l4 4 4-4"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </button>

                      {sortMenuOpen && (
                        <div
                          role="listbox"
                          aria-label="Sort tracks by"
                          className="modal-glass absolute right-0 top-full mt-1.5 z-30 min-w-[156px] rounded-2xl p-1.5 shadow-[0_18px_36px_-10px_rgba(0,0,0,0.45)] space-y-0.5"
                        >
                          {(
                            [
                              ...(isCustomPlaylistView && !artistFilter
                                ? [{ key: "custom" as const, label: "Playlist Order" }]
                                : []),
                              { key: "recent" as const, label: "Recent" },
                              { key: "title" as const, label: "A-Z" },
                              { key: "artist" as const, label: "Artist" },
                            ]
                          ).map((opt) => {
                            const selected = effectiveSortMode === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                onClick={() => handleSortChange(opt.key)}
                                className={`w-full min-h-[34px] px-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 text-left transition-colors ${
                                  selected
                                    ? "bg-[var(--nav-active-bg)] text-[var(--nav-active-text)] font-bold"
                                    : "text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                                }`}
                              >
                                <span>{opt.label}</span>
                                {selected && (
                                  <svg
                                    width={12}
                                    height={12}
                                    viewBox="0 0 16 16"
                                    fill="none"
                                    aria-hidden="true"
                                  >
                                    <path
                                      d="M3.5 8.5L6.5 11.5L12.5 4.5"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                  </svg>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsShuffle(false);
                        playTrack(visibleTracks[0], visibleTracks);
                      }}
                      className={`min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold items-center gap-1.5 ${
                        activeNav === "home" && expandedPlaylistId
                          ? "inline-flex lg:hidden"
                          : "inline-flex"
                      }`}
                    >
                      <PlayIcon size={11} />
                      <span>Play</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsShuffle(true);
                        const pick =
                          visibleTracks[
                            Math.floor(Math.random() * visibleTracks.length)
                          ];
                        playTrack(pick, visibleTracks);
                      }}
                      className={`min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold items-center gap-1.5 ${
                        activeNav === "home" && expandedPlaylistId
                          ? "inline-flex lg:hidden"
                          : "inline-flex"
                      }`}
                    >
                      <ShuffleIcon size={13} />
                      <span>Shuffle</span>
                    </button>
                  </>
                )}

                {playlists.some((p) => p.id === activeFilter) && (
                  <>
                    {offlineSupported && visibleTracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handleDownloadTrackBatch(visibleTracks, activeListTitle)
                        }
                        title={`Download all ${visibleTracks.length} tracks in ${activeListTitle}`}
                        className="min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <DownloadIcon size={13} />
                        <span className="hidden sm:inline">Download</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setAddingSongsPlaylistId(activeFilter)}
                      style={{
                        backgroundColor: "var(--nav-active-bg)",
                        color: "var(--nav-active-text)",
                      }}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-bold ${
                        activeNav === "home" && expandedPlaylistId ? "lg:hidden" : ""
                      }`}
                    >
                      + Add Songs
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const found = playlists.find((p) => p.id === activeFilter) || null;
                        setEditingPlaylist(found);
                        setPlaylistModalOpen(true);
                      }}
                      className={`min-h-[36px] px-3 rounded-xl subtle-btn text-xs font-semibold ${
                        activeNav === "home" && expandedPlaylistId ? "lg:hidden" : ""
                      }`}
                    >
                      Edit
                    </button>
                  </>
                )}
              </div>
            </div>

            {loadingTracks ? (
              <div className="py-12 text-center space-y-2" role="status">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  Syncing your Google Drive folder...
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Reading audio files from Drive API.
                </p>
              </div>
            ) : !driveConfigured ? (
              <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface-subtle)] p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5">
                <div className="text-[var(--nav-active-bg)] shrink-0">
                  <BetiMascot pose="curious" width={68} height={50} />
                </div>
                <div className="space-y-3">
                  <h3 className="heading-tight text-base font-bold text-[var(--text-primary)]">
                    Connect Your Google Drive Folder
                  </h3>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                    Add <code className="px-1.5 py-0.5 rounded bg-black/20 text-[var(--text-primary)]">GOOGLE_DRIVE_API_KEY</code> and{" "}
                    <code className="px-1.5 py-0.5 rounded bg-black/20 text-[var(--text-primary)]">GOOGLE_DRIVE_FOLDER_ID</code> to{" "}
                    <code className="px-1.5 py-0.5 rounded bg-black/20 text-[var(--text-primary)]">.env.local</code> (or Vercel Environment Variables), share the folder as Anyone with the link (Viewer), then click Sync.
                  </p>
                  <button
                    type="button"
                    onClick={() => void syncDriveTracks()}
                    className="min-h-[44px] px-4 rounded-xl text-xs font-bold"
                    style={{
                      backgroundColor: "var(--nav-active-bg)",
                      color: "var(--nav-active-text)",
                    }}
                  >
                    Check Connection
                  </button>
                </div>
              </div>
            ) : tracksError ? (
              <div className="rounded-2xl border border-[#E07A85]/40 bg-[var(--surface-subtle)] p-6 space-y-3" role="alert">
                <h3 className="heading-tight text-base font-bold text-[var(--text-primary)]">
                  Could not load Drive tracks
                </h3>
                <p className="text-sm text-[#E07A85]">{tracksError}</p>
                <button
                  type="button"
                  onClick={() => void syncDriveTracks()}
                  className="min-h-[44px] px-4 rounded-xl subtle-btn text-xs font-bold"
                >
                  Retry Sync
                </button>
              </div>
            ) : visibleTracks.length === 0 ? (
              <div className="py-12 text-center space-y-2.5 flex flex-col items-center">
                <div className="text-[var(--nav-active-bg)] mb-1">
                  <BetiMascot
                    pose={
                      searchQuery
                        ? "curious"
                        : activeFilter === "fav"
                        ? "heart"
                        : "thumbs"
                    }
                    width={64}
                    height={46}
                  />
                </div>
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {searchQuery
                    ? `No tracks match "${searchQuery}".`
                    : activeFilter === "fav"
                    ? "No favorite tracks yet."
                    : activeFilter !== "all"
                    ? "This playlist is empty."
                    : "No audio files found in your Drive folder."}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {searchQuery
                    ? "Try a different keyword or clear the search."
                    : activeFilter === "fav"
                    ? "Tap the heart button on any track to save it here."
                    : activeFilter !== "all"
                    ? "Add songs directly from your Drive library."
                    : "Upload MP3 or M4A files to your Google Drive folder and click Sync."}
                </p>
                {!searchQuery && playlists.some((p) => p.id === activeFilter) && (
                  <button
                    type="button"
                    onClick={() => setAddingSongsPlaylistId(activeFilter)}
                    style={{
                      backgroundColor: "var(--nav-active-bg)",
                      color: "var(--nav-active-text)",
                    }}
                    className="mt-2 min-h-[42px] px-4 rounded-xl text-xs font-bold"
                  >
                    + Add Songs
                  </button>
                )}
              </div>
            ) : (
              <>
              <ul className="divide-y divide-[var(--hairline)] lg:flex-1 lg:min-h-0 lg:overflow-y-auto shelf-scroll lg:pr-1" role="list">
                {paginatedTracks.map((track, idx) => {
                  const active = currentTrack?.id === track.id;
                  const isFav = favorites.includes(track.id);
                  const trackNumber = pageStartIdx + idx + 1;
                  const shownTitle = formatTrackTitle(track.title, cleanTitles);
                  const canReorder =
                    isCustomPlaylistView && !artistFilter && !searchQuery.trim();
                  const isDropTarget =
                    canReorder &&
                    dragOverTrackId === track.id &&
                    draggingTrackId !== null &&
                    draggingTrackId !== track.id;

                  const dlJob = downloadSnapshot.jobs.find(
                    (j) => j.trackId === track.id
                  );
                  const isDownloaded =
                    dlJob?.status === "completed" ||
                    offlineIds.includes(track.id);
                  const isDownloading =
                    dlJob?.status === "downloading" ||
                    dlJob?.status === "queued";

                  return (
                    <li
                      key={track.id}
                      draggable={canReorder}
                      onDragStart={(e) => {
                        if (!canReorder) return;
                        setDraggingTrackId(track.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", track.id);
                      }}
                      onDragOver={(e) => {
                        if (!canReorder || !draggingTrackId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverTrackId !== track.id) {
                          setDragOverTrackId(track.id);
                        }
                      }}
                      onDrop={(e) => {
                        if (!canReorder) return;
                        e.preventDefault();
                        if (draggingTrackId && draggingTrackId !== track.id) {
                          handleReorderPlaylistTrack(
                            activeFilter,
                            draggingTrackId,
                            track.id
                          );
                        }
                        setDraggingTrackId(null);
                        setDragOverTrackId(null);
                      }}
                      onDragEnd={() => {
                        setDraggingTrackId(null);
                        setDragOverTrackId(null);
                      }}
                      className={`group/row track-row grid ${
                        canReorder
                          ? offlineSupported
                            ? "grid-cols-[34px_1fr_34px_34px_34px_34px] sm:grid-cols-[44px_1fr_38px_38px_38px_38px]"
                            : "grid-cols-[34px_1fr_36px_36px_36px] sm:grid-cols-[44px_1fr_40px_40px_40px]"
                          : offlineSupported
                          ? "grid-cols-[24px_1fr_34px_34px_34px_34px] sm:grid-cols-[32px_1fr_38px_38px_38px_38px]"
                          : "grid-cols-[24px_1fr_36px_36px_36px] sm:grid-cols-[32px_1fr_40px_40px_40px]"
                      } items-center gap-1 sm:gap-1.5 px-1 sm:px-3 py-1.5 rounded-xl border ${
                        isDropTarget
                          ? "border-transparent border-t-2 border-t-[var(--nav-active-bg)] bg-[var(--surface-hover)]"
                          : active
                          ? "border-transparent track-row-active my-1"
                          : "border-transparent hover:bg-[var(--surface-subtle)]"
                      } ${draggingTrackId === track.id ? "opacity-45" : ""}`}
                    >
                      <span className="text-xs font-bold text-[var(--text-secondary)] tabular-nums flex items-center gap-1">
                        {canReorder && (
                          <span
                            className="cursor-grab active:cursor-grabbing opacity-45 hover:opacity-100 select-none text-[11px]"
                            title="Drag to reorder in playlist"
                            aria-hidden="true"
                          >
                            &#8942;&#8942;
                          </span>
                        )}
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
                          String(trackNumber).padStart(2, "0")
                        )}
                      </span>

                      <div className="min-h-[44px] py-1 min-w-0 flex flex-col justify-center">
                        <button
                          type="button"
                          onClick={() => playTrack(track, visibleTracks)}
                          className="block w-full text-left text-sm font-semibold text-[var(--text-primary)] truncate hover:opacity-90"
                        >
                          {shownTitle}
                        </button>
                        <div className="flex items-center gap-1 min-w-0 text-xs text-[var(--text-secondary)]">
                          <button
                            type="button"
                            onClick={() => handleSelectArtist(track.artist)}
                            title={`Show all tracks by ${track.artist}`}
                            aria-label={`Filter by artist ${track.artist}`}
                            className="truncate text-left hover:underline hover:text-[var(--text-primary)] transition-colors"
                          >
                            {track.artist}
                          </button>
                          {offlineIds.includes(track.id) && (
                            <span className="text-[#6F9FC8] font-semibold shrink-0">
                              &bull; Offline
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const eff =
                                effectiveTrackMap.get(track.id) ||
                                resolveEffectiveTrack(track);
                              setEditingMetadataTrack(eff);
                            }}
                            title="Edit track metadata (non-destructive override)"
                            aria-label={`Edit metadata for ${shownTitle}`}
                            className="ml-1 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 text-[10.5px] font-semibold text-[var(--text-primary)] underline underline-offset-2 shrink-0 transition-opacity"
                          >
                            Edit
                          </button>
                          {activeFilter === "most" &&
                            (listeningStats.playCounts[track.id] || 0) > 0 && (
                              <span className="opacity-75 font-semibold tabular-nums shrink-0">
                                &bull; {listeningStats.playCounts[track.id]}x
                              </span>
                            )}
                        </div>
                      </div>

                      {offlineSupported && (
                        <button
                          type="button"
                          onClick={() => void handleToggleTrackOffline(track)}
                          aria-label={
                            isDownloaded
                              ? `Remove ${shownTitle} from offline storage`
                              : isDownloading
                              ? `Cancel download for ${shownTitle}`
                              : `Download ${shownTitle} for offline playback`
                          }
                          title={
                            isDownloaded
                              ? "Saved offline (click to remove local copy)"
                              : isDownloading
                              ? "Downloading... (click to cancel)"
                              : "Download for offline playback"
                          }
                          className={`min-h-[44px] min-w-[34px] sm:min-w-[38px] rounded-xl flex items-center justify-center transition-colors ${
                            isDownloaded
                              ? "text-[#6F9FC8]"
                              : isDownloading
                              ? "text-amber-300 animate-pulse"
                              : "text-[var(--text-secondary)] opacity-60 hover:opacity-100 hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                          }`}
                        >
                          {isDownloaded ? (
                            <CheckIcon size={14} />
                          ) : (
                            <DownloadIcon size={14} />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => queuePlayNext(track)}
                        aria-label={`Play ${shownTitle} next`}
                        title="Play next"
                        className="min-h-[44px] min-w-[36px] sm:min-w-[40px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] opacity-70 hover:opacity-100 hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                      >
                        <PlayNextIcon size={15} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setAssigningTrack(track)}
                        aria-label={`Add ${shownTitle} to playlist`}
                        title="Add to playlist"
                        className="min-h-[44px] min-w-[36px] sm:min-w-[40px] rounded-xl flex items-center justify-center text-sm font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                      >
                        +
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleFavorite(track.id)}
                        aria-label={
                          isFav
                            ? `Remove ${shownTitle} from favorites`
                            : `Add ${shownTitle} to favorites`
                        }
                        className={`min-h-[44px] min-w-[36px] sm:min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
                          isFav
                            ? "text-[#6F9FC8]"
                            : "text-[var(--text-secondary)] opacity-55 hover:opacity-100"
                        }`}
                      >
                        <HeartIcon filled={isFav} />
                      </button>
                    </li>
                  );
                })}
              </ul>

              {totalPages > 1 && (
                <nav
                  aria-label="Tracklist pagination"
                  className="shrink-0 mt-3 pt-3 border-t border-[var(--hairline)] flex flex-wrap items-center justify-between gap-3"
                >
                  <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                    Showing {pageStartIdx + 1}-{Math.min(pageStartIdx + TRACKS_PER_PAGE, visibleTracks.length)} of {visibleTracks.length}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => goToPage(safePage - 1)}
                      aria-label="Previous page"
                      className="min-h-[40px] px-3 rounded-xl subtle-btn text-xs font-bold transition-colors"
                    >
                      &lt; Prev
                    </button>

                    <div className="hidden sm:flex items-center gap-1">
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
                        const isCurrent = pageNum === safePage;
                        return (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => goToPage(pageNum)}
                            aria-current={isCurrent ? "page" : undefined}
                            style={
                              isCurrent
                                ? {
                                    backgroundColor: "var(--nav-active-bg)",
                                    color: "var(--nav-active-text)",
                                  }
                                : undefined
                            }
                            className={`min-h-[40px] min-w-[38px] px-2 rounded-xl text-xs font-bold tabular-nums transition-colors ${
                              isCurrent ? "shadow-sm" : "subtle-btn"
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>

                    <span className="sm:hidden text-xs font-semibold text-[var(--text-secondary)] px-2 tabular-nums">
                      {safePage} / {totalPages}
                    </span>

                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => goToPage(safePage + 1)}
                      aria-label="Next page"
                      className="min-h-[40px] px-3 rounded-xl subtle-btn text-xs font-bold transition-colors"
                    >
                      Next &gt;
                    </button>
                  </div>
                </nav>
              )}
              </>
            )}
          </section>
          )}
        </main>
      </div>

      {/* ==================== MOBILE BOTTOM NAVIGATION (3 CLEAN TABS, NO HOME) ==================== */}
      <nav
        aria-label="Mobile navigation"
        style={{ backgroundColor: "var(--mobile-bar-bg)" }}
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--hairline)] backdrop-blur-md px-2 py-1.5 flex items-center justify-around"
      >
        {(
          [
            { id: "all", label: "Tracks", icon: <TracksIcon /> },
            { id: "fav", label: "Favs", icon: <HeartIcon /> },
          ] as const
        ).map((item) => {
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavSelect(item.id)}
              aria-current={active ? "page" : undefined}
              className="min-h-[48px] min-w-[76px] px-3 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold"
              style={{
                color: active ? "#6F9FC8" : "var(--text-secondary)",
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => handleNavSelect("playlists")}
          aria-current={activeNav === "playlists" ? "page" : undefined}
          className="min-h-[48px] min-w-[68px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold"
          style={{
            color: activeNav === "playlists" ? "#6F9FC8" : "var(--text-secondary)",
          }}
        >
          <span className="text-base leading-none font-bold" aria-hidden="true">
            +
          </span>
          <span>Playlists</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavSelect("downloads")}
          aria-current={activeNav === "downloads" ? "page" : undefined}
          className="min-h-[48px] min-w-[68px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold"
          style={{
            color: activeNav === "downloads" ? "#6F9FC8" : "var(--text-secondary)",
          }}
        >
          <DownloadIcon size={15} />
          <span>Offline</span>
        </button>
      </nav>

      {/* ==================== DRAGGABLE DYNAMIC ISLAND (HIDDEN INSIDE DESKTOP SHELL) ==================== */}
      {!isDesktopShell && (
      <DynamicIsland
        currentTrack={currentTrack}
        queue={activeQueue}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        isShuffle={isShuffle}
        isRepeat={isRepeat}
        isFavorite={Boolean(currentTrack && favorites.includes(currentTrack.id))}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        sleepRemainingSec={sleepRemainingSec}
        onTogglePlay={togglePlay}
        onPrev={playPrev}
        onNext={playNext}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleShuffle={() => setIsShuffle((v) => !v)}
        onToggleRepeat={() => setIsRepeat((v) => !v)}
        onToggleFavorite={() => {
          if (currentTrack) toggleFavorite(currentTrack.id);
        }}
        onSetSleepTimer={(mins) => setSleepRemainingSec(mins ? mins * 60 : null)}
        onSelectFromQueue={(track) => playTrack(track, activeQueue)}
        onReorderQueue={handleReorderQueue}
        onRemoveFromQueue={handleRemoveFromQueue}
        onSaveQueueAsPlaylist={handleSaveQueueAsPlaylist}
        cleanTitles={cleanTitles}
        pipSupported={pipSupported}
        pipActive={Boolean(pipWindow)}
        onTogglePip={() => void handleTogglePip()}
        ambientMode={ambientMode}
        ambientVolume={ambientVolume}
        onChangeAmbientMode={handleAmbientModeChange}
        onChangeAmbientVolume={handleAmbientVolumeChange}
        offlineSupported={offlineSupported}
        isTrackOffline={Boolean(currentTrack && offlineIds.includes(currentTrack.id))}
        isSavingOffline={Boolean(currentTrack && savingOfflineId === currentTrack.id)}
        onToggleTrackOffline={() => void handleToggleCurrentTrackOffline()}
        focusCountdown={activeFocusCountdown}
        islandPreset={webIslandPrefs.miniPreset}
        islandOpacity={webIslandPrefs.opacity}
        islandSize={webIslandPrefs.sizeScale}
        resetPosToken={islandResetToken}
      />
      )}

      {/* ==================== DESKTOP ALWAYS-ON-TOP MINI WINDOW (DOCUMENT PiP) ==================== */}
      <MiniPipPlayer
        pipWindow={pipWindow}
        theme={theme}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        isShuffle={isShuffle}
        isRepeat={isRepeat}
        isFavorite={Boolean(currentTrack && favorites.includes(currentTrack.id))}
        currentTime={currentTime}
        duration={duration}
        onTogglePlay={togglePlay}
        onPrev={playPrev}
        onNext={playNext}
        onSeek={handleSeek}
        onToggleShuffle={() => setIsShuffle((v) => !v)}
        onToggleRepeat={() => setIsRepeat((v) => !v)}
        onToggleFavorite={() => {
          if (currentTrack) toggleFavorite(currentTrack.id);
        }}
      />

      {/* ==================== MODALS ==================== */}
      <PlaylistEditorModal
        open={playlistModalOpen}
        editingPlaylist={editingPlaylist}
        onClose={() => setPlaylistModalOpen(false)}
        onSave={handleSavePlaylist}
        onDelete={handleDeletePlaylist}
      />

      <AssignTrackModal
        track={assigningTrack}
        playlists={playlists}
        onClose={() => setAssigningTrack(null)}
        onToggleTrackInPlaylist={toggleTrackInPlaylist}
        onCreateNew={() => {
          setEditingPlaylist(null);
          setPlaylistModalOpen(true);
        }}
      />
      <AddSongsToPlaylistModal
        playlist={
          addingSongsPlaylistId
            ? playlists.find((p) => p.id === addingSongsPlaylistId) || null
            : null
        }
        allTracks={tracks}
        onClose={() => setAddingSongsPlaylistId(null)}
        onToggleTrackInPlaylist={toggleTrackInPlaylist}
      />

      <QueueModal
        open={queueOpen}
        queue={activeQueue}
        currentTrackId={currentTrack?.id || null}
        isPlaying={isPlaying}
        cleanTitles={cleanTitles}
        onClose={() => setQueueOpen(false)}
        onSelectTrack={(track) => playTrack(track, activeQueue)}
        onReorderQueue={handleReorderQueue}
        onRemoveFromQueue={handleRemoveFromQueue}
        onSaveAsPlaylist={handleSaveQueueAsPlaylist}
      />

      <AudioControlsModal
        open={audioModalOpen}
        eqPreset={eqPreset}
        crossfadeSec={crossfadeSec}
        playbackRate={playbackRate}
        hasTrack={Boolean(currentTrack)}
        currentTime={currentTime}
        duration={duration}
        loopA={loopA}
        loopB={loopB}
        onClose={() => setAudioModalOpen(false)}
        onSelectEq={handleSelectEq}
        onSelectCrossfade={handleSelectCrossfade}
        onSelectSpeed={handleSelectSpeed}
        onSetLoopA={handleSetLoopA}
        onSetLoopB={handleSetLoopB}
        onClearLoop={handleClearLoop}
      />

      <FocusModeModal
        open={focusOpen}
        currentTrack={currentTrack}
        quickTracks={visibleTracks.length > 0 ? visibleTracks : tracks}
        cleanTitles={cleanTitles}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        isShuffle={isShuffle}
        isRepeat={isRepeat}
        isFavorite={Boolean(currentTrack && favorites.includes(currentTrack.id))}
        currentTime={currentTime}
        duration={duration}
        ambientMode={ambientMode}
        eqPreset={eqPreset}
        playbackRate={playbackRate}
        loopA={loopA}
        loopB={loopB}
        onClose={() => setFocusOpen(false)}
        onSelectTrack={(track) =>
          playTrack(track, visibleTracks.length > 0 ? visibleTracks : tracks)
        }
        onQuickPlay={(shuffle) => {
          const list = visibleTracks.length > 0 ? visibleTracks : tracks;
          if (list.length === 0) return;
          setIsShuffle(shuffle);
          const pick = shuffle
            ? list[Math.floor(Math.random() * list.length)]
            : list[0];
          playTrack(pick, list);
        }}
        onTogglePlay={togglePlay}
        onPrev={playPrev}
        onNext={playNext}
        onSeek={handleSeek}
        onToggleShuffle={() => setIsShuffle((v) => !v)}
        onToggleRepeat={() => setIsRepeat((v) => !v)}
        onToggleFavorite={() => {
          if (currentTrack) toggleFavorite(currentTrack.id);
        }}
        onChangeAmbientMode={handleAmbientModeChange}
        onSelectArtist={handleSelectArtist}
        onOpenAudioControls={() => setAudioModalOpen(true)}
        onCycleLoop={handleCycleLoop}
      />

      <StatsModal
        open={statsOpen}
        stats={listeningStats}
        tracks={tracks}
        cleanTitles={cleanTitles}
        onClose={() => setStatsOpen(false)}
        onPlayTrack={(track) => playTrack(track, tracks)}
        onSelectArtist={handleSelectArtist}
        onOpenSmartList={(key) => handleNavSelect(key)}
        onResetStats={handleResetStats}
      />

      <MetadataEditorModal
        track={editingMetadataTrack}
        onClose={() => setEditingMetadataTrack(null)}
        onSaveSingle={handleSaveMetadataOverride}
        onRestoreOriginal={handleRestoreOriginalMetadata}
      />

      <DesktopSettingsModal
        open={desktopSettingsOpen}
        config={desktopConfig}
        onClose={() => setDesktopSettingsOpen(false)}
        onUpdate={handleUpdateDesktopConfig}
      />

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        cleanTitles={cleanTitles}
        resumeEnabled={resumeEnabled}
        autoResumePlayback={autoResumePlayback}
        gaplessEnabled={gaplessEnabled}
        shuffleMode={shuffleMode}
        crossfadeSec={crossfadeSec}
        crossfadeAlbumException={crossfadeAlbumException}
        normalizeVolume={normalizeVolume}
        normalizationStatus={normalizationStatus}
        audioOutputSupported={audioOutputSupported}
        audioOutputs={audioOutputs}
        selectedOutputId={selectedOutputId}
        isDesktopShell={isDesktopShell}
        desktopConfig={desktopConfig}
        webIslandPrefs={webIslandPrefs}
        loadingTracks={loadingTracks}
        cloudSyncEnabled={cloudSyncEnabled}
        cloudSyncError={cloudSyncError}
        syncStatus={syncStatus}
        offlineSupported={offlineSupported}
        offlineCount={offlineIds.length}
        favoritesCount={favorites.length}
        savingOfflineBatch={savingOfflineBatch}
        onClose={() => setSettingsOpen(false)}
        onSelectTheme={handleSelectTheme}
        onToggleCleanTitles={handleToggleCleanTitles}
        onToggleResumeEnabled={handleToggleResumeEnabled}
        onToggleAutoResumePlayback={handleToggleAutoResumePlayback}
        onToggleGapless={handleToggleGapless}
        onSelectShuffleMode={handleSelectShuffleMode}
        onChangeCrossfadeSec={handleSelectCrossfade}
        onToggleCrossfadeAlbumException={handleToggleCrossfadeAlbumException}
        onToggleNormalizeVolume={handleToggleNormalizeVolume}
        onAnalyzeCurrentTrack={() => void handleAnalyzeCurrentTrack()}
        onSelectAudioOutput={(id) => void handleSelectAudioOutput(id)}
        onOpenDownloads={() => handleNavSelect("downloads")}
        onOpenDesktopSettings={() => setDesktopSettingsOpen(true)}
        onUpdateDesktopConfig={handleUpdateDesktopConfig}
        onUpdateWebIslandPrefs={handleUpdateWebIslandPrefs}
        onResetWebIslandPosition={handleResetWebIslandPosition}
        onBackupRestored={handleBackupRestored}
        onResolveSyncConflict={handleResolveSyncConflict}
        onSync={() => {
          void syncDriveTracks();
          void syncWithCloud({ forcePush: true });
        }}
        onSaveFavoritesOffline={() => void handleSaveFavoritesOffline()}
        onClearOffline={() => void handleClearOffline()}
        onLock={() => void handleLock()}
      />
    </>
  );
}
