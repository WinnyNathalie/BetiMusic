# BetiMusic FR-25 · Local-first playback

## What changed

The audit started on clean main at 58911c5. The main and resume paths in
TideApp could assign /api/stream directly when an ID was absent from the
permanent download list. DownloadManager and offlineCache also implemented
independent full downloads. The gapless preloader invalidated its own sequence
before resolving. Crossfade uses a secondary HTMLAudioElement. The audio engine
routes the primary element through Web Audio. The player controls, including
the web and WPF Islands, drive these elements through existing handlers.

Drive already returns ID, modifiedTime and size. The stream proxy authenticates,
checks library membership and forwards Range, Content-Range, Content-Length,
Accept-Ranges and upstream 416. The cover proxy reads up to the first 320 KiB
via Range. TrackArtwork was not mounted on the main list. Media Session used
custom playlist images or the app icon. Drive library JSON sync is separate
from media delivery. The previous shell worker skipped all APIs. Windows
cleared the profile HTTP DiskCache every launch.

## Playback and transfer ownership

1. After online PIN session validation, sync the Drive catalog. The last catalog
   and saved track records provide fallback if library sync fails. Preserve
   saved songs missing from the catalog.
2. Look up the current track ID and revision in the shared audio cache.
   One key holds either permanent or temporary audio. A valid permanent copy
   wins. An old permanent copy stays available offline while a newer revision
   can stream online. Refresh it explicitly in Downloads.
3. Return a Blob URL for a valid hit. The browser performs seeking locally.
   Playback, a transition or a preloader owns the URL until release. A failed
   local decoder can fall back to the network once when online.
4. On a miss, join a same-page pending download or playback capture when
   possible. Otherwise give the native player the authenticated stream URL.
   A random request token associates a worker observation with that page.
   There is no second automatic full GET. Resume without autoplay waits for a
   user action before requesting cloud audio.
5. public/sw.js passes the original request through. It reads with consumer
   backpressure, drops the buffer on cancellation and reports observed bytes
   to the requesting client. It captures at most 50 MiB per eligible response.
   A full 200 or a 206 covering bytes zero through total minus one can commit
   only after EOF and a length check. A known Drive size must also match.
   The repository writes a new status-200 response. It never puts raw 206
   responses into Cache Storage. Partial ranges are never joined. A player
   issuing only fragments may never populate the automatic cache.
6. Explicit Save Offline uses the same key, can join an active transfer and
   promotes complete temporary bytes by changing the index and saved list.
   A miss uses one metered full fetch with cancellation and size validation.
   The existing two-job manager, soft limit, favorites, playlist controls and
   stale badges remain. Removing a saved track deletes that local audio copy.
   Clear saved downloads does not clear temporary audio.

Only single byte ranges are supported. Invalid, reversed and multipart ranges
receive 416. Upstream unsatisfiable responses preserve Content-Range where
provided. Normal cloud seeking remains native. The stream response uses
private, no-store to prevent stale HTTP reuse outside the versioned media path.

## Playback source indicators

The active row, queue, mini player and compact/expanded Island display the
source assigned to the current audio element. The WPF bridge uses the
optional playbackSource field independently of isTrackOffline (save status).

- Offline (green) means playback from a permanently saved copy.
- Cached (blue) means a local temporary Blob, including reused captured bytes.
- Streaming (orange) means the current source is the cloud URL. The label
  remains until a source switch even after background capture succeeds.

The badge disappears without a resolved source and while locked. A seek or
pause alone does not change the source. Run the slow-response regression
with `$env:BETI_SLOW_TEST='1'` before `node tests/media-browser.mjs` in
PowerShell. The loopback endpoint waits 65 seconds before sending the tail.
The test checks the complete entry and a Blob replay with one request total.

## Storage, migration and recovery

| Location | Purpose |
| --- | --- |
| Cache Storage betimusic-offline-v1 | Existing /offline-audio/{encoded ID} key shared by saved and temporary audio |
| Cache Storage betimusic-art-v1 | /local-cover/{encoded ID} image responses |
| IndexedDB betimusic_media_v1, entries | key, trackId, version, size in bytes, mime, kind, cachedAt, accessed, complete, optional deferred flag |
| localStorage | betimusic_media_preferences_v1, betimusic_media_stats_v1, beti-last-library and existing saved metadata |
| betimusic-shell-v3 | Application assets and navigation fallback only |

The revision is modifiedTime plus size under the Drive ID, matching the existing
download jobs. Unknown legacy revisions have weaker change detection. No
remote metadata request is made per hit. Sync removes stale temporary media
and artwork. Deletion inference is skipped for truncated or unavailable lists.
A stale saved song is never automatically replaced by temporary audio.

Reconciliation compares keys to the index at sync, imports untagged legacy
audio as permanent in place and drops missing index entries. New responses
carry revision and initial kind headers. Saved metadata also records promotions.
Cache Storage, IDB and localStorage cannot share an atomic transaction.
An interrupted update may require another sync. Keep these stores together.
Migration was verified against synthetic legacy data. No real user profile
was opened or migrated. Existing playlist, favorites, history, theme, Focus,
EQ and synchronization schemas are unchanged.

Web Locks serialize commits including the capacity check across supporting
tabs. The fallback serializes writes within one page. Only one committing
write reserves capacity at a time, using the incoming Blob's byte size. LRU
uses accessed time and excludes protected playback and transition IDs.
Permanent audio counts toward device usage and browser quota only. Active
temporary removals are deferred to a source change or later reconciliation.
Browser quota is approximate. Automatic writes reserve 10% of origin quota
up to 5 GiB. This does not measure real disk free space. Persistence is
requested only via Settings and can be denied.

## Preferences and measurements

Open Settings → Cache. Units are binary. Automatic caching defaults on.
Temporary capacity choices are 512 MiB, 1 GiB (default), 2 GiB and 5 GiB.
The automatic file ceiling and artwork pool are each 50 MiB. Individual
images are limited to 1 MiB. No age expiry is applied.

| Mode | Behavior |
| --- | --- |
| Normal | One eligible next song can preload when gapless is on. Crossfade and gapless are mutually exclusive. |
| Balanced (default) | Prepare local next songs only. A real crossfade can start an incoming stream. |
| Data Saver | Disable speculative preloads and automatic favorite saves. Observe complete playback responses only. |
| Offline Only | Block new cloud audio, cloud analysis and downloads on misses. The Saved offline list filter independently selects permanent songs. |

A mode change preserves ongoing playback. Already open responses can finish.
Clear Temporary Cache confirms before removing temporary music and images.
The displayed reclaimed bytes exclude active items deferred until later.
Reset Cache Statistics leaves media in place.

Payload counters measure bytes read from participating responses, excluding
protocol overhead, server-to-Drive traffic, unrelated API traffic, unsupported
worker paths and some errors. Counts can include data delivered from browser
buffers. Local hits and misses count primary resolver decisions, excluding
internal reads. Prepared handoffs and same-element resumes may not register
another hit. Estimated transfer avoided sums complete file sizes at hits.
Short listens, native browser reuse and seeks make this an approximation.
No counters leave the device. Writes, failures, eviction and cleanup are local.

Artwork is extracted from already available ID3 bytes and offered to Media
Session. Custom playlist images keep priority. TrackArtwork uses lazy lookup,
in-flight sharing, a short missing-image cooldown and monogram fallback.
No new cover requests are issued for every row. The existing vinyl artwork,
mascot and native Island design remain unchanged.

## Deployment, PIN and desktop

The existing WebView2 user-data directory remains unchanged. Startup no
longer clears DiskCache. Navigation revalidates online, hashed Next static
assets are cache-first and navigation falls back to the shell after a prior
controlled visit. The worker updates without reloading active playback and
only removes older shell caches at activation. API errors are never placed
in the shell. The worker never returns saved audio by URL. A cold start
without a verifiable server session stays at the PIN gate, including offline.
Previously the presence of saved tracks could unlock the app while offline.
An already unlocked player can play local songs disconnected.
Lock BetiMusic writes betimusic_explicit_lock_v1 before attempting logout.
A previously issued cookie alone cannot reopen the UI in that profile after
an offline lock. A successful PIN submission clears the local flag. The
flag cannot revoke the server cookie while disconnected. Other open tabs
on the same origin receive the lock event through localStorage. Local browser
storage is not encrypted and the PIN protects the app interface.

## Verification

Run from the repository root in PowerShell. The standalone integration
test uses Node 24, ffmpeg and installed Chrome (override CHROME if needed).
It creates a disposable browser profile and loopback fixture server. Build
first so the UI section can serve the production HTML and assets locally.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
dotnet build desktop/BetiMusic.csproj -c Release
node tests/media-browser.mjs
```

Type checking and Next.js production build passed. ESLint reported 0 errors
and 17 warnings. Vitest passed 63 tests in 14 files. WPF Release passed with
0 warnings and 0 errors. Chrome fixture results follow.

| Scenario | Observation |
| --- | --- |
| Native reference | Two closely spaced native plays used one request under the fixture's no-store policy. This is not a historic production baseline. |
| Cold | One bytes=0- request, 193,141 payload bytes, one complete temporary entry. |
| Warm | Blob replay and seek to 6 seconds, zero additional audio requests. |
| Restart and update | Closed Chrome, reused the test profile, changed fixture HTML and worker, then sought offline with zero new audio requests. |
| Promotion and cleanup | One permanent cache key, no new audio request. |
| Concurrent play and two saves | One audio request for a second song. Concurrent and repeated artwork accesses used one image request. |
| Capacity | Test-only 0.4 MiB capacity evicted the older eligible song. Active removal deferred, permanent bytes survived. |
| Invalid input | Nonzero partial range and canceled body did not produce complete entries. Repeated legacy import, revision change and invalid replacement preserved saved audio. |
| Modes and UI | Offline Only miss and Data Saver preload produced no stream. Production UI played a local Blob, displayed storage and showed PIN for locked and offline startup. |

### Additional local checks

- The browser harness simulated a nearly exhausted origin quota. Playback
  advanced without a cache write. A 51 MiB catalog record produced a stream
  URL with capture disabled. No large payload was transferred for that check.
- With the fixture API still reporting an unlocked session, lock the player
  offline and reload online. The gate stayed closed until the simulated PIN
  submission succeeded. This checks UI gating, not a live authentication server.
- A download manager regression test failed the first replacement on purpose
  and verified that the old saved version and size remained. The next refresh
  succeeded with the new size and cleared the stale badge. Tests wait for the
  queue to drain instead of assuming completion within 120 milliseconds.
- A separate Windows smoke test used a disposable copy of the WPF host with
  a private profile, isolated mutex, muted hidden WebView2 and timed exit.
  The test did not start the tray, register hotkeys or show the floating Island.
  It served the built Next HTML, static assets, a local worker and stub APIs
  on one loopback origin. In two launches the desktop bridge and worker
  were present. One 193,141-byte Range response served both sessions.
  Replay and the second launch used Blob URLs, playback advanced past the
  six-second seek, one audio key remained, and the localStorage marker and
  diagnostics survived. Both processes exited successfully. This is separate
  from the release build check and does not certify the user's live profile.

## Limits and remaining manual checks

- No production traffic was generated to test streaming. No Vercel usage
  export or linked dashboard was available. Compare the same project, time
  interval, requests and listening workload in Vercel after an authorized
  release. Separate Fast Origin Transfer, Fast Data Transfer, covers and
  metadata. Accumulated usage remains unchanged.
- First visits before worker control, disabled workers, oversized files and
  fragmented media may stream without caching. Revisit after worker activation
  or explicitly save the track. Transfers are shared within a page and the
  worker signals progress at intervals during transfer. After 60 seconds of
  inactivity, callers stop waiting. The latest 128 pending capture tokens
  retain track metadata so late complete replies can still be validated
  and saved. Simultaneous tabs, long stalls,
  partial seeks or canceled preloads can require another request. The worker
  retains eligible chunks in memory until completion. Counted media sizes
  exclude storage engine overhead.
- Verify the full interactive desktop with BetiMusic.bat --local against a fixture
  library. Unlock, play through the end, inspect Network filtered to
  /api/stream/, replay, seek, fully exit including tray, reopen online and
  repeat. Check settings, saved badges, PIN, hotkeys and Island controls.
  Disconnect after unlock and repeat. Cold offline startup should show PIN.
- On a test profile exercise a real storage write failure, denied persistence, a file over
  50 MiB, a missing cache key, a replaced Drive file, rapid skip, output
  selection, EQ, Focus, gapless and crossfade. Change queue during preload
  and confirm the old audio element releases its source. Check animations,
  keyboard focus, themes and narrow screens. These hardware and end-to-end
  combinations were not exhaustively tested.
- Recheck an actual deployment with the same origin. Inspect fresh HTML
  and hashed assets on navigation without clearing storage or force reloading
  during playback. The fixture simulates this lifecycle only.

## Rollback

Disable automatic caching and choose Data Saver for immediate containment.
Confirm Clear Temporary Cache, switch tracks or stop and reopen, then verify
only permanent audio remains before running a pre-FR-25 client. Older clients
interpret every audio cache key as saved and their clear-all action removes
the entire shared audio cache. Export a library backup first. That backup
does not include audio bytes. Preserve the browser profile. If necessary,
unregister just the app worker and refresh online, then sync to rebuild
missing index records. Never clear site data or the WebView2 profile as a
routine recovery step. Restore the previous web and desktop builds together
only after validating the saved list.
