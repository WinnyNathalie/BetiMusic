# BetiMusic v2 — Requirements & Implementation Tracker

**Baseline Commit:** `97722a69a5d8b47984a24264d77be9f3b245d5d1` (`main`)
**Selected Scope:** 19 Functional Requirements (FR-01, FR-02, FR-03, FR-04, FR-06, FR-08, FR-09, FR-10, FR-12, FR-13, FR-14, FR-15, FR-16, FR-17, FR-18, FR-21, FR-25, FR-26, FR-27) + 14 Non-Functional Requirements (NFR-01 through NFR-14).
**Deferred (existing behavior preserved):** FR-05 Custom EQ, FR-07 Audio Visualizer, FR-11 Library Health Check, FR-19 Ambient Mixer, FR-20 Advanced Sleep Timer, FR-22 Listening Heatmap, FR-23 Monthly/Yearly Wrapped, FR-24 Focus Analytics.

## Phased Roadmap Status

| Phase | Deliverables | Requirements | Status |
|---|---|---|---|
| **Phase 0 — Foundation & Safety** | Tooling (`typecheck`, `lint`, `test` via Vitest, CI workflow), production PIN/secret fail-closed hardening & rate limiting, Drive pagination & authorized stream/cover guards, v2 schemas, IndexedDB layer (`betimusic_v2`), repository contracts, idempotent v1→v2 migration & 5-snapshot retention | NFR-01–14 foundation, FR-26/27 foundation | Completed |
| **Phase 1 — Playback & Event Core** | Extracted queue/shuffle/session controllers, wall-clock listening event recorder, gapless preloader, Smart Resume (`Continue Listening` card), Smart Shuffle (`Random / Balanced / Favorites`), Gapless Playback | FR-01, FR-09, FR-03, base FR-21 | Completed |
| **Phase 2 — Data Reliability** | Durable sync outbox, tombstones, revision/item-level merge & explicit conflict resolution in Settings (`SettingsModal`), full v2 Backup & Restore UI (`DataBackupSection` with Merge/Replace preview & 5 local safety snapshots), Offline Download Manager (`DownloadsView` with concurrency=2, progress, cancel/retry/remove, storage soft limit, per-row & playlist download) | FR-26, FR-27, FR-25, FR-01/21 sync | Completed |
| **Phase 3 — Advanced Audio** | True dual-deck equal-power Crossfade (`0–12s` + album-sequential exception), ITU-R BS.1770/EBU R128-style LUFS Volume Normalization (`-14 LUFS` target + `-1.0 dBTP` headroom limiter), Audio Output Selector (`setSinkId` capability detection + device hotplug fallback) | FR-04, FR-02, FR-06 | Completed |
| **Phase 4 — Windows Experience** | Typed versioned WebView2 bridge protocol (`protocolVersion: 2`, origin & command allowlist), Dynamic Island 2.0 (opacity `50–100%`, size scale `Compact/Normal/Large`, always-on-top, fullscreen auto-hide, click-through with `Ctrl+Alt+T` & tray recovery), Multi-Monitor DPI placement (`MonitorService`), Global Hotkeys (`HotkeyService` with conflict detection), 4 Mini Player Presets (`Minimal Pill`, `Control Bar`, `Album Card`, `Lyrics Widget`), Windows tray & power suspend/resume lifecycle | FR-12, FR-13, FR-14, FR-15, FR-16 | Completed |
| **Phase 5 — Library Intelligence** | Non-destructive Unicode-safe `MetadataOverride` editor + optional text-only MusicBrainz lookup preview & Restore Original, Smart Playlist Engine (all 8 presets: `Daily Mix`, `On Repeat`, `Recently Added`, `Forgotten Songs`, `Never Played`, `Rediscover`, `Favorite Artists`, `Discover Library`), full Listening Insights UI (period tabs, 4 KPIs, daily trend chart, top tracks/artists, completion vs skip rate, CSV export) | FR-10, FR-08, FR-21 | Completed |
| **Phase 6 — Focus & Completion** | Focus Mode 2.0 (deadline-based `Pomodoro / Custom / Continuous` timer surviving minimize/sleep without drift, configurable end-session actions, Minimalist UI toggle, compact Focus countdown badge in Web & Windows Dynamic Island), Focus Profiles CRUD (`Deep Work`, `Coding`, `Reading`, `Relax`, `Sleep` + custom profiles), automated test suite & build verification | FR-17, FR-18, NFR-01–14 | Completed |

## Security & Data Boundaries

- **Auth (NFR-06):** Production requires 4–8 digit numeric `PLAYER_PIN` (rejecting default `"1234"`) and independent `PIN_SESSION_SECRET` (`>= 32` chars, non-placeholder). Server fails closed (`503`) if misconfigured and enforces bounded per-IP login rate limiting (`429` + `Retry-After`).
- **Stream/Cover Access:** `/api/stream/[id]` and `/api/cover/[id]` verify session unlock AND configured Drive folder membership before proxying bytes, with bounded timeouts and content-type validation.
- **WebView2 Bridge Security:** Native WPF `MainWindow` enforces allowed origin host checking (`_allowedHost`, `localhost`, `127.0.0.1`), opens external links in the system browser, and validates command allowlists & config patch bounds (`src/types/bridge.ts`).
- **Data Integrity & Privacy (NFR-05, NFR-11):** Local-first storage in IndexedDB (`betimusic_v2`) with non-destructive v1 LocalStorage migration, pre-operation safety snapshots (retention: 5), zero third-party analytics telemetry, text-only optional MusicBrainz lookup (never uploads audio), and strict secret/binary exclusion in backups.

## Verification Matrix

| Check | Command / Evidence | Status |
|---|---|---|
| TypeScript strict typecheck | `npm.cmd run typecheck` (`0` errors) | Passed |
| ESLint check | `npx.cmd eslint . --quiet` (`0` errors) | Passed |
| Unit & integration test suite (12 files / 38 tests) | `npm.cmd test` (`auth`, `drive-parsing`, `backup-migration`, `shuffle-queue`, `session-resume`, `event-recorder`, `sync-conflict`, `download-manager`, `audio-advanced`, `library-intelligence`, `focus-engine`, `desktop-bridge`) | Passed |
| Next.js production build | `npm.cmd run build` | Passed |
| Windows WPF (.NET 8) Release build | `dotnet build desktop/BetiMusic.csproj -c Release` (`0` warnings, `0` errors) | Passed |
| Browser live UI smoke verification | Verified on `http://localhost:3000`: Continue Listening card, Sync Status popover, Downloads view, Smart Playlists (8 presets), Focus Timer countdown, Insights KPIs/CSV, Metadata Editor modal, Settings v2 sections | Passed |
| Physical multi-monitor DPI / hotplug & Windows sleep/wake hardware smoke | Interactive desktop hardware test on user's Windows laptop (external monitor unplug, global hotkey OS conflict check, laptop lid sleep/wake) | Pending manual hardware check |
