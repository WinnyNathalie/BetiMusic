import type {
  BackupSnapshotRecord,
  DownloadJob,
  FocusProfile,
  FocusSessionRecord,
  ListeningEvent,
  LoudnessAnalysisRecord,
  MetadataOverride,
  PlaybackCheckpoint,
  SmartPlaylistDefinition,
  SyncOperation,
} from "@/data/schemas/v2";

export interface PlaybackSessionRepository {
  get(deviceId: string): Promise<PlaybackCheckpoint | null>;
  save(checkpoint: PlaybackCheckpoint): Promise<void>;
  listAll(): Promise<PlaybackCheckpoint[]>;
}

export interface ListeningHistoryRepository {
  recordEvent(event: ListeningEvent): Promise<void>;
  listEvents(): Promise<ListeningEvent[]>;
  clearAll(): Promise<void>;
}

export interface MetadataOverrideRepository {
  get(trackId: string): Promise<MetadataOverride | null>;
  listAll(): Promise<MetadataOverride[]>;
  save(override: MetadataOverride): Promise<void>;
  remove(trackId: string): Promise<void>;
}

export interface LoudnessRepository {
  get(trackId: string): Promise<LoudnessAnalysisRecord | null>;
  save(record: LoudnessAnalysisRecord): Promise<void>;
}

export interface FocusProfileRepository {
  listAll(): Promise<FocusProfile[]>;
  save(profile: FocusProfile): Promise<void>;
  remove(profileId: string): Promise<void>;
  saveActiveSession(session: FocusSessionRecord): Promise<void>;
  getActiveSession(): Promise<FocusSessionRecord | null>;
}

export interface SmartPlaylistRepository {
  listAll(): Promise<SmartPlaylistDefinition[]>;
  save(definition: SmartPlaylistDefinition): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface OfflineTrackRepository {
  listJobs(): Promise<DownloadJob[]>;
  saveJob(job: DownloadJob): Promise<void>;
  removeJob(id: string): Promise<void>;
}

export interface SyncOutboxRepository {
  enqueue(op: SyncOperation): Promise<void>;
  listPending(): Promise<SyncOperation[]>;
  markCompleted(opId: string): Promise<void>;
  updateRetry(opId: string, retryCount: number, lastError?: string): Promise<void>;
}

export interface BackupSnapshotRepository {
  saveSnapshot(record: BackupSnapshotRecord, maxRetention?: number): Promise<void>;
  listSnapshots(): Promise<BackupSnapshotRecord[]>;
  getSnapshot(snapshotId: string): Promise<BackupSnapshotRecord | null>;
}
