using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace BetiMusicDesktop;

public sealed class TrackInfo
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("title")]
    public string Title { get; set; } = "";

    [JsonPropertyName("artist")]
    public string Artist { get; set; } = "";
}

public sealed class DesktopState
{
    [JsonIgnore] public bool External { get; init; }
    [JsonIgnore] public System.Windows.Media.Imaging.BitmapSource? Artwork { get; init; }
    [JsonIgnore] public bool CanSeek { get; init; } = true;
    [JsonIgnore] public bool CanNext { get; init; } = true;
    [JsonIgnore] public bool CanPrev { get; init; } = true;
    [JsonIgnore] public bool CanToggle { get; init; } = true;

    [JsonPropertyName("unlocked")]
    public bool Unlocked { get; set; }

    [JsonPropertyName("currentTrack")]
    public TrackInfo? CurrentTrack { get; set; }

    [JsonPropertyName("queue")]
    public List<TrackInfo> Queue { get; set; } = new();

    [JsonPropertyName("isPlaying")]
    public bool IsPlaying { get; set; }

    [JsonPropertyName("isBuffering")]
    public bool IsBuffering { get; set; }

    [JsonPropertyName("isShuffle")]
    public bool IsShuffle { get; set; }

    [JsonPropertyName("isRepeat")]
    public bool IsRepeat { get; set; }

    [JsonPropertyName("isFavorite")]
    public bool IsFavorite { get; set; }

    [JsonPropertyName("currentTime")]
    public double CurrentTime { get; set; }

    [JsonPropertyName("duration")]
    public double Duration { get; set; }

    [JsonPropertyName("volume")]
    public double Volume { get; set; } = 0.85;

    [JsonPropertyName("sleepRemainingSec")]
    public double? SleepRemainingSec { get; set; }

    [JsonPropertyName("ambientMode")]
    public string AmbientMode { get; set; } = "off";

    [JsonPropertyName("ambientVolume")]
    public double AmbientVolume { get; set; } = 0.25;

    [JsonPropertyName("offlineSupported")]
    public bool OfflineSupported { get; set; } = true;

    [JsonPropertyName("playbackSource")]
    public string? PlaybackSource { get; set; }

    [JsonPropertyName("isTrackOffline")]
    public bool IsTrackOffline { get; set; }

    [JsonPropertyName("isSavingOffline")]
    public bool IsSavingOffline { get; set; }

    [JsonPropertyName("focusCountdown")]
    public string? FocusCountdown { get; set; }
}

public sealed class LyricsCandidate
{
    [JsonPropertyName("id")]
    public long Id { get; set; }

    [JsonPropertyName("trackName")]
    public string TrackName { get; set; } = "";

    [JsonPropertyName("artistName")]
    public string ArtistName { get; set; } = "";

    [JsonPropertyName("duration")]
    public double? Duration { get; set; }

    [JsonPropertyName("syncedLyrics")]
    public string? SyncedLyrics { get; set; }

    [JsonPropertyName("plainLyrics")]
    public string? PlainLyrics { get; set; }
}

public sealed class LyricsResponse
{
    [JsonPropertyName("found")]
    public bool Found { get; set; }

    [JsonPropertyName("trackName")]
    public string? TrackName { get; set; }

    [JsonPropertyName("artistName")]
    public string? ArtistName { get; set; }

    [JsonPropertyName("duration")]
    public double? Duration { get; set; }

    [JsonPropertyName("syncedLyrics")]
    public string? SyncedLyrics { get; set; }

    [JsonPropertyName("plainLyrics")]
    public string? PlainLyrics { get; set; }

    [JsonPropertyName("candidates")]
    public List<LyricsCandidate>? Candidates { get; set; }

    [JsonPropertyName("error")]
    public string? Error { get; set; }
}

public sealed class LyricsLine
{
    public double TimeSec { get; set; }
    public string Text { get; set; } = "";
}

public sealed class LyricsPref
{
    public double OffsetSec { get; set; }
    public long? CandidateId { get; set; }
    public string? Query { get; set; }
}

public sealed class IslandSettings
{
    public string EdgeMode { get; set; } = "autohide"; // "autohide" | "stick"
    public bool StuckTop { get; set; }
    public bool MinimalNotch { get; set; }
    public double Opacity { get; set; } = 0.96;
    public string SizeScale { get; set; } = "normal"; // "compact" | "normal" | "large"
    public bool AlwaysOnTop { get; set; } = true;
    public bool AutoHideFullscreen { get; set; } = true;
    public bool ClickThrough { get; set; }
    public string MiniPreset { get; set; } = "control_bar"; // "minimal_pill" | "album_card" | "control_bar" | "lyrics_widget"
    public string MonitorMode { get; set; } = "primary"; // "primary" | "specific" | "follow_active"
    public string TargetMonitorId { get; set; } = "";
    public bool HotkeysEnabled { get; set; } = true;
}

public sealed class DesktopConfigPatch
{
    [JsonPropertyName("miniPreset")]
    public string? MiniPreset { get; set; }

    [JsonPropertyName("opacity")]
    public double? Opacity { get; set; }

    [JsonPropertyName("sizeScale")]
    public string? SizeScale { get; set; }

    [JsonPropertyName("alwaysOnTop")]
    public bool? AlwaysOnTop { get; set; }

    [JsonPropertyName("autoHideFullscreen")]
    public bool? AutoHideFullscreen { get; set; }

    [JsonPropertyName("clickThrough")]
    public bool? ClickThrough { get; set; }

    [JsonPropertyName("monitorMode")]
    public string? MonitorMode { get; set; }

    [JsonPropertyName("targetMonitorId")]
    public string? TargetMonitorId { get; set; }

    [JsonPropertyName("hotkeysEnabled")]
    public bool? HotkeysEnabled { get; set; }

    [JsonPropertyName("startWithWindows")]
    public bool? StartWithWindows { get; set; }
}

public sealed class ChecklistItem
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Text { get; set; } = "";
    public bool Done { get; set; }
}

public static class ChecklistStore
{
    private static readonly string FilePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "BetiMusic",
        "checklist.json"
    );

    public static List<ChecklistItem> Load()
    {
        try
        {
            if (File.Exists(FilePath))
            {
                var list = JsonSerializer.Deserialize<List<ChecklistItem>>(File.ReadAllText(FilePath));
                if (list != null)
                {
                    return list.Where(i => i != null && !string.IsNullOrWhiteSpace(i.Text)).ToList();
                }
            }
        }
        catch { }
        return new List<ChecklistItem>();
    }

    public static void Save(List<ChecklistItem> items)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(items));
        }
        catch { }
    }
}

public static class WindowsStartupHelper
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string AppValueName = "BetiMusic";

    public static bool IsEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, writable: false);
            var val = key?.GetValue(AppValueName) as string;
            return !string.IsNullOrWhiteSpace(val);
        }
        catch
        {
            return false;
        }
    }

    public static bool SetEnabled(bool enable)
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, writable: true)
                ?? Registry.CurrentUser.CreateSubKey(RunKeyPath);
            if (key == null) return false;

            if (enable)
            {
                string? exePath = Environment.ProcessPath;
                if (string.IsNullOrWhiteSpace(exePath)) return false;
                string mode = Environment.GetCommandLineArgs().Contains("--standalone") ? "--standalone" : "--minimized";
                key.SetValue(AppValueName, $"\"{exePath}\" {mode}");
            }
            else
            {
                key.DeleteValue(AppValueName, throwOnMissingValue: false);
            }
            return true;
        }
        catch
        {
            return false;
        }
    }
}

public static class IslandSettingsStore
{
    private static readonly string FilePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "BetiMusic",
        "island-settings.json"
    );

    public static IslandSettings Load()
    {
        try
        {
            if (File.Exists(FilePath))
            {
                var s = JsonSerializer.Deserialize<IslandSettings>(File.ReadAllText(FilePath));
                if (s != null)
                {
                    if (s.EdgeMode != "stick" && s.EdgeMode != "autohide") s.EdgeMode = "autohide";
                    s.Opacity = Math.Clamp(s.Opacity <= 0 ? 0.96 : s.Opacity, 0.5, 1.0);
                    if (s.SizeScale != "compact" && s.SizeScale != "normal" && s.SizeScale != "large") s.SizeScale = "normal";
                    if (s.MiniPreset != "minimal_pill" && s.MiniPreset != "album_card" && s.MiniPreset != "control_bar" && s.MiniPreset != "lyrics_widget")
                    {
                        s.MiniPreset = s.MinimalNotch ? "minimal_pill" : "control_bar";
                    }
                    if (s.MonitorMode != "primary" && s.MonitorMode != "specific" && s.MonitorMode != "follow_active") s.MonitorMode = "primary";
                    return s;
                }
            }
        }
        catch { }
        return new IslandSettings();
    }

    public static void Save(IslandSettings settings)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(settings));
        }
        catch { }
    }
}

public static class LyricsHelper
{
    private static readonly Regex StampRegex =
        new(@"\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]", RegexOptions.Compiled);

    private static readonly string PrefsFilePath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "BetiMusic",
        "lyrics-prefs.json"
    );

    public static string FormatTime(double sec)
    {
        if (double.IsNaN(sec) || double.IsInfinity(sec) || sec < 0) return "0:00";
        int total = (int)Math.Floor(sec);
        int m = total / 60;
        int s = total % 60;
        return $"{m}:{s:D2}";
    }

    public static List<LyricsLine> ParseLrc(string? lrc)
    {
        var result = new List<LyricsLine>();
        if (string.IsNullOrWhiteSpace(lrc)) return result;

        foreach (var rawLine in lrc.Split(new[] { "\r\n", "\n" }, StringSplitOptions.None))
        {
            var matches = StampRegex.Matches(rawLine);
            if (matches.Count == 0) continue;

            string text = StampRegex.Replace(rawLine, "").Trim();
            if (string.IsNullOrEmpty(text)) text = "...";

            foreach (Match m in matches)
            {
                int mins = int.Parse(m.Groups[1].Value);
                int secs = int.Parse(m.Groups[2].Value);
                double frac = 0;
                if (m.Groups[3].Success && m.Groups[3].Value.Length > 0)
                {
                    string f = m.Groups[3].Value;
                    frac = int.Parse(f) / Math.Pow(10, f.Length);
                }
                result.Add(new LyricsLine { TimeSec = mins * 60 + secs + frac, Text = text });
            }
        }

        return result.OrderBy(l => l.TimeSec).ToList();
    }

    public static LyricsPref LoadPref(string trackId)
    {
        if (string.IsNullOrWhiteSpace(trackId)) return new LyricsPref();
        try
        {
            if (!File.Exists(PrefsFilePath)) return new LyricsPref();
            var map = JsonSerializer.Deserialize<Dictionary<string, LyricsPref>>(File.ReadAllText(PrefsFilePath));
            if (map != null && map.TryGetValue(trackId, out var pref) && pref != null)
            {
                pref.OffsetSec = Math.Clamp(pref.OffsetSec, -60, 60);
                return pref;
            }
        }
        catch { }
        return new LyricsPref();
    }

    public static void SavePref(string trackId, LyricsPref pref)
    {
        if (string.IsNullOrWhiteSpace(trackId)) return;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(PrefsFilePath)!);
            Dictionary<string, LyricsPref> map;
            if (File.Exists(PrefsFilePath))
            {
                map = JsonSerializer.Deserialize<Dictionary<string, LyricsPref>>(File.ReadAllText(PrefsFilePath))
                    ?? new Dictionary<string, LyricsPref>();
            }
            else
            {
                map = new Dictionary<string, LyricsPref>();
            }

            pref.OffsetSec = Math.Clamp(Math.Round(pref.OffsetSec * 10.0) / 10.0, -60, 60);
            map[trackId] = pref;
            File.WriteAllText(PrefsFilePath, JsonSerializer.Serialize(map));
        }
        catch { }
    }
}
