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
    private bool _isQuitting;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _singleInstanceMutex = new Mutex(true, "BetiMusicDesktop_SingleInstance_v1", out bool createdNew);
        if (!createdNew)
        {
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

        _mainWindow.Show();
        _islandWindow.Show();
    }

    private void SetupTray()
    {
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

        var menu = new Forms.ContextMenuStrip();
        menu.Items.Add("Open BetiMusic", null, (_, _) => Dispatcher.Invoke(ShowMainWindow));
        menu.Items.Add("Show / Hide Floating Island", null, (_, _) => Dispatcher.Invoke(ToggleIsland));
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add("Play / Pause", null, (_, _) => Dispatcher.Invoke(() => _mainWindow?.DispatchCommand("togglePlay", null)));
        menu.Items.Add("Next Track", null, (_, _) => Dispatcher.Invoke(() => _mainWindow?.DispatchCommand("next", null)));
        menu.Items.Add("Previous Track", null, (_, _) => Dispatcher.Invoke(() => _mainWindow?.DispatchCommand("prev", null)));
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add("Quit BetiMusic", null, (_, _) => Dispatcher.Invoke(QuitApp));

        _trayIcon = new Forms.NotifyIcon
        {
            Icon = trayImg,
            Text = "BetiMusic",
            Visible = true,
            ContextMenuStrip = menu
        };
        _trayIcon.DoubleClick += (_, _) => Dispatcher.Invoke(ShowMainWindow);
    }

    public void ShowMainWindow()
    {
        if (_mainWindow == null) return;
        if (!_mainWindow.IsVisible) _mainWindow.Show();
        if (_mainWindow.WindowState == WindowState.Minimized)
        {
            _mainWindow.WindowState = WindowState.Normal;
        }
        _mainWindow.Activate();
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
