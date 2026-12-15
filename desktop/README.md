# BetiMusic Desktop (Native Windows WPF + WebView2)

Ultra-lightweight Windows desktop companion for BetiMusic built with .NET 8 WPF + Microsoft Edge WebView2 (built into Windows).

- **Floating Dynamic Island** is 100% native WPF (zero extra browser process for the island, solid opaque Midnight Harbor glass, horizontal side-by-side expansion for Synced Lyrics, Ambient, Sleep, and Queue, plus drag-to-screen-edge auto-hide handle).
- **Main Window** uses a single WebView2 instance and minimizes cleanly to the Windows System Tray.

## Build & Run

```powershell
cd desktop
dotnet build -c Release
```

Then double-click `BetiMusic.bat` in the project root (or `BetiMusic.bat --local` to connect to `http://localhost:3000`).
