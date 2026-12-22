using System.IO;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Windows.Media.Control;
using Session = Windows.Media.Control.GlobalSystemMediaTransportControlsSession;
using Status = Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus;

namespace BetiMusicDesktop.Services;

// The only input is Windows' media broker. No URLs, web bridge or remote artwork.
internal sealed class SystemMediaService(Action<DesktopState?> publish) : IDisposable
{
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(800) };
    private GlobalSystemMediaTransportControlsSessionManager? _manager;
    private Session? _session;
    private TrackInfo? _track;
    private BitmapImage? _art;
    // Some players accept a seek but keep publishing the pre-seek timeline.
    private (DateTimeOffset Stamp, double Offset)? _seek;
    private int _revision;
    private int _loaded = -1;
    private bool _busy;
    private bool _disposed;

    public void Start()
    {
        _timer.Tick += Tick;
        _timer.Start();
        Tick(null, EventArgs.Empty);
    }

    private static bool Eligible(Session session)
    {
        var id = session.SourceAppUserModelId;
        return !id.Contains("BetiMusic", StringComparison.OrdinalIgnoreCase)
            && !id.Contains("msedgewebview2", StringComparison.OrdinalIgnoreCase)
            && session.GetPlaybackInfo().PlaybackStatus is Status.Playing or Status.Paused;
    }

    private void Changed(Session sender, MediaPropertiesChangedEventArgs args)
        => Interlocked.Increment(ref _revision);

    private void Select(Session? next)
    {
        if (_session == next) return;
        var previous = _session;
        _session = next;
        _track = null;
        _art = null;
        _loaded = -1;
        _seek = null;
        try { if (previous != null) previous.MediaPropertiesChanged -= Changed; }
        catch (System.Runtime.InteropServices.COMException) { }
        if (next != null) next.MediaPropertiesChanged += Changed;
    }

    private async void Tick(object? sender, EventArgs args)
    {
        if (_busy || _disposed) return;
        _busy = true;
        try
        {
            _manager ??= await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
            if (_disposed) return;
            var current = _manager.GetCurrentSession();
            var sessions = _manager.GetSessions().Where(Eligible).ToList();
            var next = sessions.OrderByDescending(s => s.GetPlaybackInfo().PlaybackStatus == Status.Playing)
                .ThenByDescending(s => s == current).ThenByDescending(s => s == _session).FirstOrDefault();
            Select(next);
            if (next == null) { publish(null); return; }

            int revision = Volatile.Read(ref _revision);
            if (_loaded != revision)
            {
                _seek = null;
                var media = await next.TryGetMediaPropertiesAsync();
                if (media == null) { publish(null); return; }
                _track = new TrackInfo { Title = media.Title, Artist = media.Artist };
                _art = null;
                if (media.Thumbnail != null)
                {
                    try
                    {
                        using var raw = await media.Thumbnail.OpenReadAsync();
                        if (raw.Size is > 0 and <= 8388608)
                        {
                            using var stream = raw.AsStreamForRead();
                            var image = new BitmapImage();
                            image.BeginInit();
                            image.CacheOption = BitmapCacheOption.OnLoad;
                            image.DecodePixelWidth = 128;
                            image.StreamSource = stream;
                            image.EndInit();
                            image.Freeze();
                            _art = image;
                        }
                    }
                    catch (Exception ex) { System.Diagnostics.Debug.WriteLine(ex.Message); }
                }
                _loaded = revision;
            }
            if (_disposed || _track == null) return;
            var id = next.SourceAppUserModelId.ToLowerInvariant();
            string source = id.Contains("spotify") ? "Spotify" :
                id.Contains("youtube") ? "YouTube" :
                id.Contains("chrome") ? "Chrome" : id.Contains("msedge") ? "Edge" :
                id.Contains("firefox") ? "Firefox" : "Media";
            var info = next.GetPlaybackInfo();
            var time = next.GetTimelineProperties();
            bool playing = info.PlaybackStatus == Status.Playing;
            double duration = Math.Max(0, (time.EndTime - time.StartTime).TotalSeconds);
            double position = (time.Position - time.StartTime).TotalSeconds;
            if (playing && time.LastUpdatedTime > DateTimeOffset.UnixEpoch)
                position += (DateTimeOffset.UtcNow - time.LastUpdatedTime).TotalSeconds * (info.PlaybackRate ?? 1);
            if (_seek is { } seek && seek.Stamp == time.LastUpdatedTime)
                position += seek.Offset;
            else
                _seek = null;
            publish(new DesktopState {
                External = true, Unlocked = true, PlaybackSource = source, Artwork = _art,
                CurrentTrack = _track, IsPlaying = playing, Duration = duration,
                CurrentTime = Math.Clamp(position, 0, duration),
                CanSeek = info.Controls.IsPlaybackPositionEnabled,
                CanNext = info.Controls.IsNextEnabled, CanPrev = info.Controls.IsPreviousEnabled,
                CanToggle = info.Controls.IsPlayPauseToggleEnabled || (playing ? info.Controls.IsPauseEnabled : info.Controls.IsPlayEnabled)
            });
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine(ex.Message);
            _manager = null;
            Select(null);
            if (!_disposed) publish(null);
        }
        finally { _busy = false; }
    }

    public async void Command(string action, object? value)
    {
        if (_session is not { } s) return;
        try
        {
            var info = s.GetPlaybackInfo();
            var controls = info.Controls;
            switch (action)
            {
                case "togglePlay":
                    if (controls.IsPlayPauseToggleEnabled) await s.TryTogglePlayPauseAsync();
                    else if (info.PlaybackStatus == Status.Playing && controls.IsPauseEnabled) await s.TryPauseAsync();
                    else if (controls.IsPlayEnabled) await s.TryPlayAsync();
                    break;
                case "prev" when controls.IsPreviousEnabled: await s.TrySkipPreviousAsync(); break;
                case "next" when controls.IsNextEnabled: await s.TrySkipNextAsync(); break;
                case "seek" when controls.IsPlaybackPositionEnabled && value is double seconds:
                    var timeline = s.GetTimelineProperties();
                    var target = timeline.StartTime + TimeSpan.FromSeconds(seconds);
                    var original = timeline.Position;
                    if (info.PlaybackStatus == Status.Playing && timeline.LastUpdatedTime > DateTimeOffset.UnixEpoch)
                        original += (DateTimeOffset.UtcNow - timeline.LastUpdatedTime) * (info.PlaybackRate ?? 1);
                    if (await s.TryChangePlaybackPositionAsync(target.Ticks) && s == _session)
                        _seek = (timeline.LastUpdatedTime, (target - original).TotalSeconds);
                    break;
            }
        }
        catch (Exception ex) { System.Diagnostics.Debug.WriteLine(ex.Message); }
    }

    public void Dispose()
    {
        _disposed = true;
        _timer.Stop();
        Select(null);
    }
}
