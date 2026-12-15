using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Forms = System.Windows.Forms;

namespace BetiMusicDesktop;

public partial class IslandWindow : Window
{
    private enum ViewMode { Compact, Expanded, Docked }

    private readonly Action<string, object?> _sendCommand;
    private readonly Func<string, Task<LyricsResponse>> _fetchLyricsAsync;

    private ViewMode _mode = ViewMode.Compact;
    private string? _activePanel; // null | "lyrics" | "ambient" | "sleep" | "queue"
    private string _dockedSide = "right";
    private bool _hasReceivedState;
    private DesktopState _state = new();
    private double _lastNonZeroVol = 0.85;
    private bool _suppressSliderEvents;
    private bool _isSeeking;

    // Drag tracking
    private bool _isPointerDown;
    private bool _didDrag;
    private System.Windows.Point _dragStartScreen;
    private double _dragStartLeft;
    private double _dragStartTop;
    private string? _pendingDockSide;

    // Lyrics state
    private readonly Dictionary<string, LyricsResponse> _lyricsCache = new();
    private string _lastLyricsKey = "";
    private LyricsResponse? _lyricsResult;
    private bool _lyricsLoading;
    private int _lyricsCandidateIdx;
    private double _lyricsOffsetSec;
    private List<LyricsLine> _lyricsLines = new();
    private readonly List<System.Windows.Controls.Button> _lyricsLineButtons = new();
    private int _lastActiveLineIdx = -1;

    private static readonly SolidColorBrush BrushText = new(System.Windows.Media.Color.FromRgb(0xF4, 0xF1, 0xEC));
    private static readonly SolidColorBrush BrushMuted = new(System.Windows.Media.Color.FromRgb(0xA9, 0xBC, 0xCF));
    private static readonly SolidColorBrush BrushSand = new(System.Windows.Media.Color.FromRgb(0xD8, 0xCB, 0xB2));
    private static readonly SolidColorBrush BrushSandInk = new(System.Windows.Media.Color.FromRgb(0x0A, 0x13, 0x1F));
    private static readonly SolidColorBrush BrushCoastal = new(System.Windows.Media.Color.FromRgb(0x6F, 0x9F, 0xC8));
    private static readonly SolidColorBrush BrushActiveBg = new(System.Windows.Media.Color.FromArgb(0x28, 0xFF, 0xFF, 0xFF));
    private static readonly SolidColorBrush BrushPillIdle = new(System.Windows.Media.Color.FromArgb(0x1A, 0xFF, 0xFF, 0xFF));
    private static readonly SolidColorBrush BrushBorderNormal = new(System.Windows.Media.Color.FromArgb(0x2E, 0xFF, 0xFF, 0xFF));

    public IslandWindow(Action<string, object?> sendCommand, Func<string, Task<LyricsResponse>> fetchLyricsAsync)
    {
        _sendCommand = sendCommand;
        _fetchLyricsAsync = fetchLyricsAsync;
        _suppressSliderEvents = true;
        InitializeComponent();
        _suppressSliderEvents = false;

        Loaded += (_, _) =>
        {
            PositionTopCenter();
            RenderState();
        };
    }

    private (Rect workAreaDip, double dpiX, double dpiY) GetCurrentWorkArea()
    {
        var dpi = VisualTreeHelper.GetDpi(this);
        int px = (int)Math.Round((Left + Width / 2) * dpi.DpiScaleX);
        int py = (int)Math.Round((Top + Height / 2) * dpi.DpiScaleY);
        var screen = Forms.Screen.FromPoint(new System.Drawing.Point(px, py));
        var wa = screen.WorkingArea;
        return (
            new Rect(
                wa.Left / dpi.DpiScaleX,
                wa.Top / dpi.DpiScaleY,
                wa.Width / dpi.DpiScaleX,
                wa.Height / dpi.DpiScaleY
            ),
            dpi.DpiScaleX,
            dpi.DpiScaleY
        );
    }

    private void PositionTopCenter()
    {
        var (wa, _, _) = GetCurrentWorkArea();
        Width = 386;
        Height = 68;
        Left = Math.Round(wa.Left + (wa.Width - Width) / 2);
        Top = Math.Round(wa.Top + 12);
    }

    private void ApplyLayout(ViewMode nextMode, string? nextPanel)
    {
        var prevMode = _mode;
        double prevWidth = Width;
        _mode = nextMode;
        _activePanel = nextMode == ViewMode.Expanded ? nextPanel : null;

        bool isDocked = _mode == ViewMode.Docked;
        bool isCompact = _mode == ViewMode.Compact;
        bool isExpanded = _mode == ViewMode.Expanded;
        bool isWide = isExpanded && !string.IsNullOrEmpty(_activePanel);

        OuterGrid.Margin = isDocked ? new Thickness(0) : new Thickness(8);
        DockedView.Visibility = isDocked ? Visibility.Visible : Visibility.Collapsed;
        IslandShell.Visibility = isDocked ? Visibility.Collapsed : Visibility.Visible;
        CompactView.Visibility = isCompact ? Visibility.Visible : Visibility.Collapsed;
        ExpandedView.Visibility = isExpanded ? Visibility.Visible : Visibility.Collapsed;

        IslandShell.CornerRadius = isCompact ? new CornerRadius(26) : new CornerRadius(22);
        IslandShell.Padding = isCompact ? new Thickness(10, 6, 10, 6) : new Thickness(15, 13, 15, 13);

        LeftColDef.Width = isWide ? new GridLength(338) : new GridLength(1, GridUnitType.Star);
        RightColDef.Width = isWide ? new GridLength(1, GridUnitType.Star) : new GridLength(0);
        SidePanelBorder.Visibility = isWide ? Visibility.Visible : Visibility.Collapsed;

        PanelLyrics.Visibility = _activePanel == "lyrics" ? Visibility.Visible : Visibility.Collapsed;
        PanelAmbient.Visibility = _activePanel == "ambient" ? Visibility.Visible : Visibility.Collapsed;
        PanelSleep.Visibility = _activePanel == "sleep" ? Visibility.Visible : Visibility.Collapsed;
        PanelQueue.Visibility = _activePanel == "queue" ? Visibility.Visible : Visibility.Collapsed;

        double targetW = isDocked ? 22 : isCompact ? 386 : isWide ? 696 : 410;
        double targetH = isDocked ? 88 : isCompact ? 68 : isWide ? 256 : 244;

        var (wa, _, _) = GetCurrentWorkArea();
        double nextLeft = Left;
        double nextTop = Top;

        if (isDocked)
        {
            nextLeft = _dockedSide == "left" ? wa.Left : wa.Right - targetW;
            nextTop = Math.Clamp(Top, wa.Top + 24, wa.Bottom - targetH - 24);
        }
        else if (prevMode == ViewMode.Docked)
        {
            nextLeft = _dockedSide == "left" ? wa.Left + 14 : wa.Right - targetW - 14;
            nextTop = Math.Clamp(Top, wa.Top + 10, wa.Bottom - targetH - 10);
        }
        else
        {
            if (Math.Abs(prevWidth - targetW) > 1)
            {
                nextLeft = Left + (prevWidth - targetW) / 2.0;
            }
            nextLeft = Math.Clamp(nextLeft, wa.Left, Math.Max(wa.Left, wa.Right - targetW));
            nextTop = Math.Clamp(nextTop, wa.Top, Math.Max(wa.Top, wa.Bottom - targetH));
        }

        Width = targetW;
        Height = targetH;
        Left = Math.Round(nextLeft);
        Top = Math.Round(nextTop);

        UpdateTabStyles();

        if (_activePanel == "queue") RenderQueue();
        if (_activePanel == "lyrics") _ = EnsureLyricsLoadedAsync();
    }

    private void ToggleSidePanel(string panel)
    {
        if (_mode != ViewMode.Expanded)
        {
            ApplyLayout(ViewMode.Expanded, panel);
        }
        else if (_activePanel == panel)
        {
            ApplyLayout(ViewMode.Expanded, null);
        }
        else
        {
            ApplyLayout(ViewMode.Expanded, panel);
        }
    }

    private void UpdateTabStyles()
    {
        TabLyricsBtn.Foreground = _activePanel == "lyrics" ? BrushCoastal : BrushMuted;
        TabQueueBtn.Foreground = _activePanel == "queue" ? BrushCoastal : BrushMuted;

        bool ambOn = !string.Equals(_state.AmbientMode, "off", StringComparison.OrdinalIgnoreCase);
        TabAmbientBtn.Foreground = (ambOn || _activePanel == "ambient") ? BrushSand : BrushMuted;

        bool sleepOn = _state.SleepRemainingSec.HasValue && _state.SleepRemainingSec.Value > 0;
        TabSleepBtn.Foreground = (sleepOn || _activePanel == "sleep") ? BrushSand : BrushMuted;
    }

    public void UpdateState(DesktopState next)
    {
        _hasReceivedState = true;
        _state = next;
        RenderState();
    }

    private void RenderState()
    {
        var track = _state.CurrentTrack;
        bool hasTrack = track != null;
        bool isLocked = _hasReceivedState && !_state.Unlocked;

        CompactTitleText.Text = isLocked
            ? "BetiMusic Locked (Enter PIN)"
            : hasTrack
            ? track!.Title
            : "No track selected";
        CompactPlayingDot.Visibility = _state.IsPlaying ? Visibility.Visible : Visibility.Collapsed;
        CompactPlayIcon.Visibility = _state.IsPlaying ? Visibility.Collapsed : Visibility.Visible;
        CompactPauseIcon.Visibility = _state.IsPlaying ? Visibility.Visible : Visibility.Collapsed;
        CompactPrevBtn.IsEnabled = hasTrack;
        CompactPlayBtn.IsEnabled = hasTrack;
        CompactNextBtn.IsEnabled = hasTrack;

        ExpTitleText.Text = isLocked
            ? "BetiMusic Locked"
            : hasTrack
            ? track!.Title
            : "No track selected";
        ExpArtistText.Text = isLocked
            ? "Click Open icon to enter PIN"
            : hasTrack
            ? (_state.IsBuffering ? "Loading audio..." : track!.Artist)
            : "Open BetiMusic window to choose a track";

        ExpPlayIcon.Visibility = _state.IsPlaying ? Visibility.Collapsed : Visibility.Visible;
        ExpPauseIcon.Visibility = _state.IsPlaying ? Visibility.Visible : Visibility.Collapsed;
        ExpPrevBtn.IsEnabled = hasTrack;
        ExpPlayBtn.IsEnabled = hasTrack;
        ExpNextBtn.IsEnabled = hasTrack;

        TimeCurText.Text = LyricsHelper.FormatTime(_state.CurrentTime);
        TimeDurText.Text = LyricsHelper.FormatTime(_state.Duration);

        if (!_isSeeking)
        {
            _suppressSliderEvents = true;
            double maxDur = _state.Duration > 0 ? Math.Floor(_state.Duration) : 100;
            SeekSlider.Maximum = Math.Max(1, maxDur);
            SeekSlider.Value = _state.Duration > 0 ? Math.Clamp(_state.CurrentTime, 0, maxDur) : 0;
            SeekSlider.IsEnabled = hasTrack && _state.Duration > 0;
            _suppressSliderEvents = false;
        }

        ShuffleBtn.Foreground = _state.IsShuffle ? BrushCoastal : BrushMuted;
        RepeatBtn.Foreground = _state.IsRepeat ? BrushCoastal : BrushMuted;

        _suppressSliderEvents = true;
        int volPct = (int)Math.Round(Math.Clamp(_state.Volume, 0, 1) * 100);
        VolSlider.Value = volPct;
        _suppressSliderEvents = false;
        MuteBtn.Foreground = volPct == 0 ? BrushSand : BrushMuted;

        FavBtn.IsEnabled = hasTrack;
        FavBtn.Foreground = _state.IsFavorite ? BrushCoastal : BrushMuted;
        FavHeartPath.Fill = _state.IsFavorite ? BrushCoastal : System.Windows.Media.Brushes.Transparent;

        TabLyricsBtn.IsEnabled = hasTrack;

        string amb = string.IsNullOrEmpty(_state.AmbientMode) ? "off" : _state.AmbientMode.ToLowerInvariant();
        TabAmbientBtn.Content = amb == "rain" ? "Rain" : amb == "waves" ? "Waves" : "Ambient";
        AmbientStatusText.Text = amb.ToUpperInvariant();
        StyleAmbientPill(AmbOffBtn, amb == "off");
        StyleAmbientPill(AmbRainBtn, amb == "rain");
        StyleAmbientPill(AmbWavesBtn, amb == "waves");
        AmbientLevelRow.Visibility = amb == "off" ? Visibility.Collapsed : Visibility.Visible;

        _suppressSliderEvents = true;
        AmbientSlider.Value = Math.Clamp(Math.Round(_state.AmbientVolume * 100), 5, 65);
        _suppressSliderEvents = false;

        SaveOfflineBtn.IsEnabled = hasTrack && !_state.IsSavingOffline;
        SaveOfflineBtn.Content = _state.IsSavingOffline ? "..." : _state.IsTrackOffline ? "Saved" : "Save";
        SaveOfflineBtn.Foreground = _state.IsTrackOffline ? BrushCoastal : BrushMuted;

        bool hasSleep = _state.SleepRemainingSec.HasValue && _state.SleepRemainingSec.Value > 0;
        int minsLeft = hasSleep ? (int)Math.Ceiling(_state.SleepRemainingSec!.Value / 60.0) : 0;
        TabSleepBtn.Content = hasSleep ? $"{minsLeft}m" : "Sleep";
        SleepStatusText.Text = hasSleep ? $"{minsLeft}m left" : "Off";

        UpdateTabStyles();

        if (_activePanel == "queue") RenderQueue();
        if (_activePanel == "lyrics")
        {
            int durKey = _state.Duration > 0 ? (int)Math.Round(_state.Duration) : 0;
            var pref = track != null ? LyricsHelper.LoadPref(track.Id) : new LyricsPref();
            string expectedKey = track != null ? $"{track.Id}:{durKey}:{pref.Query ?? ""}" : "";
            if (expectedKey != _lastLyricsKey)
            {
                _ = EnsureLyricsLoadedAsync();
            }
            else
            {
                UpdateActiveLyricLine(false);
            }
        }
    }

    private static void StyleAmbientPill(System.Windows.Controls.Button btn, bool active)
    {
        btn.Background = active ? BrushSand : BrushPillIdle;
        btn.Foreground = active ? BrushSandInk : BrushText;
    }

    // ==================== DRAG & EDGE AUTO-HIDE ====================
    private void OnDragSurfaceDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton != MouseButton.Left) return;
        var el = sender as UIElement;
        if (el == null) return;

        var screenPt = PointToScreen(e.GetPosition(this));
        var dpi = VisualTreeHelper.GetDpi(this);
        _isPointerDown = true;
        _didDrag = false;
        _pendingDockSide = null;
        _dragStartScreen = new System.Windows.Point(screenPt.X / dpi.DpiScaleX, screenPt.Y / dpi.DpiScaleY);
        _dragStartLeft = Left;
        _dragStartTop = Top;
        el.CaptureMouse();
        e.Handled = true;
    }

    private void OnDragSurfaceMove(object sender, System.Windows.Input.MouseEventArgs e)
    {
        if (!_isPointerDown) return;
        var screenPt = PointToScreen(e.GetPosition(this));
        var dpi = VisualTreeHelper.GetDpi(this);
        double sx = screenPt.X / dpi.DpiScaleX;
        double sy = screenPt.Y / dpi.DpiScaleY;

        double dx = sx - _dragStartScreen.X;
        double dy = sy - _dragStartScreen.Y;
        if (!_didDrag && Math.Sqrt(dx * dx + dy * dy) > 5)
        {
            _didDrag = true;
        }
        if (!_didDrag) return;

        var (wa, _, _) = GetCurrentWorkArea();

        if (_mode == ViewMode.Docked)
        {
            Left = _dockedSide == "left" ? wa.Left : wa.Right - Width;
            Top = Math.Clamp(_dragStartTop + dy, wa.Top + 16, wa.Bottom - Height - 16);
            return;
        }

        double rawX = _dragStartLeft + dx;
        double rawY = _dragStartTop + dy;
        Left = Math.Clamp(rawX, wa.Left, Math.Max(wa.Left, wa.Right - Width));
        Top = Math.Clamp(rawY, wa.Top, Math.Max(wa.Top, wa.Bottom - Height));

        const double edgePx = 18;
        bool nearLeft = rawX <= wa.Left + edgePx || sx <= wa.Left + 24;
        bool nearRight = rawX + Width >= wa.Right - edgePx || sx >= wa.Right - 24;

        _pendingDockSide = nearLeft ? "left" : nearRight ? "right" : null;
        IslandShell.BorderBrush = _pendingDockSide != null ? BrushCoastal : BrushBorderNormal;
    }

    private void OnDragSurfaceUp(object sender, MouseButtonEventArgs e)
    {
        if (!_isPointerDown) return;
        _isPointerDown = false;
        (sender as UIElement)?.ReleaseMouseCapture();
        IslandShell.BorderBrush = BrushBorderNormal;

        if (_didDrag)
        {
            if (_mode != ViewMode.Docked && _pendingDockSide != null)
            {
                _dockedSide = _pendingDockSide;
                _pendingDockSide = null;
                ApplyLayout(ViewMode.Docked, null);
            }
            e.Handled = true;
            return;
        }

        // Clean tap (no drag): toggle docked -> compact or compact -> expanded
        if (_mode == ViewMode.Docked)
        {
            ApplyLayout(ViewMode.Compact, null);
        }
        else if (_mode == ViewMode.Compact)
        {
            if (_hasReceivedState && !_state.Unlocked)
            {
                _sendCommand("openMainWindow", null);
            }
            else
            {
                ApplyLayout(ViewMode.Expanded, null);
            }
        }
        e.Handled = true;
    }

    // ==================== LYRICS PANEL ====================
    private LyricsCandidate? GetActiveCandidate()
    {
        var list = _lyricsResult?.Candidates;
        if (list != null && _lyricsCandidateIdx >= 0 && _lyricsCandidateIdx < list.Count)
        {
            return list[_lyricsCandidateIdx];
        }
        if (_lyricsResult != null && _lyricsResult.Found)
        {
            return new LyricsCandidate
            {
                Id = 0,
                Duration = _lyricsResult.Duration,
                SyncedLyrics = _lyricsResult.SyncedLyrics,
                PlainLyrics = _lyricsResult.PlainLyrics
            };
        }
        return null;
    }

    private async Task EnsureLyricsLoadedAsync(string? forceManualQuery = null)
    {
        var track = _state.CurrentTrack;
        if (track == null)
        {
            _lyricsResult = null;
            RenderLyricsBody();
            return;
        }

        var pref = LyricsHelper.LoadPref(track.Id);
        _lyricsOffsetSec = pref.OffsetSec;
        int durKey = _state.Duration > 0 ? (int)Math.Round(_state.Duration) : 0;
        string qToUse = forceManualQuery ?? pref.Query ?? "";
        string key = $"{track.Id}:{durKey}:{qToUse}";

        if (forceManualQuery == null && key == _lastLyricsKey && _lyricsResult != null)
        {
            UpdateActiveLyricLine(false);
            return;
        }

        _lastLyricsKey = key;
        if (!string.IsNullOrEmpty(qToUse)) LyrSearchInput.Text = qToUse;

        if (forceManualQuery == null && _lyricsCache.TryGetValue(key, out var cached))
        {
            _lyricsResult = cached;
            _lyricsCandidateIdx = FindSavedCandidateIdx(cached, pref.CandidateId);
            _lyricsLoading = false;
            RenderLyricsBody();
            return;
        }

        _lyricsLoading = true;
        _lyricsResult = null;
        RenderLyricsBody();

        string qs = !string.IsNullOrEmpty(qToUse)
            ? $"q={Uri.EscapeDataString(qToUse)}"
            : $"title={Uri.EscapeDataString(track.Title)}&artist={Uri.EscapeDataString(track.Artist)}";
        if (durKey > 0) qs += $"&duration={durKey}";

        var data = await _fetchLyricsAsync(qs);
        _lyricsCache[key] = data;
        _lyricsResult = data;

        if (forceManualQuery != null)
        {
            _lyricsCandidateIdx = 0;
            long? firstId = data.Candidates?.FirstOrDefault()?.Id;
            LyricsHelper.SavePref(track.Id, new LyricsPref
            {
                OffsetSec = _lyricsOffsetSec,
                Query = forceManualQuery,
                CandidateId = firstId
            });
            if (data.Found) LyrSearchRow.Visibility = Visibility.Collapsed;
        }
        else
        {
            _lyricsCandidateIdx = FindSavedCandidateIdx(data, pref.CandidateId);
        }

        _lyricsLoading = false;
        RenderLyricsBody();
    }

    private static int FindSavedCandidateIdx(LyricsResponse resp, long? savedId)
    {
        if (!savedId.HasValue || resp.Candidates == null) return 0;
        int idx = resp.Candidates.FindIndex(c => c.Id == savedId.Value);
        return idx >= 0 ? idx : 0;
    }

    private void RenderLyricsBody()
    {
        var track = _state.CurrentTrack;
        var cands = _lyricsResult?.Candidates;
        var cand = GetActiveCandidate();

        if (cands != null && cands.Count > 1)
        {
            LyrVersionBtn.Visibility = Visibility.Visible;
            string durTxt = cand?.Duration > 0 ? $" · {LyricsHelper.FormatTime(cand.Duration.Value)}" : "";
            LyrVersionBtn.Content = $"V{_lyricsCandidateIdx + 1}/{cands.Count}{durTxt}";
        }
        else
        {
            LyrVersionBtn.Visibility = Visibility.Collapsed;
        }

        _lyricsLines = LyricsHelper.ParseLrc(cand?.SyncedLyrics);
        _lyricsLineButtons.Clear();
        _lastActiveLineIdx = -1;
        LyrLinesStack.Children.Clear();

        LyrOffsetPanel.Visibility = _lyricsLines.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        LyrOffsetResetBtn.Content = _lyricsOffsetSec > 0 ? $"+{_lyricsOffsetSec:0.0}s" : $"{_lyricsOffsetSec:0.0}s";
        LyrOffsetResetBtn.IsEnabled = Math.Abs(_lyricsOffsetSec) > 0.01;

        if (track == null)
        {
            LyrLinesStack.Children.Add(MakeStatusText("Play a track to view lyrics."));
            return;
        }
        if (_lyricsLoading)
        {
            LyrLinesStack.Children.Add(MakeStatusText("Finding lyrics..."));
            return;
        }

        if (_lyricsLines.Count > 0)
        {
            for (int i = 0; i < _lyricsLines.Count; i++)
            {
                var line = _lyricsLines[i];
                var btn = new System.Windows.Controls.Button
                {
                    Content = new TextBlock
                    {
                        Text = line.Text,
                        TextWrapping = TextWrapping.Wrap,
                        LineHeight = 16
                    },
                    HorizontalContentAlignment = System.Windows.HorizontalAlignment.Left,
                    Background = System.Windows.Media.Brushes.Transparent,
                    Foreground = BrushMuted,
                    BorderThickness = new Thickness(0),
                    Padding = new Thickness(8, 5, 8, 5),
                    Margin = new Thickness(0, 1, 0, 1),
                    FontSize = 11.5,
                    Cursor = System.Windows.Input.Cursors.Hand
                };
                btn.Click += (_, _) => _sendCommand("seek", Math.Max(0, line.TimeSec - _lyricsOffsetSec));
                _lyricsLineButtons.Add(btn);
                LyrLinesStack.Children.Add(btn);
            }
            UpdateActiveLyricLine(true);
            return;
        }

        if (!string.IsNullOrWhiteSpace(cand?.PlainLyrics))
        {
            LyrLinesStack.Children.Add(new TextBlock
            {
                Text = cand.PlainLyrics,
                TextWrapping = TextWrapping.Wrap,
                Foreground = BrushText,
                FontSize = 11.5,
                LineHeight = 18
            });
            return;
        }

        LyrSearchRow.Visibility = Visibility.Visible;
        LyrLinesStack.Children.Add(MakeStatusText("No lyrics found. Search title above."));
    }

    private static TextBlock MakeStatusText(string text) => new()
    {
        Text = text,
        Foreground = BrushMuted,
        FontSize = 11.5,
        HorizontalAlignment = System.Windows.HorizontalAlignment.Center,
        Margin = new Thickness(0, 24, 0, 0)
    };

    private void UpdateActiveLyricLine(bool force)
    {
        if (_lyricsLines.Count == 0 || _lyricsLineButtons.Count == 0) return;
        double effective = _state.CurrentTime + _lyricsOffsetSec + 0.15;
        int idx = -1;
        for (int i = 0; i < _lyricsLines.Count; i++)
        {
            if (effective >= _lyricsLines[i].TimeSec) idx = i;
            else break;
        }
        if (idx == _lastActiveLineIdx && !force) return;
        _lastActiveLineIdx = idx;

        for (int i = 0; i < _lyricsLineButtons.Count; i++)
        {
            var btn = _lyricsLineButtons[i];
            if (i == idx)
            {
                btn.Background = BrushActiveBg;
                btn.Foreground = BrushText;
                btn.FontWeight = FontWeights.Bold;
                btn.FontSize = 12.5;
                btn.Opacity = 1.0;
            }
            else
            {
                btn.Background = System.Windows.Media.Brushes.Transparent;
                btn.Foreground = BrushMuted;
                btn.FontWeight = FontWeights.Normal;
                btn.FontSize = 11.5;
                btn.Opacity = (idx >= 0 && i < idx) ? 0.5 : 0.88;
            }
        }

        if (idx >= 0 && idx < _lyricsLineButtons.Count)
        {
            var target = _lyricsLineButtons[idx];
            target.UpdateLayout();
            try
            {
                var rel = target.TransformToAncestor(LyrLinesStack).Transform(new System.Windows.Point(0, 0));
                double desired = rel.Y - (LyrScroll.ViewportHeight / 2.0) + (target.ActualHeight / 2.0);
                LyrScroll.ScrollToVerticalOffset(Math.Max(0, desired));
            }
            catch { }
        }
    }

    // ==================== QUEUE PANEL ====================
    private void RenderQueue()
    {
        var q = _state.Queue ?? new List<TrackInfo>();
        QueueHeaderText.Text = $"Up Next ({q.Count})";
        QueueListStack.Children.Clear();
        if (q.Count == 0)
        {
            QueueListStack.Children.Add(MakeStatusText("Queue is empty."));
            return;
        }

        foreach (var item in q.Take(14))
        {
            bool active = _state.CurrentTrack != null && _state.CurrentTrack.Id == item.Id;
            var btn = new System.Windows.Controls.Button
            {
                Content = new TextBlock
                {
                    Text = active ? $"●  {item.Title}" : item.Title,
                    TextTrimming = TextTrimming.CharacterEllipsis
                },
                HorizontalContentAlignment = System.Windows.HorizontalAlignment.Left,
                Background = active ? BrushActiveBg : System.Windows.Media.Brushes.Transparent,
                Foreground = active ? BrushText : BrushMuted,
                FontWeight = active ? FontWeights.Bold : FontWeights.Normal,
                FontSize = 11.5,
                BorderThickness = new Thickness(0),
                Padding = new Thickness(8, 6, 8, 6),
                Margin = new Thickness(0, 1, 0, 1),
                Cursor = System.Windows.Input.Cursors.Hand
            };
            btn.Click += (_, _) => _sendCommand("selectQueueTrack", item.Id);
            QueueListStack.Children.Add(btn);
        }
    }

    // ==================== BUTTON HANDLERS ====================
    private void OnPrevClick(object sender, RoutedEventArgs e) => _sendCommand("prev", null);
    private void OnPlayPauseClick(object sender, RoutedEventArgs e) => _sendCommand("togglePlay", null);
    private void OnNextClick(object sender, RoutedEventArgs e) => _sendCommand("next", null);
    private void OnShuffleClick(object sender, RoutedEventArgs e) => _sendCommand("toggleShuffle", null);
    private void OnRepeatClick(object sender, RoutedEventArgs e) => _sendCommand("toggleRepeat", null);
    private void OnFavoriteClick(object sender, RoutedEventArgs e) => _sendCommand("toggleFavorite", null);
    private void OnSaveOfflineClick(object sender, RoutedEventArgs e) => _sendCommand("toggleOffline", null);
    private void OnOpenMainClick(object sender, RoutedEventArgs e) => _sendCommand("openMainWindow", null);
    private void OnCollapseClick(object sender, RoutedEventArgs e) => ApplyLayout(ViewMode.Compact, null);

    private void OnSeekStart(object sender, MouseButtonEventArgs e) => _isSeeking = true;
    private void OnSeekEnd(object sender, MouseButtonEventArgs e)
    {
        _isSeeking = false;
        _sendCommand("seek", SeekSlider.Value);
    }

    private void OnVolumeChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_suppressSliderEvents || _sendCommand == null) return;
        double v = Math.Clamp(e.NewValue / 100.0, 0, 1);
        if (v > 0) _lastNonZeroVol = v;
        _sendCommand("setVolume", v);
    }

    private void OnMuteClick(object sender, RoutedEventArgs e)
    {
        if (_state.Volume > 0)
        {
            _lastNonZeroVol = _state.Volume;
            _sendCommand("setVolume", 0.0);
        }
        else
        {
            _sendCommand("setVolume", _lastNonZeroVol > 0 ? _lastNonZeroVol : 0.8);
        }
    }

    private void OnTabLyricsClick(object sender, RoutedEventArgs e) => ToggleSidePanel("lyrics");
    private void OnTabAmbientClick(object sender, RoutedEventArgs e) => ToggleSidePanel("ambient");
    private void OnTabSleepClick(object sender, RoutedEventArgs e) => ToggleSidePanel("sleep");
    private void OnTabQueueClick(object sender, RoutedEventArgs e) => ToggleSidePanel("queue");

    private void OnAmbientOffClick(object sender, RoutedEventArgs e) => _sendCommand("setAmbientMode", "off");
    private void OnAmbientRainClick(object sender, RoutedEventArgs e) => _sendCommand("setAmbientMode", "rain");
    private void OnAmbientWavesClick(object sender, RoutedEventArgs e) => _sendCommand("setAmbientMode", "waves");
    private void OnAmbientVolumeChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_suppressSliderEvents || _sendCommand == null) return;
        _sendCommand("setAmbientVolume", Math.Clamp(e.NewValue / 100.0, 0.05, 0.65));
    }

    private void OnSleepChoiceClick(object sender, RoutedEventArgs e)
    {
        if (sender is System.Windows.Controls.Button b && int.TryParse(b.Tag?.ToString(), out int mins))
        {
            _sendCommand("setSleepTimer", mins > 0 ? mins : null);
            ApplyLayout(ViewMode.Expanded, null);
        }
    }

    private void OnLyrVersionClick(object sender, RoutedEventArgs e)
    {
        var cands = _lyricsResult?.Candidates;
        var track = _state.CurrentTrack;
        if (cands == null || cands.Count <= 1 || track == null) return;
        _lyricsCandidateIdx = (_lyricsCandidateIdx + 1) % cands.Count;
        var pref = LyricsHelper.LoadPref(track.Id);
        pref.CandidateId = cands[_lyricsCandidateIdx].Id;
        LyricsHelper.SavePref(track.Id, pref);
        RenderLyricsBody();
    }

    private void OnLyrSearchToggleClick(object sender, RoutedEventArgs e)
    {
        LyrSearchRow.Visibility = LyrSearchRow.Visibility == Visibility.Visible ? Visibility.Collapsed : Visibility.Visible;
        if (LyrSearchRow.Visibility == Visibility.Visible) LyrSearchInput.Focus();
    }

    private void OnLyrSearchSubmitClick(object sender, RoutedEventArgs e)
    {
        string q = LyrSearchInput.Text.Trim();
        if (!string.IsNullOrEmpty(q)) _ = EnsureLyricsLoadedAsync(q);
    }

    private void OnLyrSearchKeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key == Key.Enter)
        {
            string q = LyrSearchInput.Text.Trim();
            if (!string.IsNullOrEmpty(q)) _ = EnsureLyricsLoadedAsync(q);
        }
    }

    private void NudgeOffset(double delta)
    {
        var track = _state.CurrentTrack;
        if (track == null) return;
        _lyricsOffsetSec = Math.Clamp(Math.Round((_lyricsOffsetSec + delta) * 10.0) / 10.0, -60, 60);
        var pref = LyricsHelper.LoadPref(track.Id);
        pref.OffsetSec = _lyricsOffsetSec;
        LyricsHelper.SavePref(track.Id, pref);
        LyrOffsetResetBtn.Content = _lyricsOffsetSec > 0 ? $"+{_lyricsOffsetSec:0.0}s" : $"{_lyricsOffsetSec:0.0}s";
        LyrOffsetResetBtn.IsEnabled = Math.Abs(_lyricsOffsetSec) > 0.01;
        UpdateActiveLyricLine(true);
    }

    private void OnOffsetMinusClick(object sender, RoutedEventArgs e) => NudgeOffset(-0.5);
    private void OnOffsetPlusClick(object sender, RoutedEventArgs e) => NudgeOffset(0.5);
    private void OnOffsetResetClick(object sender, RoutedEventArgs e)
    {
        var track = _state.CurrentTrack;
        if (track == null) return;
        _lyricsOffsetSec = 0;
        var pref = LyricsHelper.LoadPref(track.Id);
        pref.OffsetSec = 0;
        LyricsHelper.SavePref(track.Id, pref);
        LyrOffsetResetBtn.Content = "0.0s";
        LyrOffsetResetBtn.IsEnabled = false;
        UpdateActiveLyricLine(true);
    }
}
