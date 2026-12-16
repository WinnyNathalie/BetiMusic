using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;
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
    private bool _isQuitting;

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

        _singleInstanceMutex = new Mutex(true, "BetiMusicDesktop_SingleInstance_v1", out bool createdNew);
        if (!createdNew)
        {
            WriteLog("Secondary instance -> signaling wake event");
            try
            {
                using var existing = EventWaitHandle.OpenExisting("BetiMusicDesktop_Wake_v1");
                existing.Set();
            }
            catch { }
            Shutdown();
            return;
        }

        _wakeEvent = new EventWaitHandle(false, EventResetMode.AutoReset, "BetiMusicDesktop_Wake_v1");
        ThreadPool.RegisterWaitForSingleObject(_wakeEvent, (_, _) =>
        {
            Dispatcher.BeginInvoke(() =>
            {
                ShowMainWindow();
                if (_islandWindow != null && !_islandWindow.IsVisible) _islandWindow.Show();
            });
        }, null, -1, false);

        bool useLocal = e.Args.Any(a => string.Equals(a, "--local", StringComparison.OrdinalIgnoreCase));
        bool startMinimized = e.Args.Any(a => string.Equals(a, "--minimized", StringComparison.OrdinalIgnoreCase));
        string targetUrl = useLocal
            ? "http://localhost:3000"
            : Environment.GetEnvironmentVariable("BETIMUSIC_URL") ?? "https://beti-music.vercel.app";

        _mainWindow = new MainWindow(targetUrl, () => _isQuitting);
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
                _mainWindow?.DispatchCommand(type, payload);
            },
            fetchLyricsAsync: query => _mainWindow != null
                ? _mainWindow.FetchLyricsAsync(query)
                : System.Threading.Tasks.Task.FromResult(new LyricsResponse { Found = false, Error = "Main window closed." })
        );

        _mainWindow.StateUpdated += state =>
        {
            Dispatcher.BeginInvoke(() => _islandWindow?.UpdateState(state));
        };

        SetupTray();

        if (startMinimized)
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
        _islandWindow.Show();
        WriteLog($"Shown main={_mainWindow.IsVisible} island={_islandWindow.IsVisible}");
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

        menu.Items.Add(MakeItem("Open BetiMusic", (_, _) => Dispatcher.Invoke(ShowMainWindow)));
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

        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add(MakeItem("Quit", (_, _) => Dispatcher.Invoke(QuitApp)));

        _trayIcon = new Forms.NotifyIcon
        {
            Icon = trayImg,
            Text = "BetiMusic",
            Visible = true,
            ContextMenuStrip = menu
        };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(ShowMainWindow);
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
        if (_islandWindow.IsVisible) _islandWindow.Hide();
        else _islandWindow.Show();
    }

    private void QuitApp()
    {
        _isQuitting = true;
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
