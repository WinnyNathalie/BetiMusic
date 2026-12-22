# FR-26 — Universal Dynamic Island

Run **BetiMusic Standalone.bat** on Windows 10 (build 19041 or newer) or Windows 11.
The launcher uses the .NET 8 Windows desktop runtime. Building from source requires the SDK
and may download dependencies during restore.

Standalone starts the tray and native WPF Island without constructing MainWindow or WebView2.
It hides the Island when Windows exposes no playing or paused media session. To return to
the web player, launch BetiMusic.bat or choose Open BetiMusic (online) in the tray.
Switching modes restarts the desktop process and ends any BetiMusic playback.

The Windows media broker supplies metadata, thumbnail streams and timeline. No external track
is sent to BetiMusic for artwork, lyrics, history, caching or control. Spotify and browser
traffic is independent. Normal mode can still contact the configured website even with an
external song displayed. Close independent BetiMusic tabs if avoiding all site traffic.

Normal mode prefers playing BetiMusic audio. Otherwise playing Windows sessions take priority
over paused sessions, with the current Windows session preferred on ties. Browser sessions
may identify only Chrome, Edge or Firefox. Media keys and seek depend on player support.
Play/pause, previous and next use existing global shortcuts when enabled. Per-app volume,
queue, favorites, offline downloads and lyrics are BetiMusic features.

## Smoke test

Close other media sessions and run `dotnet run --project tests/fr26` on an interactive Windows
desktop. The test creates a temporary silent WAV and exercises Windows session discovery,
WPF labels, pause, resume and timeline synchronization after seeking. It does not contact
music providers. For manual checks, play Spotify or YouTube Music and inspect the tray mode,
title, controls and process network activity. Check that standalone has no WebView2 child.
