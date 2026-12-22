using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using BetiMusicDesktop.Services;
using Forms = System.Windows.Forms;

namespace BetiMusicDesktop;

public partial class IslandWindow : Window
{
    private enum ViewMode { Compact, Expanded, Docked }

    private const int TotalPages = 5;

    private readonly Action<string, object?> _sendCommand;
    private readonly Func<string, Task<LyricsResponse>> _fetchLyricsAsync;
    private readonly DispatcherTimer _clockTimer;
    private readonly DispatcherTimer _fullscreenTimer;
    private bool _hiddenForFullscreen;
    private bool _userRequestedHide;

    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TRANSPARENT = 0x00000020;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

    private ViewMode _mode = ViewMode.Compact;
    private int _pageIdx; // 0=Player, 1=Checklist, 2=Sound/Ambient, 3=Queue, 4=Sleep/Tools
    private List<ChecklistItem> _checklist = new();
    private bool _lyricsMode; // Default OFF (optional!)
    private bool _compactHovered;
    private bool _lyricsHovered;
    private string _dockedSide = "right"; // "left" | "right" | "top"
    private IslandSettings _settings = new();
    private bool _stuckTop;
    private bool _hasReceivedState;

    public bool IsMinimalNotch => _settings.MinimalNotch;
    public bool IsStickNotch => _settings.EdgeMode == "stick";
    public IslandSettings CurrentSettings => _settings;

    public void ApplyDesktopConfigPatch(DesktopConfigPatch patch)
    {
        if (patch.Opacity.HasValue)
        {
            _settings.Opacity = Math.Clamp(patch.Opacity.Value, 0.5, 1.0);
        }
        if (patch.AlwaysOnTop.HasValue)
        {
            _settings.AlwaysOnTop = patch.AlwaysOnTop.Value;
        }
        if (patch.AutoHideFullscreen.HasValue)
        {
            _settings.AutoHideFullscreen = patch.AutoHideFullscreen.Value;
            if (!_settings.AutoHideFullscreen && _hiddenForFullscreen)
            {
                _hiddenForFullscreen = false;
                if (!_userRequestedHide) Show();
            }
        }
        if (patch.ClickThrough.HasValue)
        {
            _settings.ClickThrough = patch.ClickThrough.Value;
        }
        if (!string.IsNullOrWhiteSpace(patch.SizeScale))
        {
            _settings.SizeScale = patch.SizeScale;
        }
        if (!string.IsNullOrWhiteSpace(patch.MiniPreset))
        {
            _settings.MiniPreset = patch.MiniPreset;
            _settings.MinimalNotch = patch.MiniPreset == "minimal_pill";
            _lyricsMode = !_state.External && patch.MiniPreset == "lyrics_widget";
            if (patch.MiniPreset == "album_card")
            {
                _mode = ViewMode.Expanded;
                _pageIdx = 0;
            }
            else if (_mode == ViewMode.Expanded)
            {
                _mode = ViewMode.Compact;
            }
        }
        if (!string.IsNullOrWhiteSpace(patch.MonitorMode))
        {
            _settings.MonitorMode = patch.MonitorMode;
        }
        if (patch.TargetMonitorId != null)
        {
            _settings.TargetMonitorId = patch.TargetMonitorId;
        }
        if (patch.HotkeysEnabled.HasValue)
        {
            _settings.HotkeysEnabled = patch.HotkeysEnabled.Value;
        }

        IslandSettingsStore.Save(_settings);
        ApplyNativeWindowOptions();
        // Non-geometric settings must preserve a manually dragged position, even
        // when the selected monitor differs from the current one.
        if (patch.SizeScale != null || patch.MiniPreset != null)
            ApplyLayout(_mode);
        if (patch.MonitorMode != null || patch.TargetMonitorId != null)
            RecalculateMonitorPlacement();
        UpdateCompactBarVisual();
        RenderState();
        _sendCommand("syncTrayMenus", null);
    }

    public void ToggleClickThrough()
    {
        ApplyDesktopConfigPatch(new DesktopConfigPatch { ClickThrough = !_settings.ClickThrough });
    }

    private bool _mediaIdle;

    public void SetStandalone(bool standalone)
    {
        if (!standalone) return;
        OpenOnlineButton.Visibility = OpenOnlineMenu.Visibility = Visibility.Collapsed;
        ArtworkFrame.ToolTip = "Standalone";
        ArtworkFrame.IsHitTestVisible = false;
    }

    public void SetMediaIdle(bool idle)
    {
        if (_mediaIdle == idle) return;
        _mediaIdle = idle;
        if (idle) Hide();
        else if (!_userRequestedHide && !_hiddenForFullscreen) Show();
    }

    public void SetUserHidden(bool hidden)
    {
        _userRequestedHide = hidden;
        if (hidden) Hide();
        else
        {
            _hiddenForFullscreen = false;
            Show();
        }
    }

    public void ApplyNativeWindowOptions()
    {
        Opacity = Math.Clamp(_settings.Opacity, 0.5, 1.0);
        Topmost = _settings.AlwaysOnTop;
        try
        {
            var hwnd = new WindowInteropHelper(this).Handle;
            if (hwnd != IntPtr.Zero)
            {
                int style = GetWindowLong(hwnd, GWL_EXSTYLE);
                if (_settings.ClickThrough) style |= WS_EX_TRANSPARENT;
                else style &= ~WS_EX_TRANSPARENT;
                SetWindowLong(hwnd, GWL_EXSTYLE, style);
            }
        }
        catch { }
    }

    public void RecalculateMonitorPlacement()
    {
        try
        {
            var targetScreen = MonitorService.ResolveTargetScreen(_settings.MonitorMode, _settings.TargetMonitorId);
            var wa = MonitorService.GetWorkAreaInDips(targetScreen);
            double desiredLeft = Left;
            double desiredTop = Top;
            if (double.IsNaN(desiredLeft) || double.IsNaN(desiredTop) ||
                desiredLeft < wa.Left - Width || desiredLeft > wa.Right ||
                desiredTop < wa.Top - Height || desiredTop > wa.Bottom)
            {
                desiredLeft = wa.Left + (wa.Width - Math.Max(Width, 260)) / 2.0;
                desiredTop = wa.Top + 10;
            }
            var (clampedLeft, clampedTop) = MonitorService.ClampToWorkArea(
                desiredLeft,
                desiredTop,
                Math.Max(Width, 120),
                Math.Max(Height, 36),
                targetScreen);
            Left = clampedLeft;
            Top = clampedTop;
        }
        catch { }
    }

    public void ToggleMinimalNotch()
    {
        _settings.MinimalNotch = !_settings.MinimalNotch;
        _settings.MiniPreset = _settings.MinimalNotch ? "minimal_pill" : "control_bar";
        IslandSettingsStore.Save(_settings);
        ApplyLayout(_mode);
        UpdateCompactBarVisual();
        _sendCommand("syncTrayMenus", null);
    }

    public void ToggleStickNotch()
    {
        if (_settings.EdgeMode == "stick")
        {
            _settings.EdgeMode = "autohide";
            _settings.StuckTop = false;
            _stuckTop = false;
        }
        else
        {
            _settings.EdgeMode = "stick";
            _settings.StuckTop = true;
            _stuckTop = true;
        }
        IslandSettingsStore.Save(_settings);
        ApplyLayout(_mode);
        RenderState();
        _sendCommand("syncTrayMenus", null);
    }
    private DesktopState _state = new();
    private double _lastNonZeroVol = 0.85;
    private bool _suppressSliderEvents;
    private bool _isSeeking;

    // Drag tracking (hardware screen pixels — zero WPF PointToScreen feedback loop)
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOZORDER = 0x0004;
    private const uint SWP_NOACTIVATE = 0x0010;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    private bool _isPointerDown;
    private bool _didDrag;
    private IntPtr _dragHwnd;
    private System.Drawing.Point _dragStartCursorPx;
    private int _dragStartLeftPx;
    private int _dragStartTopPx;
    private int _dragWidthPx;
    private int _dragHeightPx;
    private int _lastAppliedX = int.MinValue;
    private int _lastAppliedY = int.MinValue;
    private string? _pendingDockSide;

    // Lyrics state
    private readonly Dictionary<string, LyricsResponse> _lyricsCache = new();
    private readonly Dictionary<string, LyricsPref> _prefsCache = new();
    private string _fetchedTrackId = "";
    private bool _fetchedHadDuration;
    private string _fetchedQuery = "";
    private int _lyricsFetchSeq;
    private LyricsResponse? _lyricsResult;
    private bool _lyricsLoading;
    private int _lyricsCandidateIdx;
    private double _lyricsOffsetSec;
    private List<LyricsLine> _lyricsLines = new();
    private int _currentLineIdx = -1;
    private bool _waveformAnimating;
    private string _lastCompactLyricRendered = "";

    private static readonly SolidColorBrush BrushWhite = new(System.Windows.Media.Color.FromRgb(0xFF, 0xFF, 0xFF));
    private static readonly SolidColorBrush BrushMuted = new(System.Windows.Media.Color.FromRgb(0x9A, 0xA8, 0xB8));
    private static readonly SolidColorBrush BrushSand = new(System.Windows.Media.Color.FromRgb(0xD8, 0xCB, 0xB2));
    private static readonly SolidColorBrush BrushSandInk = new(System.Windows.Media.Color.FromRgb(0x09, 0x11, 0x1C));
    private static readonly SolidColorBrush BrushCoastal = new(System.Windows.Media.Color.FromRgb(0x6F, 0x9F, 0xC8));
    private static readonly SolidColorBrush BrushPillIdle = new(System.Windows.Media.Color.FromArgb(0x1E, 0xFF, 0xFF, 0xFF));
    private static readonly SolidColorBrush BrushDotIdle = new(System.Windows.Media.Color.FromArgb(0x50, 0xFF, 0xFF, 0xFF));
    private static readonly SolidColorBrush BrushActiveRow = new(System.Windows.Media.Color.FromArgb(0x24, 0xFF, 0xFF, 0xFF));
    private static readonly SolidColorBrush BrushBorderNormal = new(System.Windows.Media.Color.FromArgb(0x24, 0xFF, 0xFF, 0xFF));

    public IslandWindow(Action<string, object?> sendCommand, Func<string, Task<LyricsResponse>> fetchLyricsAsync)
    {
        _sendCommand = sendCommand;
        _fetchLyricsAsync = fetchLyricsAsync;
        _settings = IslandSettingsStore.Load();
        _checklist = ChecklistStore.Load();
        _stuckTop = _settings.EdgeMode == "stick" && _settings.StuckTop;
        _suppressSliderEvents = true;
        InitializeComponent();
        _suppressSliderEvents = false;

        LoadArtwork();

        _clockTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(15) };
        _clockTimer.Tick += (_, _) => UpdateClock();
        _clockTimer.Start();

        _fullscreenTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(1200) };
        _fullscreenTimer.Tick += (_, _) =>
        {
            if (!_settings.AutoHideFullscreen || _userRequestedHide || _mediaIdle) return;
            bool isFs = FullscreenDetector.IsAnotherAppFullscreen();
            if (isFs && !_hiddenForFullscreen && IsVisible)
            {
                _hiddenForFullscreen = true;
                Hide();
            }
            else if (!isFs && _hiddenForFullscreen)
            {
                _hiddenForFullscreen = false;
                Show();
            }
        };
        _fullscreenTimer.Start();

        Loaded += (_, _) =>
        {
            UpdateClock();
            PositionTopCenter();
            ApplyNativeWindowOptions();
            ApplyLayout(ViewMode.Compact);
            RecalculateMonitorPlacement();
            RenderState();
        };

        Closed += (_, _) => _clockTimer.Stop();
    }

    private void LoadArtwork()
    {
        string iconPath = Path.Combine(AppContext.BaseDirectory, "assets", "icon.png");
        if (!File.Exists(iconPath)) return;
        try
        {
            var bmp = new BitmapImage();
            bmp.BeginInit();
            bmp.UriSource = new Uri(iconPath, UriKind.Absolute);
            bmp.CacheOption = BitmapCacheOption.OnLoad;
            bmp.EndInit();
            BetiArtworkImg.Source = bmp;
        }
        catch { }
    }

    private void UpdateClock()
    {
        string baseClock = DateTime.Now.ToString("ddd dd MMM yyyy  HH:mm", CultureInfo.InvariantCulture);
        ClockText.Text = !string.IsNullOrWhiteSpace(_state.FocusCountdown)
            ? $"{baseClock}  ·  Focus {_state.FocusCountdown}"
            : baseClock;
    }

    private static string FormatClockMinSec(double sec)
    {
        if (double.IsNaN(sec) || double.IsInfinity(sec) || sec < 0) return "00:00";
        int total = (int)Math.Floor(sec);
        int m = total / 60;
        int s = total % 60;
        return $"{m:D2}:{s:D2}";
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
        Width = 408;
        Height = _stuckTop ? 54 : 62;
        Left = Math.Round(wa.Left + (wa.Width - Width) / 2);
        Top = _stuckTop ? Math.Round(wa.Top) : Math.Round(wa.Top + 10);
    }

    private void ApplyLayout(ViewMode nextMode)
    {
        var prevMode = _mode;
        double prevWidth = Width;
        _mode = nextMode;

        bool isDocked = _mode == ViewMode.Docked;
        bool isCompact = _mode == ViewMode.Compact;
        bool isExpanded = _mode == ViewMode.Expanded;
        bool isSplitLyrics = isExpanded && _lyricsMode && _pageIdx == 0;
        bool isDockedTop = isDocked && _dockedSide == "top";
        bool isTopNotch = !isDocked && _settings.EdgeMode == "stick" && _stuckTop;

        OuterGrid.Margin = isDocked
            ? new Thickness(0)
            : isTopNotch
            ? new Thickness(8, 0, 8, 8)
            : new Thickness(8);

        if (isDockedTop)
        {
            DockPill.Width = 64;
            DockPill.Height = 6;
            DockPillBrush.StartPoint = new System.Windows.Point(0, 0.5);
            DockPillBrush.EndPoint = new System.Windows.Point(1, 0.5);
        }
        else
        {
            DockPill.Width = 6;
            DockPill.Height = 56;
            DockPillBrush.StartPoint = new System.Windows.Point(0.5, 0);
            DockPillBrush.EndPoint = new System.Windows.Point(0.5, 1);
        }

        DockedView.Visibility = isDocked ? Visibility.Visible : Visibility.Collapsed;
        IslandShell.Visibility = isDocked ? Visibility.Collapsed : Visibility.Visible;
        CompactView.Visibility = isCompact ? Visibility.Visible : Visibility.Collapsed;
        ExpandedView.Visibility = isExpanded ? Visibility.Visible : Visibility.Collapsed;

        bool isMinimalCompact = isCompact && _settings.MinimalNotch;

        IslandShell.CornerRadius = isTopNotch
            ? new CornerRadius(0, 0, isMinimalCompact ? 16 : 22, isMinimalCompact ? 16 : 22)
            : isMinimalCompact
            ? new CornerRadius(18)
            : isCompact
            ? new CornerRadius(22)
            : new CornerRadius(24);
        IslandShell.BorderThickness = isTopNotch
            ? new Thickness(1, 0, 1, 1)
            : new Thickness(1);
        IslandShell.Padding = isMinimalCompact
            ? new Thickness(10, 4, 10, 4)
            : isCompact
            ? new Thickness(12, 6, 12, 6)
            : new Thickness(12, 10, 12, 10);

        CompactCenterText.FontSize = isMinimalCompact ? 11.5 : 12.5;

        // In Split Lyrics mode (Image 2), hide outer carousel arrows & dots so both halves get clean room
        LeftArrowCol.Width = isSplitLyrics ? new GridLength(0) : new GridLength(28);
        RightArrowCol.Width = isSplitLyrics ? new GridLength(0) : new GridLength(28);
        PrevPageBtn.Visibility = isSplitLyrics ? Visibility.Collapsed : Visibility.Visible;
        NextPageBtn.Visibility = isSplitLyrics ? Visibility.Collapsed : Visibility.Visible;
        PageDotsPanel.Visibility = isSplitLyrics ? Visibility.Collapsed : Visibility.Visible;

        MainContentCol.Width = isSplitLyrics ? new GridLength(274) : new GridLength(1, GridUnitType.Star);
        SplitLyricsCol.Width = isSplitLyrics ? new GridLength(1, GridUnitType.Star) : new GridLength(0);
        SplitLyricsPane.Visibility = isSplitLyrics ? Visibility.Visible : Visibility.Collapsed;
        ClockText.Visibility = isSplitLyrics ? Visibility.Collapsed : Visibility.Visible;

        PagePlayer.Visibility = _pageIdx == 0 ? Visibility.Visible : Visibility.Collapsed;
        PageChecklist.Visibility = _pageIdx == 1 ? Visibility.Visible : Visibility.Collapsed;
        PageSound.Visibility = _pageIdx == 2 ? Visibility.Visible : Visibility.Collapsed;
        PageQueue.Visibility = _pageIdx == 3 ? Visibility.Visible : Visibility.Collapsed;
        PageTools.Visibility = _pageIdx == 4 ? Visibility.Visible : Visibility.Collapsed;

        UpdateDots();

        bool isChecklistExpanded = isExpanded && _pageIdx == 1;
        double scaleFactor = _settings.SizeScale == "compact"
            ? 0.90
            : _settings.SizeScale == "large"
            ? 1.12
            : 1.0;
        double baseW = isDockedTop ? 96 : isDocked ? 22 : isMinimalCompact ? 248 : isCompact ? 408 : isSplitLyrics ? 604 : 464;
        double baseH = isDockedTop ? 20 : isDocked ? 86 : isMinimalCompact ? (isTopNotch ? 36 : 44) : isCompact ? (isTopNotch ? 54 : 62) : isChecklistExpanded ? (isTopNotch ? 194 : 202) : (isTopNotch ? 160 : 168);
        double targetW = isDocked ? baseW : Math.Round(baseW * scaleFactor);
        double targetH = isDocked ? baseH : Math.Round(baseH * (scaleFactor == 1.0 ? 1.0 : (1.0 + (scaleFactor - 1.0) * 0.6)));

        var (wa, _, _) = GetCurrentWorkArea();
        double nextLeft = Left;
        double nextTop = Top;

        if (isDockedTop)
        {
            double centerX = Left + prevWidth / 2.0;
            nextLeft = Math.Clamp(centerX - targetW / 2.0, wa.Left + 24, wa.Right - targetW - 24);
            nextTop = wa.Top;
        }
        else if (isDocked)
        {
            nextLeft = _dockedSide == "left" ? wa.Left : wa.Right - targetW;
            nextTop = Math.Clamp(Top, wa.Top + 24, wa.Bottom - targetH - 24);
        }
        else if (prevMode == ViewMode.Docked)
        {
            if (_dockedSide == "top")
            {
                double centerX = Left + prevWidth / 2.0;
                nextLeft = Math.Clamp(centerX - targetW / 2.0, wa.Left + 10, wa.Right - targetW - 10);
                nextTop = wa.Top + 8;
            }
            else
            {
                nextLeft = _dockedSide == "left" ? wa.Left + 14 : wa.Right - targetW - 14;
                nextTop = Math.Clamp(Top, wa.Top + 10, wa.Bottom - targetH - 10);
            }
        }
        else
        {
            if (Math.Abs(prevWidth - targetW) > 1)
            {
                nextLeft = Left + (prevWidth - targetW) / 2.0;
            }
            nextLeft = Math.Clamp(nextLeft, wa.Left, Math.Max(wa.Left, wa.Right - targetW));
            nextTop = isTopNotch
                ? wa.Top
                : Math.Clamp(nextTop, wa.Top, Math.Max(wa.Top, wa.Bottom - targetH));
        }

        Width = targetW;
        Height = targetH;
        Left = Math.Round(nextLeft);
        Top = Math.Round(nextTop);

        UpdateCompactBarVisual();

        if (prevMode != _mode || Math.Abs(prevWidth - targetW) > 1)
        {
            AnimateShellMorph();
        }

        if (_pageIdx == 1 && isExpanded) RenderChecklist();
        if (_pageIdx == 3 && isExpanded) RenderQueue();
        if (_lyricsMode) _ = EnsureLyricsLoadedAsync();
    }

    private void AnimateShellMorph()
    {
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        var dur = TimeSpan.FromMilliseconds(210);
        ShellScale.BeginAnimation(ScaleTransform.ScaleXProperty, new DoubleAnimation(0.95, 1.0, dur) { EasingFunction = ease });
        ShellScale.BeginAnimation(ScaleTransform.ScaleYProperty, new DoubleAnimation(0.94, 1.0, dur) { EasingFunction = ease });
        IslandShell.BeginAnimation(OpacityProperty, new DoubleAnimation(0.68, 1.0, dur) { EasingFunction = ease });
    }

    private void AnimatePageSlide(int direction)
    {
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        var dur = TimeSpan.FromMilliseconds(190);
        PageSlideTransform.BeginAnimation(
            TranslateTransform.XProperty,
            new DoubleAnimation(direction * 22.0, 0.0, dur) { EasingFunction = ease }
        );
        PageSlideContainer.BeginAnimation(
            OpacityProperty,
            new DoubleAnimation(0.25, 1.0, dur) { EasingFunction = ease }
        );
    }

    private void AnimateLyricGlide()
    {
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        var dur = TimeSpan.FromMilliseconds(160);
        LyricsGlideTransform.BeginAnimation(
            TranslateTransform.YProperty,
            new DoubleAnimation(4.0, 0.0, dur) { EasingFunction = ease }
        );
        CinemaLyricsView.BeginAnimation(
            OpacityProperty,
            new DoubleAnimation(0.65, 1.0, dur) { EasingFunction = ease }
        );
    }

    private void UpdatePlayingAnimations(bool playing)
    {
        if (playing == _waveformAnimating) return;
        _waveformAnimating = playing;

        if (playing)
        {
            StartBarBounce(WaveBar1, 0.28, 0.95, 460, 0);
            StartBarBounce(WaveBar2, 0.35, 1.00, 580, 120);
            StartBarBounce(WaveBar3, 0.25, 0.90, 510, 240);
            StartBarBounce(WaveBar4, 0.30, 0.85, 640, 80);

            DockPill.BeginAnimation(
                OpacityProperty,
                new DoubleAnimation(0.62, 1.0, TimeSpan.FromMilliseconds(1700))
                {
                    AutoReverse = true,
                    RepeatBehavior = RepeatBehavior.Forever,
                    EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut }
                }
            );
        }
        else
        {
            WaveBar1.BeginAnimation(ScaleTransform.ScaleYProperty, null);
            WaveBar2.BeginAnimation(ScaleTransform.ScaleYProperty, null);
            WaveBar3.BeginAnimation(ScaleTransform.ScaleYProperty, null);
            WaveBar4.BeginAnimation(ScaleTransform.ScaleYProperty, null);
            DockPill.BeginAnimation(OpacityProperty, null);
            DockPill.Opacity = 1.0;
        }
    }

    private static void StartBarBounce(ScaleTransform target, double from, double to, int ms, int delayMs)
    {
        target.BeginAnimation(
            ScaleTransform.ScaleYProperty,
            new DoubleAnimation(from, to, TimeSpan.FromMilliseconds(ms))
            {
                BeginTime = TimeSpan.FromMilliseconds(delayMs),
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut }
            }
        );
    }

    private System.Windows.Media.Brush GetNormalShellBorder()
    {
        return (TryFindResource("IslandBorderSheen") as System.Windows.Media.Brush) ?? BrushBorderNormal;
    }

    private void UpdateDots()
    {
        var dots = new[] { Dot0, Dot1, Dot2, Dot3, Dot4 };
        for (int i = 0; i < dots.Length; i++)
        {
            bool active = i == _pageIdx;
            dots[i].Width = active ? 16 : 4;
            dots[i].Background = active ? BrushWhite : BrushDotIdle;
        }
    }

    private void UpdateCompactBarVisual()
    {
        var track = _state.CurrentTrack;
        bool isLocked = _hasReceivedState && !_state.Unlocked;
        var source = isLocked || track == null ? null : _state.PlaybackSource;
        var brush = source switch
        {
            "Offline" => System.Windows.Media.Brushes.MediumAquamarine,
            "Cached" => System.Windows.Media.Brushes.LightSkyBlue,
            "Streaming" => System.Windows.Media.Brushes.SandyBrown,
            "Spotify" => System.Windows.Media.Brushes.LightGreen,
            "YouTube" => System.Windows.Media.Brushes.Salmon,
            _ when _state.External && track != null => BrushCoastal,
            _ => null
        };
        CompactSource.Visibility = ExpandedSource.Visibility =
            brush == null ? Visibility.Collapsed : Visibility.Visible;
        if (brush != null)
        {
            CompactSource.Foreground = ExpandedSource.Foreground = brush;
            CompactSource.Text = ExpandedSource.Text = source;
        }
        string? liveLyric = (_lyricsMode && _currentLineIdx >= 0 && _currentLineIdx < _lyricsLines.Count)
            ? _lyricsLines[_currentLineIdx].Text
            : null;

        bool showLiveLyricMode = _lyricsMode && !string.IsNullOrWhiteSpace(liveLyric) && !isLocked;

        if (isLocked)
        {
            CompactCenterText.Text = "BetiMusic Locked (Enter PIN)";
        }
        else if (showLiveLyricMode)
        {
            if (_lastCompactLyricRendered != liveLyric)
            {
                _lastCompactLyricRendered = liveLyric!;
                CompactCenterText.Text = liveLyric!;
                var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
                var dur = TimeSpan.FromMilliseconds(180);
                CompactTextSlide.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(6.0, 0.0, dur) { EasingFunction = ease });
                CompactCenterText.BeginAnimation(OpacityProperty, new DoubleAnimation(0.4, 1.0, dur) { EasingFunction = ease });
            }
        }
        else
        {
            _lastCompactLyricRendered = "";
            string baseTitle = track != null ? track.Title : _state.External ? "Waiting for media" : "No track selected";
            CompactCenterText.Text = !string.IsNullOrWhiteSpace(_state.FocusCountdown)
                ? $"{baseTitle}  ·  {_state.FocusCountdown}"
                : baseTitle;
        }

        // In Minimal Notch or Live-Lyric compact mode, center text cleanly and reveal controls on hover
        bool hideControlsUntilHover = (showLiveLyricMode || _settings.MinimalNotch) && !_compactHovered;
        CompactCenterText.HorizontalAlignment = hideControlsUntilHover
            ? System.Windows.HorizontalAlignment.Center
            : System.Windows.HorizontalAlignment.Left;
        CompactControls.Visibility = hideControlsUntilHover
            ? Visibility.Collapsed
            : Visibility.Visible;
        CompactNoteIcon.Fill = _state.IsPlaying ? BrushCoastal : BrushMuted;
    }

    private bool _hadArtwork;

    public void UpdateState(DesktopState next)
    {
        _hasReceivedState = true;
        bool changedSource = _state.External != next.External;
        _state = next;
        if (next.External && next.Artwork != null) BetiArtworkImg.Source = next.Artwork;
        else if (changedSource || _hadArtwork) LoadArtwork();
        _hadArtwork = next.Artwork != null;
        if (next.External && _lyricsMode)
        {
            _lyricsMode = false;
            ApplyLayout(_mode);
        }
        PageSound.IsEnabled = PageQueue.IsEnabled = !next.External;
        RenderState();
    }

    private void RenderState()
    {
        UpdateClock();
        var track = _state.CurrentTrack;
        bool hasTrack = track != null;
        bool isLocked = _hasReceivedState && !_state.Unlocked;

        CompactPlayIcon.Visibility = _state.IsPlaying ? Visibility.Collapsed : Visibility.Visible;
        CompactPauseIcon.Visibility = _state.IsPlaying ? Visibility.Visible : Visibility.Collapsed;
        CompactPrevBtn.IsEnabled = hasTrack && _state.CanPrev;
        CompactPlayBtn.IsEnabled = hasTrack && _state.CanToggle;
        CompactNextBtn.IsEnabled = hasTrack && _state.CanNext;

        ExpTitleText.Text = isLocked
            ? "BetiMusic Locked"
            : hasTrack
            ? track!.Title
            : _state.External ? "Waiting for media" : "No track selected";
        ExpArtistText.Text = isLocked
            ? "Click icon to enter PIN"
            : hasTrack
            ? (_state.IsBuffering ? "Loading audio..." : track!.Artist)
            : _state.External ? "Play music in Spotify or your browser" : "Open BetiMusic to choose a track";

        WaveformBars.Visibility = _state.IsPlaying ? Visibility.Visible : Visibility.Collapsed;
        UpdatePlayingAnimations(_state.IsPlaying);

        ExpPlayIcon.Visibility = _state.IsPlaying ? Visibility.Collapsed : Visibility.Visible;
        ExpPauseIcon.Visibility = _state.IsPlaying ? Visibility.Visible : Visibility.Collapsed;
        ExpPrevBtn.IsEnabled = hasTrack && _state.CanPrev;
        ExpPlayBtn.IsEnabled = hasTrack && _state.CanToggle;
        ExpNextBtn.IsEnabled = hasTrack && _state.CanNext;

        TimeCurText.Text = FormatClockMinSec(_state.CurrentTime);
        double remaining = _state.Duration > 0 ? Math.Max(0, _state.Duration - _state.CurrentTime) : 0;
        TimeRemText.Text = $"-{FormatClockMinSec(remaining)}";

        if (!_isSeeking)
        {
            _suppressSliderEvents = true;
            double maxDur = _state.Duration > 0 ? Math.Floor(_state.Duration) : 100;
            SeekSlider.Maximum = Math.Max(1, maxDur);
            SeekSlider.Value = _state.Duration > 0 ? Math.Clamp(_state.CurrentTime, 0, maxDur) : 0;
            SeekSlider.IsEnabled = _state.CanSeek && hasTrack && _state.Duration > 0;
            _suppressSliderEvents = false;
        }

        // Lyrics Quote icon styling (filled bright white when ON, outline muted when OFF - exact Image 1 & 2!)
        LyricsToggleBtn.IsEnabled = !_state.External && hasTrack;
        LyricsQuoteOutline.Fill = _lyricsMode ? BrushWhite : System.Windows.Media.Brushes.Transparent;
        LyricsQuoteOutline.Stroke = _lyricsMode ? BrushWhite : BrushMuted;
        LyricsQuoteMarks.Foreground = _lyricsMode ? BrushSandInk : BrushMuted;

        FavBtn.IsEnabled = !_state.External && hasTrack;
        FavHeartPath.Stroke = _state.IsFavorite ? BrushCoastal : BrushMuted;
        FavHeartPath.Fill = _state.IsFavorite ? BrushCoastal : System.Windows.Media.Brushes.Transparent;

        StylePill(ShuffleBtn, _state.IsShuffle);
        StylePill(RepeatBtn, _state.IsRepeat);

        SaveOfflineBtn.IsEnabled = !_state.External && hasTrack && !_state.IsSavingOffline;
        SaveOfflineBtn.Content = _state.IsSavingOffline ? "..." : _state.IsTrackOffline ? "Saved" : "Save";
        StylePill(SaveOfflineBtn, _state.IsTrackOffline);

        _suppressSliderEvents = true;
        int volPct = (int)Math.Round(Math.Clamp(_state.Volume, 0, 1) * 100);
        VolSlider.Value = volPct;
        VolPctText.Text = $"{volPct}%";
        _suppressSliderEvents = false;
        MuteBtn.Content = volPct == 0 ? "Muted" : "Vol";

        string amb = string.IsNullOrEmpty(_state.AmbientMode) ? "off" : _state.AmbientMode.ToLowerInvariant();
        StyleSandPill(AmbOffBtn, amb == "off");
        StyleSandPill(AmbRainBtn, amb == "rain");
        StyleSandPill(AmbWavesBtn, amb == "waves");
        AmbientLevelRow.Visibility = amb == "off" ? Visibility.Collapsed : Visibility.Visible;

        _suppressSliderEvents = true;
        AmbientSlider.Value = Math.Clamp(Math.Round(_state.AmbientVolume * 100), 5, 65);
        _suppressSliderEvents = false;

        bool hasSleep = _state.SleepRemainingSec.HasValue && _state.SleepRemainingSec.Value > 0;
        int minsLeft = hasSleep ? (int)Math.Ceiling(_state.SleepRemainingSec!.Value / 60.0) : 0;
        SleepStatusText.Text = hasSleep ? $"{minsLeft}m left" : "Off";

        StyleSandPill(EdgeAutoHideBtn, _settings.EdgeMode == "autohide");
        StyleSandPill(EdgeStickBtn, _settings.EdgeMode == "stick");

        if (_pageIdx == 3 && _mode == ViewMode.Expanded) RenderQueue();

        if (_lyricsMode)
        {
            bool hasDur = _state.Duration > 0;
            bool needFetch = track == null
                ? _fetchedTrackId != ""
                : track.Id != _fetchedTrackId || (!_fetchedHadDuration && hasDur && !_lyricsLoading);

            if (needFetch)
            {
                _ = EnsureLyricsLoadedAsync();
            }
            else if (!_lyricsLoading)
            {
                UpdateActiveLyricLine();
            }
        }

        UpdateCompactBarVisual();
    }

    private static void StylePill(System.Windows.Controls.Button btn, bool active)
    {
        btn.Background = active ? BrushCoastal : BrushPillIdle;
        btn.Foreground = active ? BrushSandInk : BrushWhite;
    }

    private static void StyleSandPill(System.Windows.Controls.Button btn, bool active)
    {
        btn.Background = active ? BrushSand : BrushPillIdle;
        btn.Foreground = active ? BrushSandInk : BrushWhite;
    }

    // ==================== DRAG & EDGE AUTO-HIDE ====================
    private static bool IsInteractiveSource(DependencyObject? source)
    {
        var cur = source;
        while (cur != null)
        {
            if (cur is System.Windows.Controls.Primitives.ButtonBase
                || cur is System.Windows.Controls.Slider
                || cur is Thumb
                || cur is System.Windows.Controls.Primitives.ScrollBar
                || cur is System.Windows.Controls.TextBox
                || (cur is FrameworkElement fe && fe.Tag as string == "no-drag"))
            {
                return true;
            }
            cur = VisualTreeHelper.GetParent(cur);
        }
        return false;
    }

    private void OnDragSurfaceDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton != MouseButton.Left) return;
        if (sender is not UIElement el) return;
        if (IsInteractiveSource(e.OriginalSource as DependencyObject)) return;

        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd == IntPtr.Zero) return;

        _dragHwnd = hwnd;
        _dragStartCursorPx = Forms.Control.MousePosition;
        if (GetWindowRect(hwnd, out var rect))
        {
            _dragStartLeftPx = rect.Left;
            _dragStartTopPx = rect.Top;
            _dragWidthPx = Math.Max(1, rect.Right - rect.Left);
            _dragHeightPx = Math.Max(1, rect.Bottom - rect.Top);
        }
        else
        {
            var dpi = VisualTreeHelper.GetDpi(this);
            _dragStartLeftPx = (int)Math.Round(Left * dpi.DpiScaleX);
            _dragStartTopPx = (int)Math.Round(Top * dpi.DpiScaleY);
            _dragWidthPx = (int)Math.Round(Width * dpi.DpiScaleX);
            _dragHeightPx = (int)Math.Round(Height * dpi.DpiScaleY);
        }

        _isPointerDown = true;
        _didDrag = false;
        _pendingDockSide = null;
        _lastAppliedX = _dragStartLeftPx;
        _lastAppliedY = _dragStartTopPx;
        el.CaptureMouse();
        e.Handled = true;
    }

    private void OnDragSurfaceMove(object sender, System.Windows.Input.MouseEventArgs e)
    {
        if (!_isPointerDown) return;
        e.Handled = true;

        if (e.LeftButton != MouseButtonState.Pressed)
        {
            ResetDragState(sender as UIElement);
            return;
        }

        var curPx = Forms.Control.MousePosition;
        int dxPx = curPx.X - _dragStartCursorPx.X;
        int dyPx = curPx.Y - _dragStartCursorPx.Y;

        if (!_didDrag && (dxPx * dxPx + dyPx * dyPx) > 25)
        {
            _didDrag = true;
        }
        if (!_didDrag) return;

        var wa = Forms.Screen.FromPoint(curPx).WorkingArea;

        int targetX;
        int targetY;

        if (_mode == ViewMode.Docked)
        {
            if (_dockedSide == "top")
            {
                targetY = wa.Top;
                targetX = Math.Clamp(_dragStartLeftPx + dxPx, wa.Left + 16, Math.Max(wa.Left + 16, wa.Right - _dragWidthPx - 16));
            }
            else
            {
                targetX = _dockedSide == "left" ? wa.Left : wa.Right - _dragWidthPx;
                targetY = Math.Clamp(_dragStartTopPx + dyPx, wa.Top + 16, Math.Max(wa.Top + 16, wa.Bottom - _dragHeightPx - 16));
            }

            if (targetX != _lastAppliedX || targetY != _lastAppliedY)
            {
                _lastAppliedX = targetX;
                _lastAppliedY = targetY;
                SetWindowPos(_dragHwnd, IntPtr.Zero, targetX, targetY, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
            }
            return;
        }

        int rawX = _dragStartLeftPx + dxPx;
        int rawY = _dragStartTopPx + dyPx;
        targetX = Math.Clamp(rawX, wa.Left, Math.Max(wa.Left, wa.Right - _dragWidthPx));
        targetY = Math.Clamp(rawY, wa.Top, Math.Max(wa.Top, wa.Bottom - _dragHeightPx));

        if (targetX != _lastAppliedX || targetY != _lastAppliedY)
        {
            _lastAppliedX = targetX;
            _lastAppliedY = targetY;
            SetWindowPos(_dragHwnd, IntPtr.Zero, targetX, targetY, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        }

        var dpi = VisualTreeHelper.GetDpi(this);
        int sideEdgePx = (int)Math.Round(18 * dpi.DpiScaleX);
        int topEdgePx = (int)Math.Round(14 * dpi.DpiScaleY);
        int cursorSidePx = (int)Math.Round(24 * dpi.DpiScaleX);
        int cursorTopPx = (int)Math.Round(18 * dpi.DpiScaleY);

        bool nearLeft = rawX <= wa.Left + sideEdgePx || curPx.X <= wa.Left + cursorSidePx;
        bool nearRight = rawX + _dragWidthPx >= wa.Right - sideEdgePx || curPx.X >= wa.Right - cursorSidePx;
        bool nearTop = rawY <= wa.Top + topEdgePx || curPx.Y <= wa.Top + cursorTopPx;

        if (_settings.EdgeMode == "autohide")
        {
            string? nextDock = nearTop ? "top" : nearLeft ? "left" : nearRight ? "right" : null;
            if (nextDock != _pendingDockSide)
            {
                _pendingDockSide = nextDock;
                IslandShell.BorderBrush = _pendingDockSide != null ? BrushCoastal : GetNormalShellBorder();
            }
        }
        else
        {
            // Stick Notch mode: top snaps flush as Notch; dragging to left/right edge still lets you hide!
            string? nextDock = nearLeft ? "left" : nearRight ? "right" : nearTop ? "top" : null;
            if (nextDock != _pendingDockSide)
            {
                _pendingDockSide = nextDock;
                IslandShell.BorderBrush = (nextDock == "left" || nextDock == "right")
                    ? BrushCoastal
                    : nextDock == "top"
                    ? BrushSand
                    : GetNormalShellBorder();
            }
        }
    }

    private void ResetDragState(UIElement? el)
    {
        _isPointerDown = false;
        _didDrag = false;
        _pendingDockSide = null;
        if (el != null && el.IsMouseCaptured) el.ReleaseMouseCapture();
        IslandShell.BorderBrush = GetNormalShellBorder();
    }

    private void OnDragLostCapture(object sender, System.Windows.Input.MouseEventArgs e)
    {
        if (!_isPointerDown) return;
        _isPointerDown = false;
        _didDrag = false;
        _pendingDockSide = null;
        IslandShell.BorderBrush = GetNormalShellBorder();
    }

    private void OnDragSurfaceUp(object sender, MouseButtonEventArgs e)
    {
        if (!_isPointerDown) return;
        bool dragged = _didDrag;
        string? dockSide = _pendingDockSide;
        ResetDragState(sender as UIElement);

        if (dragged)
        {
            if (_mode != ViewMode.Docked)
            {
                if (_settings.EdgeMode == "autohide" && dockSide != null)
                {
                    _dockedSide = dockSide;
                    _stuckTop = false;
                    ApplyLayout(ViewMode.Docked);
                }
                else if (_settings.EdgeMode == "stick")
                {
                    if (dockSide == "left" || dockSide == "right")
                    {
                        _dockedSide = dockSide;
                        ApplyLayout(ViewMode.Docked);
                        e.Handled = true;
                        return;
                    }

                    bool shouldStickTop = dockSide == "top";
                    if (shouldStickTop != _stuckTop)
                    {
                        _stuckTop = shouldStickTop;
                        _settings.StuckTop = _stuckTop;
                        IslandSettingsStore.Save(_settings);
                        ApplyLayout(_mode);
                    }
                    else if (_stuckTop)
                    {
                        var (wa, _, _) = GetCurrentWorkArea();
                        Top = Math.Round(wa.Top);
                    }
                }
            }
            e.Handled = true;
            return;
        }

        if (_mode == ViewMode.Docked)
        {
            ApplyLayout(ViewMode.Compact);
        }
        else if (_mode == ViewMode.Compact)
        {
            if (_hasReceivedState && !_state.Unlocked)
            {
                _sendCommand("openMainWindow", null);
            }
            else
            {
                ApplyLayout(ViewMode.Expanded);
            }
        }
        e.Handled = true;
    }

    // ==================== CINEMA 3-LINE SYNCED LYRICS ====================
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

    private LyricsPref GetCachedPref(string trackId)
    {
        if (_prefsCache.TryGetValue(trackId, out var cached)) return cached;
        var loaded = LyricsHelper.LoadPref(trackId);
        _prefsCache[trackId] = loaded;
        return loaded;
    }

    private void SaveCachedPref(string trackId, LyricsPref pref)
    {
        _prefsCache[trackId] = pref;
        LyricsHelper.SavePref(trackId, pref);
    }

    private async Task EnsureLyricsLoadedAsync(string? forceManualQuery = null)
    {
        if (_state.External) return;
        var track = _state.CurrentTrack;
        if (track == null)
        {
            _lyricsFetchSeq += 1;
            _fetchedTrackId = "";
            _fetchedHadDuration = false;
            _fetchedQuery = "";
            _lyricsResult = null;
            _lyricsLoading = false;
            RenderLyricsPane();
            return;
        }

        var pref = GetCachedPref(track.Id);
        _lyricsOffsetSec = pref.OffsetSec;
        bool hasDur = _state.Duration > 0;
        int durKey = hasDur ? (int)Math.Round(_state.Duration) : 0;
        string qToUse = forceManualQuery ?? pref.Query ?? "";

        bool sameTrackAndReady = forceManualQuery == null
            && track.Id == _fetchedTrackId
            && qToUse == _fetchedQuery
            && (_fetchedHadDuration || !hasDur)
            && (_lyricsResult != null || _lyricsLoading);

        if (sameTrackAndReady)
        {
            if (!_lyricsLoading) UpdateActiveLyricLine();
            return;
        }

        _fetchedTrackId = track.Id;
        _fetchedHadDuration = hasDur;
        _fetchedQuery = qToUse;

        string cacheKey = $"{track.Id}:{(hasDur ? durKey : 0)}:{qToUse}";
        if (!string.IsNullOrEmpty(qToUse)) LyrSearchInput.Text = qToUse;

        if (forceManualQuery == null && _lyricsCache.TryGetValue(cacheKey, out var cached))
        {
            _lyricsFetchSeq += 1;
            _lyricsResult = cached;
            _lyricsCandidateIdx = FindSavedCandidateIdx(cached, pref.CandidateId);
            _lyricsLoading = false;
            RenderLyricsPane();
            return;
        }

        int seq = ++_lyricsFetchSeq;
        _lyricsLoading = true;
        _lyricsResult = null;
        RenderLyricsPane();

        string qs = !string.IsNullOrEmpty(qToUse)
            ? $"q={Uri.EscapeDataString(qToUse)}"
            : $"title={Uri.EscapeDataString(track.Title)}&artist={Uri.EscapeDataString(track.Artist)}";
        if (durKey > 0) qs += $"&duration={durKey}";

        var data = await _fetchLyricsAsync(qs);

        // Discard stale response if user switched songs or triggered a newer fetch
        if (seq != _lyricsFetchSeq) return;

        _lyricsCache[cacheKey] = data;
        _lyricsResult = data;

        if (forceManualQuery != null)
        {
            _lyricsCandidateIdx = 0;
            long? firstId = data.Candidates?.FirstOrDefault()?.Id;
            SaveCachedPref(track.Id, new LyricsPref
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
        RenderLyricsPane();
    }

    private static int FindSavedCandidateIdx(LyricsResponse resp, long? savedId)
    {
        if (!savedId.HasValue || resp.Candidates == null) return 0;
        int idx = resp.Candidates.FindIndex(c => c.Id == savedId.Value);
        return idx >= 0 ? idx : 0;
    }

    private void UpdateLyricsToolsVisibility()
    {
        bool show = _lyricsHovered || LyrSearchRow.Visibility == Visibility.Visible || (!_lyricsLoading && _lyricsResult != null && !_lyricsResult.Found);
        LyrOverlayControls.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
    }

    private void RenderLyricsPane()
    {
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
        _currentLineIdx = -1;

        LyrOffsetPanel.Visibility = _lyricsLines.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        LyrOffsetResetBtn.Content = _lyricsOffsetSec > 0 ? $"+{_lyricsOffsetSec:0.0}s" : $"{_lyricsOffsetSec:0.0}s";
        LyrOffsetResetBtn.IsEnabled = Math.Abs(_lyricsOffsetSec) > 0.01;

        if (_lyricsLoading)
        {
            CinemaLyricsView.Visibility = Visibility.Visible;
            PlainLyricsScroll.Visibility = Visibility.Collapsed;
            LyrPrevText.Text = "";
            LyrCurrentText.Text = "Finding lyrics...";
            LyrNextText.Text = "";
            UpdateLyricsToolsVisibility();
            return;
        }

        if (_lyricsLines.Count > 0)
        {
            CinemaLyricsView.Visibility = Visibility.Visible;
            PlainLyricsScroll.Visibility = Visibility.Collapsed;
            UpdateActiveLyricLine();
            UpdateLyricsToolsVisibility();
            return;
        }

        if (!string.IsNullOrWhiteSpace(cand?.PlainLyrics))
        {
            CinemaLyricsView.Visibility = Visibility.Collapsed;
            PlainLyricsScroll.Visibility = Visibility.Visible;
            PlainLyricsText.Text = cand.PlainLyrics;
            UpdateLyricsToolsVisibility();
            return;
        }

        CinemaLyricsView.Visibility = Visibility.Visible;
        PlainLyricsScroll.Visibility = Visibility.Collapsed;
        LyrPrevText.Text = "";
        LyrCurrentText.Text = "No lyrics found";
        LyrNextText.Text = "Click Find to search song title";
        LyrSearchRow.Visibility = Visibility.Visible;
        UpdateLyricsToolsVisibility();
    }

    private void UpdateActiveLyricLine()
    {
        if (_lyricsLines.Count == 0) return;
        double effective = _state.CurrentTime + _lyricsOffsetSec + 0.15;
        int idx = -1;
        for (int i = 0; i < _lyricsLines.Count; i++)
        {
            if (effective >= _lyricsLines[i].TimeSec) idx = i;
            else break;
        }

        bool changed = idx != _currentLineIdx;
        _currentLineIdx = idx;

        if (idx < 0)
        {
            LyrPrevText.Text = "";
            LyrCurrentText.Text = _lyricsLines[0].Text;
            LyrNextText.Text = _lyricsLines.Count > 1 ? _lyricsLines[1].Text : "";
        }
        else
        {
            LyrPrevText.Text = idx > 0 ? _lyricsLines[idx - 1].Text : "";
            LyrCurrentText.Text = _lyricsLines[idx].Text;
            LyrNextText.Text = idx + 1 < _lyricsLines.Count ? _lyricsLines[idx + 1].Text : "";
        }

        if (changed) AnimateLyricGlide();
        UpdateCompactBarVisual();
    }

    // ==================== AESTHETIC MINI CHECKLIST ====================
    private void RenderChecklist()
    {
        int total = _checklist.Count;
        int done = _checklist.Count(i => i.Done);

        double targetFill = 0;
        if (total == 0)
        {
            CheckCountText.Text = "0 tasks";
            CheckCountText.Foreground = BrushMuted;
        }
        else if (done == total)
        {
            CheckCountText.Text = $"All done ({done}/{total})";
            CheckCountText.Foreground = BrushCoastal;
            targetFill = 376;
        }
        else
        {
            CheckCountText.Text = $"{done} / {total}";
            CheckCountText.Foreground = BrushSand;
            targetFill = Math.Round(376.0 * done / total);
        }

        CheckProgressFill.BeginAnimation(
            WidthProperty,
            new DoubleAnimation(targetFill, TimeSpan.FromMilliseconds(220))
            {
                EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut }
            }
        );

        CheckClearDoneBtn.Visibility = done > 0 ? Visibility.Visible : Visibility.Collapsed;
        ChecklistStack.Children.Clear();

        if (total == 0)
        {
            ChecklistStack.Children.Add(new TextBlock
            {
                Text = "Nothing on your list yet. Add a quick goal above.",
                Foreground = new SolidColorBrush(System.Windows.Media.Color.FromRgb(0x6C, 0x80, 0x96)),
                FontSize = 11,
                FontStyle = FontStyles.Italic,
                Margin = new Thickness(4, 14, 4, 0),
                TextAlignment = TextAlignment.Center
            });
            return;
        }

        var delStyle = TryFindResource("CheckDeleteBtn") as Style;
        var rowBg = new SolidColorBrush(System.Windows.Media.Color.FromArgb(0x12, 0xFF, 0xFF, 0xFF));
        var rowBgDone = new SolidColorBrush(System.Windows.Media.Color.FromArgb(0x09, 0xFF, 0xFF, 0xFF));
        var ringBrush = new SolidColorBrush(System.Windows.Media.Color.FromRgb(0x7A, 0x94, 0xAE));
        var doneTextBrush = new SolidColorBrush(System.Windows.Media.Color.FromRgb(0x6B, 0x7E, 0x93));

        foreach (var item in _checklist)
        {
            var captured = item;

            var card = new Border
            {
                Background = captured.Done ? rowBgDone : rowBg,
                CornerRadius = new CornerRadius(9),
                Padding = new Thickness(8, 5, 5, 5),
                Margin = new Thickness(0, 0, 0, 4),
                Cursor = System.Windows.Input.Cursors.Hand,
                Tag = "no-drag"
            };

            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            // Custom tactile circular checkbox
            var circle = new Border
            {
                Width = 15,
                Height = 15,
                CornerRadius = new CornerRadius(7.5),
                BorderThickness = new Thickness(captured.Done ? 0 : 1.4),
                BorderBrush = ringBrush,
                Background = captured.Done ? BrushSand : System.Windows.Media.Brushes.Transparent,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 8, 0)
            };
            if (captured.Done)
            {
                circle.Child = new TextBlock
                {
                    Text = "✓",
                    Foreground = BrushSandInk,
                    FontSize = 10,
                    FontWeight = FontWeights.ExtraBold,
                    HorizontalAlignment = System.Windows.HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                    Margin = new Thickness(0, -1, 0, 0)
                };
            }
            Grid.SetColumn(circle, 0);
            grid.Children.Add(circle);

            var label = new TextBlock
            {
                Text = captured.Text,
                Foreground = captured.Done ? doneTextBrush : BrushWhite,
                FontSize = 11.5,
                FontWeight = captured.Done ? FontWeights.Normal : FontWeights.SemiBold,
                TextTrimming = TextTrimming.CharacterEllipsis,
                VerticalAlignment = VerticalAlignment.Center,
                ToolTip = captured.Text
            };
            if (captured.Done)
            {
                label.TextDecorations = TextDecorations.Strikethrough;
            }
            Grid.SetColumn(label, 1);
            grid.Children.Add(label);

            var delBtn = new System.Windows.Controls.Button
            {
                Style = delStyle,
                Content = "×",
                ToolTip = "Remove task",
                Margin = new Thickness(4, 0, 0, 0)
            };
            delBtn.Click += (_, args) =>
            {
                args.Handled = true;
                _checklist.RemoveAll(x => x.Id == captured.Id);
                ChecklistStore.Save(_checklist);
                RenderChecklist();
            };
            Grid.SetColumn(delBtn, 2);
            grid.Children.Add(delBtn);

            card.Child = grid;
            card.MouseLeftButtonUp += (_, args) =>
            {
                if (_didDrag) return;
                captured.Done = !captured.Done;
                ChecklistStore.Save(_checklist);
                RenderChecklist();
                args.Handled = true;
            };

            ChecklistStack.Children.Add(card);
        }
    }

    private void AddChecklistTaskFromInput()
    {
        string text = CheckInputBox.Text.Trim();
        if (string.IsNullOrEmpty(text)) return;
        _checklist.Insert(0, new ChecklistItem { Text = text, Done = false });
        ChecklistStore.Save(_checklist);
        CheckInputBox.Text = "";
        RenderChecklist();
    }

    private void OnChecklistInputFocus(object sender, MouseButtonEventArgs e)
    {
        Activate();
    }

    private void OnChecklistInputTextChanged(object sender, TextChangedEventArgs e)
    {
        CheckPlaceholder.Visibility = string.IsNullOrEmpty(CheckInputBox.Text)
            ? Visibility.Visible
            : Visibility.Collapsed;
    }

    private void OnChecklistInputKeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key == Key.Enter)
        {
            AddChecklistTaskFromInput();
            e.Handled = true;
        }
    }

    private void OnChecklistAddClick(object sender, RoutedEventArgs e)
    {
        AddChecklistTaskFromInput();
        CheckInputBox.Focus();
    }

    private void OnChecklistClearDoneClick(object sender, RoutedEventArgs e)
    {
        _checklist.RemoveAll(x => x.Done);
        ChecklistStore.Save(_checklist);
        RenderChecklist();
    }

    // ==================== QUEUE PAGE ====================
    private void RenderQueue()
    {
        var q = _state.Queue ?? new List<TrackInfo>();
        QueueHeaderText.Text = "Up Next";
        QueueCountText.Text = q.Count > 0 ? $"{q.Count} tracks" : "";
        QueueListStack.Children.Clear();
        if (q.Count == 0)
        {
            QueueListStack.Children.Add(new TextBlock
            {
                Text = "Queue is empty.",
                Foreground = BrushMuted,
                FontSize = 11.5,
                Margin = new Thickness(2, 14, 0, 0)
            });
            return;
        }

        var rowStyle = TryFindResource("QueueRowBtn") as Style;
        var activeBg = new SolidColorBrush(System.Windows.Media.Color.FromArgb(0x28, 0x6F, 0x9F, 0xC8));

        int idx = 0;
        foreach (var item in q.Take(16))
        {
            idx += 1;
            bool active = _state.CurrentTrack != null && _state.CurrentTrack.Id == item.Id;

            var rowGrid = new Grid();
            rowGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(22) });
            rowGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            rowGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var numBlock = new TextBlock
            {
                Text = active ? "●" : $"{idx:D2}",
                Foreground = active ? BrushSand : new SolidColorBrush(System.Windows.Media.Color.FromRgb(0x64, 0x77, 0x8C)),
                FontSize = active ? 9 : 10,
                FontWeight = FontWeights.Bold,
                VerticalAlignment = VerticalAlignment.Center
            };
            Grid.SetColumn(numBlock, 0);
            rowGrid.Children.Add(numBlock);

            var titleBlock = new TextBlock
            {
                Text = item.Title,
                TextTrimming = TextTrimming.CharacterEllipsis,
                VerticalAlignment = VerticalAlignment.Center
            };
            Grid.SetColumn(titleBlock, 1);
            rowGrid.Children.Add(titleBlock);

            if (active)
            {
                var nowBadge = new TextBlock
                {
                    Text = "Now",
                    Foreground = BrushCoastal,
                    FontSize = 10,
                    FontWeight = FontWeights.Bold,
                    Margin = new Thickness(8, 0, 0, 0),
                    VerticalAlignment = VerticalAlignment.Center
                };
                Grid.SetColumn(nowBadge, 2);
                rowGrid.Children.Add(nowBadge);
            }

            var btn = new System.Windows.Controls.Button
            {
                Style = rowStyle,
                Content = rowGrid,
                Background = active ? activeBg : System.Windows.Media.Brushes.Transparent,
                Foreground = active ? BrushWhite : BrushMuted,
                FontWeight = active ? FontWeights.Bold : FontWeights.Medium
            };
            btn.Click += (_, _) => _sendCommand("selectQueueTrack", item.Id);
            QueueListStack.Children.Add(btn);
        }
    }

    // ==================== BUTTON & HOVER HANDLERS ====================
    private void OnCompactMouseEnter(object sender, System.Windows.Input.MouseEventArgs e)
    {
        if (_isPointerDown) return;
        _compactHovered = true;
        UpdateCompactBarVisual();
    }

    private void OnCompactMouseLeave(object sender, System.Windows.Input.MouseEventArgs e)
    {
        if (_isPointerDown) return;
        _compactHovered = false;
        UpdateCompactBarVisual();
    }

    private void OnLyricsPaneEnter(object sender, System.Windows.Input.MouseEventArgs e)
    {
        _lyricsHovered = true;
        UpdateLyricsToolsVisibility();
    }

    private void OnLyricsPaneLeave(object sender, System.Windows.Input.MouseEventArgs e)
    {
        _lyricsHovered = false;
        UpdateLyricsToolsVisibility();
    }

    private void OnPrevPageClick(object sender, RoutedEventArgs e)
    {
        _pageIdx = (_pageIdx - 1 + TotalPages) % TotalPages;
        ApplyLayout(ViewMode.Expanded);
        AnimatePageSlide(-1);
    }

    private void OnNextPageClick(object sender, RoutedEventArgs e)
    {
        _pageIdx = (_pageIdx + 1) % TotalPages;
        ApplyLayout(ViewMode.Expanded);
        AnimatePageSlide(1);
    }

    private void SwitchToDot(int nextIdx)
    {
        if (nextIdx == _pageIdx) return;
        int dir = nextIdx > _pageIdx ? 1 : -1;
        _pageIdx = nextIdx;
        ApplyLayout(ViewMode.Expanded);
        AnimatePageSlide(dir);
    }

    private void OnDot0Click(object sender, MouseButtonEventArgs e) { if (_didDrag) return; SwitchToDot(0); e.Handled = true; }
    private void OnDot1Click(object sender, MouseButtonEventArgs e) { if (_didDrag) return; SwitchToDot(1); e.Handled = true; }
    private void OnDot2Click(object sender, MouseButtonEventArgs e) { if (_didDrag) return; SwitchToDot(2); e.Handled = true; }
    private void OnDot3Click(object sender, MouseButtonEventArgs e) { if (_didDrag) return; SwitchToDot(3); e.Handled = true; }
    private void OnDot4Click(object sender, MouseButtonEventArgs e) { if (_didDrag) return; SwitchToDot(4); e.Handled = true; }

    private void OnToggleLyricsModeClick(object sender, RoutedEventArgs e)
    {
        _lyricsMode = !_lyricsMode;
        _pageIdx = 0;
        ApplyLayout(ViewMode.Expanded);
        RenderState();
    }

    private void OnPrevLyricClick(object sender, MouseButtonEventArgs e)
    {
        if (_didDrag) return;
        if (_currentLineIdx > 0 && _currentLineIdx - 1 < _lyricsLines.Count)
        {
            _sendCommand("seek", Math.Max(0, _lyricsLines[_currentLineIdx - 1].TimeSec - _lyricsOffsetSec));
        }
        e.Handled = true;
    }

    private void OnNextLyricClick(object sender, MouseButtonEventArgs e)
    {
        if (_didDrag) return;
        if (_currentLineIdx >= 0 && _currentLineIdx + 1 < _lyricsLines.Count)
        {
            _sendCommand("seek", Math.Max(0, _lyricsLines[_currentLineIdx + 1].TimeSec - _lyricsOffsetSec));
        }
        e.Handled = true;
    }

    private void OnArtworkClick(object sender, MouseButtonEventArgs e)
    {
        if (_didDrag) return;
        _sendCommand("openMainWindow", null);
        e.Handled = true;
    }
    private void OnPrevClick(object sender, RoutedEventArgs e)
    {
        if (_state.CurrentTrack != null)
        {
            if (_state.CurrentTime > 3)
            {
                _state.CurrentTime = 0;
            }
            else if (_state.Queue.Count > 0)
            {
                int idx = _state.Queue.FindIndex(t => t.Id == _state.CurrentTrack.Id);
                if (idx >= 0)
                {
                    _state.CurrentTrack = _state.Queue[(idx - 1 + _state.Queue.Count) % _state.Queue.Count];
                    _state.CurrentTime = 0;
                }
            }
            _state.IsPlaying = true;
            RenderState();
        }
        _sendCommand("prev", null);
    }

    private void OnPlayPauseClick(object sender, RoutedEventArgs e)
    {
        if (_state.CurrentTrack != null)
        {
            _state.IsPlaying = !_state.IsPlaying;
            RenderState();
        }
        _sendCommand("togglePlay", null);
    }

    private void OnNextClick(object sender, RoutedEventArgs e)
    {
        if (_state.CurrentTrack != null)
        {
            if (!_state.IsShuffle && _state.Queue.Count > 0)
            {
                int idx = _state.Queue.FindIndex(t => t.Id == _state.CurrentTrack.Id);
                if (idx >= 0)
                {
                    _state.CurrentTrack = _state.Queue[(idx + 1) % _state.Queue.Count];
                    _state.CurrentTime = 0;
                }
            }
            _state.IsPlaying = true;
            _state.IsBuffering = true;
            RenderState();
        }
        _sendCommand("next", null);
    }

    private void OnShuffleClick(object sender, RoutedEventArgs e)
    {
        _state.IsShuffle = !_state.IsShuffle;
        RenderState();
        _sendCommand("toggleShuffle", null);
    }

    private void OnRepeatClick(object sender, RoutedEventArgs e)
    {
        _state.IsRepeat = !_state.IsRepeat;
        RenderState();
        _sendCommand("toggleRepeat", null);
    }

    private void OnFavoriteClick(object sender, RoutedEventArgs e)
    {
        if (_state.CurrentTrack != null)
        {
            _state.IsFavorite = !_state.IsFavorite;
            RenderState();
        }
        _sendCommand("toggleFavorite", null);
    }
    private void OnSaveOfflineClick(object sender, RoutedEventArgs e) => _sendCommand("toggleOffline", null);
    private void OnOpenMainClick(object sender, RoutedEventArgs e) => _sendCommand("openMainWindow", null);
    private void OnCollapseClick(object sender, RoutedEventArgs e) => ApplyLayout(ViewMode.Compact);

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
        VolPctText.Text = $"{Math.Round(v * 100)}%";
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
        }
    }

    private void OnEdgeAutoHideClick(object sender, RoutedEventArgs e)
    {
        _settings.EdgeMode = "autohide";
        _settings.StuckTop = false;
        _stuckTop = false;
        IslandSettingsStore.Save(_settings);
        ApplyLayout(_mode);
        RenderState();
    }

    private void OnEdgeStickClick(object sender, RoutedEventArgs e)
    {
        _settings.EdgeMode = "stick";
        _settings.StuckTop = true;
        _stuckTop = true;
        IslandSettingsStore.Save(_settings);
        ApplyLayout(_mode);
        RenderState();
    }

    private void OnIslandContextMenuOpening(object sender, ContextMenuEventArgs e)
    {
        CtxStartWin.IsChecked = WindowsStartupHelper.IsEnabled();
        CtxMinimalNotch.IsChecked = _settings.MinimalNotch;
        CtxStickNotch.IsChecked = _settings.EdgeMode == "stick";
    }

    private void OnCtxStartWinClick(object sender, RoutedEventArgs e)
    {
        bool next = !WindowsStartupHelper.IsEnabled();
        WindowsStartupHelper.SetEnabled(next);
        _sendCommand("syncTrayMenus", null);
    }

    private void OnCtxMinimalNotchClick(object sender, RoutedEventArgs e)
    {
        ToggleMinimalNotch();
    }

    private void OnCtxStickNotchClick(object sender, RoutedEventArgs e)
    {
        if (_settings.EdgeMode == "stick")
        {
            OnEdgeAutoHideClick(sender, e);
        }
        else
        {
            OnEdgeStickClick(sender, e);
        }
    }

    private void OnCtxQuitClick(object sender, RoutedEventArgs e)
    {
        _sendCommand("quitApp", null);
    }

    private void OnLyrVersionClick(object sender, RoutedEventArgs e)
    {
        var cands = _lyricsResult?.Candidates;
        var track = _state.CurrentTrack;
        if (cands == null || cands.Count <= 1 || track == null) return;
        _lyricsCandidateIdx = (_lyricsCandidateIdx + 1) % cands.Count;
        var pref = GetCachedPref(track.Id);
        pref.CandidateId = cands[_lyricsCandidateIdx].Id;
        SaveCachedPref(track.Id, pref);
        RenderLyricsPane();
    }

    private void OnLyrSearchToggleClick(object sender, RoutedEventArgs e)
    {
        LyrSearchRow.Visibility = LyrSearchRow.Visibility == Visibility.Visible ? Visibility.Collapsed : Visibility.Visible;
        if (LyrSearchRow.Visibility == Visibility.Visible) LyrSearchInput.Focus();
        UpdateLyricsToolsVisibility();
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
        var pref = GetCachedPref(track.Id);
        pref.OffsetSec = _lyricsOffsetSec;
        SaveCachedPref(track.Id, pref);
        LyrOffsetResetBtn.Content = _lyricsOffsetSec > 0 ? $"+{_lyricsOffsetSec:0.0}s" : $"{_lyricsOffsetSec:0.0}s";
        LyrOffsetResetBtn.IsEnabled = Math.Abs(_lyricsOffsetSec) > 0.01;
        UpdateActiveLyricLine();
    }

    private void OnOffsetMinusClick(object sender, RoutedEventArgs e) => NudgeOffset(-0.5);
    private void OnOffsetPlusClick(object sender, RoutedEventArgs e) => NudgeOffset(0.5);
    private void OnOffsetResetClick(object sender, RoutedEventArgs e)
    {
        var track = _state.CurrentTrack;
        if (track == null) return;
        _lyricsOffsetSec = 0;
        var pref = GetCachedPref(track.Id);
        pref.OffsetSec = 0;
        SaveCachedPref(track.Id, pref);
        LyrOffsetResetBtn.Content = "0.0s";
        LyrOffsetResetBtn.IsEnabled = false;
        UpdateActiveLyricLine();
    }
}
