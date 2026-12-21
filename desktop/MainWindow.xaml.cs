using System;
using System.Collections.Concurrent;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media.Imaging;
using Microsoft.Web.WebView2.Core;

namespace BetiMusicDesktop;

public partial class MainWindow : Window
{
    private readonly string _targetUrl;
    private readonly string _allowedHost;
    private readonly Func<bool> _isQuitting;
    private readonly ConcurrentDictionary<string, TaskCompletionSource<LyricsResponse>> _lyricsPending = new();
    private bool _webReady;

    public event Action<DesktopState>? StateUpdated;
    public event Action? DesktopConfigRequested;
    public event Action<DesktopConfigPatch>? DesktopConfigUpdated;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    private const string BridgeInitScript = @"
(function() {
  if (window.betiDesktop) return;
  const cmdListeners = new Set();
  const lyrListeners = new Set();
  const cfgListeners = new Set();
  window.__betiDispatchCommand = function(cmd) {
    cmdListeners.forEach((fn) => { try { fn(cmd); } catch {} });
  };
  window.__betiDispatchLyricsReq = function(req) {
    lyrListeners.forEach((fn) => { try { fn(req); } catch {} });
  };
  window.__betiDispatchDesktopConfig = function(cfg) {
    cfgListeners.forEach((fn) => { try { fn(cfg); } catch {} });
  };
  window.betiDesktop = {
    isDesktop: true,
    protocolVersion: 2,
    sendState: function(state) {
      try {
        window.chrome.webview.postMessage({ channel: 'state', data: state });
      } catch {}
    },
    onCommand: function(fn) {
      cmdListeners.add(fn);
      return function() { cmdListeners.delete(fn); };
    },
    onLyricsRequest: function(fn) {
      lyrListeners.add(fn);
      return function() { lyrListeners.delete(fn); };
    },
    sendLyricsResponse: function(payload) {
      try {
        window.chrome.webview.postMessage({ channel: 'lyrics', data: payload });
      } catch {}
    },
    requestDesktopConfig: function() {
      try {
        window.chrome.webview.postMessage({ channel: 'getDesktopConfig' });
      } catch {}
    },
    updateDesktopConfig: function(patch) {
      try {
        window.chrome.webview.postMessage({ channel: 'updateDesktopConfig', data: patch });
      } catch {}
    },
    onDesktopConfig: function(fn) {
      cfgListeners.add(fn);
      return function() { cfgListeners.delete(fn); };
    }
  };
})();
";

    public MainWindow(string targetUrl, Func<bool> isQuitting)
    {
        InitializeComponent();
        _targetUrl = targetUrl;
        _allowedHost = Uri.TryCreate(targetUrl, UriKind.Absolute, out var parsed)
            ? parsed.Host.ToLowerInvariant()
            : "beti-music.vercel.app";
        _isQuitting = isQuitting;

        string iconPath = Path.Combine(AppContext.BaseDirectory, "assets", "icon.png");
        if (File.Exists(iconPath))
        {
            try
            {
                Icon = new BitmapImage(new Uri(iconPath, UriKind.Absolute));
            }
            catch { }
        }

        SourceInitialized += (_, _) => ApplyDarkTitleBar();
        Loaded += async (_, _) => await InitializeWebViewAsync();
    }

    private void ApplyDarkTitleBar()
    {
        try
        {
            var hwnd = new WindowInteropHelper(this).Handle;
            int dark = 1;
            DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
        }
        catch { }
    }

    private async Task InitializeWebViewAsync()
    {
        string userDataFolder = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "BetiMusic",
            "WebView2"
        );
        Directory.CreateDirectory(userDataFolder);

        var envOptions = new CoreWebView2EnvironmentOptions(
            "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"
        );
        var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder, envOptions);
        await WebView.EnsureCoreWebView2Async(env);

        WebView.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
        WebView.CoreWebView2.Settings.IsStatusBarEnabled = false;
        WebView.CoreWebView2.Settings.AreDevToolsEnabled = false;

        await WebView.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(BridgeInitScript);
        WebView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
        WebView.CoreWebView2.NewWindowRequested += (_, args) =>
        {
            if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) &&
                (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
            {
                args.Handled = true;
                try
                {
                    Process.Start(new ProcessStartInfo(uri.ToString()) { UseShellExecute = true });
                }
                catch { }
            }
        };

        // Clear only HTTP disk cache on launch so Desktop always picks up latest Vercel deploys
        // while keeping PIN cookies, playlists, lyrics prefs, and offline saved songs intact.
        try
        {
            var clearTask = WebView.CoreWebView2.Profile.ClearBrowsingDataAsync(
                CoreWebView2BrowsingDataKinds.DiskCache
            );
            await Task.WhenAny(clearTask, Task.Delay(2000));
        }
        catch { }

        _webReady = true;
        WebView.Source = new Uri(_targetUrl);
    }

    private bool IsAllowedOrigin(string? sourceUrl)
    {
        if (string.IsNullOrWhiteSpace(sourceUrl)) return false;
        if (!Uri.TryCreate(sourceUrl, UriKind.Absolute, out var uri)) return false;
        string host = uri.Host.ToLowerInvariant();
        return host == _allowedHost || host == "localhost" || host == "127.0.0.1";
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!IsAllowedOrigin(e.Source)) return;
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            if (!root.TryGetProperty("channel", out var chProp)) return;
            string? channel = chProp.GetString();

            if (channel == "state" && root.TryGetProperty("data", out var stateEl))
            {
                var state = JsonSerializer.Deserialize<DesktopState>(stateEl.GetRawText());
                if (state != null)
                {
                    StateUpdated?.Invoke(state);
                }
            }
            else if (channel == "lyrics" && root.TryGetProperty("data", out var lyrEl))
            {
                string? reqId = lyrEl.TryGetProperty("reqId", out var idProp) ? idProp.GetString() : null;
                if (!string.IsNullOrEmpty(reqId) && _lyricsPending.TryRemove(reqId, out var tcs))
                {
                    LyricsResponse? resp = null;
                    if (lyrEl.TryGetProperty("data", out var dataEl))
                    {
                        resp = JsonSerializer.Deserialize<LyricsResponse>(dataEl.GetRawText());
                    }
                    tcs.TrySetResult(resp ?? new LyricsResponse { Found = false, Error = "Empty response." });
                }
            }
            else if (channel == "getDesktopConfig")
            {
                DesktopConfigRequested?.Invoke();
            }
            else if (channel == "updateDesktopConfig" && root.TryGetProperty("data", out var cfgEl))
            {
                var patch = JsonSerializer.Deserialize<DesktopConfigPatch>(cfgEl.GetRawText());
                if (patch != null)
                {
                    DesktopConfigUpdated?.Invoke(patch);
                }
            }
        }
        catch { }
    }

    public void SendDesktopConfig(object configPayload)
    {
        if (!_webReady || WebView.CoreWebView2 == null) return;
        string json = JsonSerializer.Serialize(configPayload);
        _ = Dispatcher.BeginInvoke(async () =>
        {
            try
            {
                await WebView.CoreWebView2.ExecuteScriptAsync($"window.__betiDispatchDesktopConfig && window.__betiDispatchDesktopConfig({json});");
            }
            catch { }
        });
    }

    public void DispatchCommand(string type, object? payload)
    {
        if (!_webReady || WebView.CoreWebView2 == null) return;
        string json = JsonSerializer.Serialize(new { type, payload });
        _ = Dispatcher.BeginInvoke(async () =>
        {
            try
            {
                await WebView.CoreWebView2.ExecuteScriptAsync($"window.__betiDispatchCommand && window.__betiDispatchCommand({json});");
            }
            catch { }
        });
    }

    public async Task<LyricsResponse> FetchLyricsAsync(string queryString)
    {
        if (!_webReady || WebView.CoreWebView2 == null)
        {
            return new LyricsResponse { Found = false, Error = "Open BetiMusic first." };
        }

        string reqId = $"lyr_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{Guid.NewGuid().ToString("N")[..6]}";
        var tcs = new TaskCompletionSource<LyricsResponse>(TaskCreationOptions.RunContinuationsAsynchronously);
        _lyricsPending[reqId] = tcs;

        string json = JsonSerializer.Serialize(new { reqId, queryString });
        await Dispatcher.InvokeAsync(async () =>
        {
            try
            {
                await WebView.CoreWebView2.ExecuteScriptAsync($"window.__betiDispatchLyricsReq && window.__betiDispatchLyricsReq({json});");
            }
            catch
            {
                if (_lyricsPending.TryRemove(reqId, out var pending))
                {
                    pending.TrySetResult(new LyricsResponse { Found = false, Error = "Failed to query lyrics." });
                }
            }
        });

        var completed = await Task.WhenAny(tcs.Task, Task.Delay(10000));
        if (completed == tcs.Task)
        {
            return await tcs.Task;
        }
        _lyricsPending.TryRemove(reqId, out _);
        return new LyricsResponse { Found = false, Error = "Lyrics request timed out." };
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        if (!_isQuitting())
        {
            e.Cancel = true;
            Hide();
            return;
        }
        base.OnClosing(e);
    }
}
