using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;
using BetiMusicDesktop.Services;
using Forms = System.Windows.Forms;

namespace BetiMusicDesktop;

public partial class App : System.Windows.Application
{
    private Mutex? _singleInstanceMutex;
    private EventWaitHandle? _wakeEvent;
    private MainWindow? _mainWindow;
    private IslandWindow? _islandWindow;
    private Forms.NotifyIcon? _trayIcon;
    private Forms.ToolStripMenuItem? _trayStartWinItem;
    private Forms.ToolStripMenuItem? _trayMinimalNotchItem;
    private Forms.ToolStripMenuItem? _trayStickNotchItem;
    private Forms.ToolStripMenuItem? _trayClickThroughItem;
    private HotkeyService? _hotkeyService;
    private PowerLifecycleService? _powerService;
    private bool _isQuitting;
    private bool _standalone;
    private EventWaitHandle? _standaloneEvent;
    private SystemMediaService? _media;
    private DesktopState? _webState;
    private DesktopState? _external;
    private bool _usingExternal;

    private void RenderSource()
    {
        if (_isQuitting || _islandWindow == null) return;
        bool external = _standalone || (_external != null && _webState?.IsPlaying != true &&
            (_external.IsPlaying || _webState?.CurrentTrack == null || _usingExternal));
        _usingExternal = external;
        var state = external ? _external ?? new DesktopState { External = true, Unlocked = true } : _webState;
        if (state != null) _islandWindow.UpdateState(state);
        if (_standalone) _islandWindow.SetMediaIdle(_external == null);
    }

    private void DispatchPlayer(string action, object? payload)
    {
        if (_standalone || _usingExternal) _media?.Command(action, payload);
        else _mainWindow?.DispatchCommand(action, payload);
    }

    private void SwitchMode(bool standalone)
    {
        if (_isQuitting) return;
        if (standalone == _standalone)
        {
            if (standalone) _islandWindow?.SetUserHidden(false);
            else ShowMainWindow();
            return;
        }
        QuitApp();
        System.Diagnostics.Process.Start(Environment.ProcessPath!, standalone ? "--standalone" : "");
    }

    private static readonly string LogPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "BetiMusic",
        "startup.log"
    );

    private static void WriteLog(string msg)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(LogPath)!);
            File.AppendAllText(LogPath, $"[{DateTime.Now:HH:mm:ss}] {msg}\n");
        }
        catch { }
    }

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        DispatcherUnhandledException += (_, args) =>
        {
            WriteLog($"UNHANDLED: {args.Exception}");
            args.Handled = true;
        };

        try { File.WriteAllText(LogPath, ""); } catch { }
        WriteLog($"OnStartup args=[{string.Join(" ", e.Args)}]");

        _standalone = e.Args.Contains("--standalone");
        _singleInstanceMutex = new Mutex(true, "BetiMusicDesktop_SingleInstance_v1", out bool createdNew);
        if (!createdNew)
        {
            WriteLog("Secondary instance -> signaling wake event");
            try
            {
                using var existing = EventWaitHandle.OpenExisting(_standalone ? "BetiMusicDesktop_Standalone_v1" : "BetiMusicDesktop_Wake_v1");
                existing.Set();
            }
            catch { }
            Shutdown();
            return;
        }

        _wakeEvent = new EventWaitHandle(false, EventResetMode.AutoReset, "BetiMusicDesktop_Wake_v1");
        ThreadPool.RegisterWaitForSingleObject(_wakeEvent, (_, _) =>
        {
            Dispatcher.BeginInvoke(() => SwitchMode(false));
        }, null, -1, false);
        _standaloneEvent = new EventWaitHandle(false, EventResetMode.AutoReset, "BetiMusicDesktop_Standalone_v1");
        ThreadPool.RegisterWaitForSingleObject(_standaloneEvent, (_, _) =>
            Dispatcher.BeginInvoke(() => SwitchMode(true)), null, -1, false);

        bool useLocal = e.Args.Any(a => string.Equals(a, "--local", StringComparison.OrdinalIgnoreCase));
        bool startMinimized = e.Args.Any(a => string.Equals(a, "--minimized", StringComparison.OrdinalIgnoreCase));
        string targetUrl = useLocal
            ? "http://localhost:3000"
            : Environment.GetEnvironmentVariable("BETIMUSIC_URL") ?? "https://beti-music.vercel.app";

        if (!_standalone) _mainWindow = new MainWindow(targetUrl, () => _isQuitting);
        _islandWindow = new IslandWindow(
            sendCommand: (type, payload) =>
            {
                if (type == "openMainWindow")
                {
                    ShowMainWindow();
                    return;
                }
                if (type == "quitApp")
                {
                    QuitApp();
                    return;
                }
                if (type == "syncTrayMenus")
                {
                    SyncTrayCheckmarks();
                    return;
                }
                DispatchPlayer(type, payload);
            },
            fetchLyricsAsync: query => !_usingExternal && _mainWindow != null
                ? _mainWindow.FetchLyricsAsync(query)
                : System.Threading.Tasks.Task.FromResult(new LyricsResponse { Found = false, Error = "Main window closed." })
        );

        if (_mainWindow != null)
        {
            _mainWindow.StateUpdated += state =>
            {
                Dispatcher.BeginInvoke(() => { _webState = state; RenderSource(); });
            };

            _mainWindow.DesktopConfigRequested += () =>
            {
                Dispatcher.BeginInvoke(PushDesktopConfigToWeb);
            };

            _mainWindow.DesktopConfigUpdated += patch =>
            {
                Dispatcher.BeginInvoke(() =>
                {
                    if (patch.StartWithWindows.HasValue)
                    {
                        WindowsStartupHelper.SetEnabled(patch.StartWithWindows.Value);
                    }
                    _islandWindow?.ApplyDesktopConfigPatch(patch);
                    if (patch.HotkeysEnabled.HasValue)
                    {
                        _hotkeyService?.ApplyEnabled(patch.HotkeysEnabled.Value);
                    }
                    SyncTrayCheckmarks();
                    PushDesktopConfigToWeb();
                });
            };
        }

        _hotkeyService = new HotkeyService(action =>
        {
            Dispatcher.BeginInvoke(() => HandleGlobalHotkey(action));
        });

        _powerService = new PowerLifecycleService(
            onSuspend: () => Dispatcher.BeginInvoke(() => _mainWindow?.DispatchCommand("powerSuspend", null)),
            onResume: () => Dispatcher.BeginInvoke(() => _mainWindow?.DispatchCommand("powerResume", null)),
            onDisplaysChanged: () => Dispatcher.BeginInvoke(() =>
            {
                _islandWindow?.RecalculateMonitorPlacement();
                PushDesktopConfigToWeb();
            })
        );

        SetupTray();

        if (_mainWindow != null && startMinimized)
        {
            // Boot silently in background with only the Floating Dynamic Island visible
            _mainWindow.ShowInTaskbar = false;
            _mainWindow.WindowState = WindowState.Minimized;
            _mainWindow.Show();
            _mainWindow.Hide();
            _mainWindow.ShowInTaskbar = true;
            _mainWindow.WindowState = WindowState.Normal;
        }
        else
        {
            ShowMainWindow();
        }
        _islandWindow.SetStandalone(_standalone);
        _islandWindow.Show();
        _hotkeyService.Attach(_islandWindow, _islandWindow.CurrentSettings.HotkeysEnabled);
        _media = new SystemMediaService(state =>
        {
            if (_external == null && state == null) return;
            _external = state;
            RenderSource();
        });
        if (_standalone) RenderSource();
        _media.Start();
        WriteLog($"Shown main={_mainWindow?.IsVisible} island={_islandWindow.IsVisible}");
    }

    private void SetupTray()
    {
        try { Forms.Application.SetHighDpiMode(Forms.HighDpiMode.PerMonitorV2); } catch { }
        Icon trayImg = SystemIcons.Application;
        string iconPath = Path.Combine(AppContext.BaseDirectory, "assets", "icon.png");
        if (File.Exists(iconPath))
        {
            try
            {
                using var bmp = new Bitmap(iconPath);
                using var resized = new Bitmap(bmp, new System.Drawing.Size(32, 32));
                IntPtr hIcon = resized.GetHicon();
                trayImg = (Icon)Icon.FromHandle(hIcon).Clone();
            }
            catch { }
        }

        var menu = new Forms.ContextMenuStrip
        {
            ShowImageMargin = false,
            ShowCheckMargin = true,
            Font = new Font("Segoe UI", 8.5f, System.Drawing.FontStyle.Regular, GraphicsUnit.Point),
            Padding = new Forms.Padding(2, 3, 2, 3)
        };

        Forms.ToolStripMenuItem MakeItem(string text, EventHandler onClick)
        {
            var item = new Forms.ToolStripMenuItem(text)
            {
                Padding = new Forms.Padding(4, 1, 10, 1),
                Margin = new Forms.Padding(0)
            };
            item.Click += onClick;
            return item;
        }

        menu.Items.Add(MakeItem(_standalone ? "Open BetiMusic (online)" : "Switch to standalone",
            (_, _) => Dispatcher.Invoke(() => SwitchMode(!_standalone))));
        if (!_standalone) menu.Items.Add(MakeItem("Open BetiMusic", (_, _) => Dispatcher.Invoke(ShowMainWindow)));
        menu.Items.Add(MakeItem("Show / Hide Island", (_, _) => Dispatcher.Invoke(ToggleIsland)));
        menu.Items.Add(new Forms.ToolStripSeparator());

        _trayStartWinItem = MakeItem("Start with Windows", (_, _) => Dispatcher.Invoke(() =>
        {
            WindowsStartupHelper.SetEnabled(!WindowsStartupHelper.IsEnabled());
            SyncTrayCheckmarks();
        }));
        _trayStartWinItem.Checked = WindowsStartupHelper.IsEnabled();
        menu.Items.Add(_trayStartWinItem);

        _trayMinimalNotchItem = MakeItem("Minimal notch", (_, _) => Dispatcher.Invoke(() =>
        {
            _islandWindow?.ToggleMinimalNotch();
            SyncTrayCheckmarks();
        }));
        _trayMinimalNotchItem.Checked = _islandWindow?.IsMinimalNotch ?? IslandSettingsStore.Load().MinimalNotch;
        menu.Items.Add(_trayMinimalNotchItem);

        _trayStickNotchItem = MakeItem("Stick Notch", (_, _) => Dispatcher.Invoke(() =>
        {
            _islandWindow?.ToggleStickNotch();
            SyncTrayCheckmarks();
        }));
        _trayStickNotchItem.Checked = _islandWindow?.IsStickNotch ?? (IslandSettingsStore.Load().EdgeMode == "stick");
        menu.Items.Add(_trayStickNotchItem);

        _trayClickThroughItem = MakeItem("Click-Through (Ctrl+Alt+T)", (_, _) => Dispatcher.Invoke(() =>
        {
            _islandWindow?.ToggleClickThrough();
            SyncTrayCheckmarks();
            PushDesktopConfigToWeb();
        }));
        _trayClickThroughItem.Checked = _islandWindow?.CurrentSettings.ClickThrough ?? false;
        menu.Items.Add(_trayClickThroughItem);

        var presetsMenu = new Forms.ToolStripMenuItem("Mini Player Preset");
        presetsMenu.DropDownItems.Add(MakeItem("Minimal Pill", (_, _) => Dispatcher.Invoke(() => ApplyPresetFromTray("minimal_pill"))));
        presetsMenu.DropDownItems.Add(MakeItem("Control Bar", (_, _) => Dispatcher.Invoke(() => ApplyPresetFromTray("control_bar"))));
        presetsMenu.DropDownItems.Add(MakeItem("Album Card", (_, _) => Dispatcher.Invoke(() => ApplyPresetFromTray("album_card"))));
        presetsMenu.DropDownItems.Add(MakeItem("Lyrics Widget", (_, _) => Dispatcher.Invoke(() => ApplyPresetFromTray("lyrics_widget"))));
        menu.Items.Add(presetsMenu);

        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add(MakeItem("Quit", (_, _) => Dispatcher.Invoke(QuitApp)));

        _trayIcon = new Forms.NotifyIcon
        {
            Icon = trayImg,
            Text = _standalone ? "BetiMusic - Standalone" : "BetiMusic",
            Visible = true,
            ContextMenuStrip = menu
        };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(() => SwitchMode(_standalone));
    }

    private void SyncTrayCheckmarks()
    {
        if (_trayStartWinItem != null)
        {
            _trayStartWinItem.Checked = WindowsStartupHelper.IsEnabled();
        }
        if (_trayMinimalNotchItem != null && _islandWindow != null)
        {
            _trayMinimalNotchItem.Checked = _islandWindow.IsMinimalNotch;
        }
        if (_trayStickNotchItem != null && _islandWindow != null)
        {
            _trayStickNotchItem.Checked = _islandWindow.IsStickNotch;
        }
        if (_trayClickThroughItem != null && _islandWindow != null)
        {
            _trayClickThroughItem.Checked = _islandWindow.CurrentSettings.ClickThrough;
        }
    }

    private void ApplyPresetFromTray(string preset)
    {
        _islandWindow?.ApplyDesktopConfigPatch(new DesktopConfigPatch { MiniPreset = preset });
        SyncTrayCheckmarks();
        PushDesktopConfigToWeb();
    }

    private void HandleGlobalHotkey(string action)
    {
        switch (action)
        {
            case "togglePlay":
            case "next":
            case "prev":
            case "volumeUp":
            case "volumeDown":
                DispatchPlayer(action, null);
                break;
            case "toggleIsland":
                ToggleIsland();
                break;
            case "toggleClickThrough":
                _islandWindow?.ToggleClickThrough();
                SyncTrayCheckmarks();
                PushDesktopConfigToWeb();
                break;
        }
    }

    private void PushDesktopConfigToWeb()
    {
        if (_mainWindow == null || _islandWindow == null) return;
        var s = _islandWindow.CurrentSettings;
        var monitors = MonitorService.GetMonitors();
        // Report the same fallback as ResolveTargetScreen without overwriting
        // the preferred device ID when an external display is disconnected.
        var targetId = s.TargetMonitorId;
        if (s.MonitorMode == "specific" && !monitors.Any(m => m.Id == targetId))
            targetId = monitors.FirstOrDefault(m => m.IsPrimary)?.Id ?? monitors.FirstOrDefault()?.Id ?? "";
        _mainWindow.SendDesktopConfig(new
        {
            protocolVersion = 2,
            miniPreset = s.MiniPreset,
            opacity = s.Opacity,
            sizeScale = s.SizeScale,
            alwaysOnTop = s.AlwaysOnTop,
            autoHideFullscreen = s.AutoHideFullscreen,
            clickThrough = s.ClickThrough,
            monitorMode = s.MonitorMode,
            targetMonitorId = targetId,
            hotkeysEnabled = s.HotkeysEnabled,
            startWithWindows = WindowsStartupHelper.IsEnabled(),
            monitors,
            hotkeys = _hotkeyService?.Statuses ?? Array.Empty<HotkeyStatusInfo>()
        });
    }

    public void ShowMainWindow()
    {
        if (_mainWindow == null) return;
        _mainWindow.ShowInTaskbar = true;
        if (!_mainWindow.IsVisible) _mainWindow.Show();
        if (_mainWindow.WindowState == WindowState.Minimized)
        {
            _mainWindow.WindowState = WindowState.Normal;
        }
        bool prevTop = _mainWindow.Topmost;
        _mainWindow.Topmost = true;
        _mainWindow.Activate();
        _mainWindow.Topmost = prevTop;
        _mainWindow.Focus();
    }

    private void ToggleIsland()
    {
        if (_islandWindow == null) return;
        _islandWindow.SetUserHidden(_islandWindow.IsVisible);
    }

    private void QuitApp()
    {
        _isQuitting = true;
        _media?.Dispose();
        _standaloneEvent?.Dispose();
        _hotkeyService?.Dispose();
        _hotkeyService = null;
        _powerService?.Dispose();
        _powerService = null;
        if (_trayIcon != null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
            _trayIcon = null;
        }
        _islandWindow?.Close();
        _mainWindow?.Close();
        _wakeEvent?.Dispose();
        _singleInstanceMutex?.ReleaseMutex();
        _singleInstanceMutex?.Dispose();
        Shutdown();
    }
}
