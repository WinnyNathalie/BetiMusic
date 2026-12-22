using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.Json.Serialization;
using System.Windows;
using Forms = System.Windows.Forms;

namespace BetiMusicDesktop.Services;

public sealed class MonitorDescriptor
{
    [JsonPropertyName("id")]
    public string Id { get; set; } = "";

    [JsonPropertyName("label")]
    public string Label { get; set; } = "";

    [JsonPropertyName("isPrimary")]
    public bool IsPrimary { get; set; }

    [JsonPropertyName("width")]
    public int Width { get; set; }

    [JsonPropertyName("height")]
    public int Height { get; set; }

    [JsonPropertyName("dpiPercent")]
    public int DpiPercent { get; set; } = 100;

    // Protocol v2 web clients use a scale ratio. Retain the original fields
    // for desktop clients still reading percentages.
    [JsonPropertyName("name")]
    public string Name => Label;

    [JsonPropertyName("primary")]
    public bool Primary => IsPrimary;

    [JsonPropertyName("dpiScale")]
    public double DpiScale => DpiPercent / 100.0;
}

/// <summary>
/// Multi-monitor & Per-Monitor DPI v2 placement service (FR-13).
/// Computes DPI-safe WPF DIP work areas and recovers cleanly on monitor disconnect.
/// </summary>
public static class MonitorService
{
    [StructLayout(LayoutKind.Sequential)]
    private struct POINT
    {
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);

    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(
        IntPtr hmonitor,
        int dpiType,
        out uint dpiX,
        out uint dpiY
    );

    private const uint MONITOR_DEFAULTTONEAREST = 2;

    public static List<MonitorDescriptor> GetMonitors()
    {
        var screens = Forms.Screen.AllScreens;
        var list = new List<MonitorDescriptor>(screens.Length);
        for (int i = 0; i < screens.Length; i++)
        {
            var s = screens[i];
            int dpiPct = GetScreenDpiPercent(s);
            list.Add(new MonitorDescriptor
            {
                Id = s.DeviceName,
                Label = $"Display {i + 1}",
                IsPrimary = s.Primary,
                Width = s.Bounds.Width,
                Height = s.Bounds.Height,
                DpiPercent = dpiPct
            });
        }
        return list;
    }

    public static int GetScreenDpiPercent(Forms.Screen screen)
    {
        try
        {
            var pt = new POINT
            {
                X = screen.Bounds.Left + screen.Bounds.Width / 2,
                Y = screen.Bounds.Top + screen.Bounds.Height / 2
            };
            IntPtr hMon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
            if (hMon != IntPtr.Zero && GetDpiForMonitor(hMon, 0, out uint dpiX, out _) == 0 && dpiX >= 72)
            {
                return (int)Math.Round(dpiX * 100.0 / 96.0);
            }
        }
        catch { }
        return 100;
    }

    public static Forms.Screen ResolveTargetScreen(string mode, string? targetMonitorId)
    {
        var all = Forms.Screen.AllScreens;
        if (all.Length == 0) return Forms.Screen.PrimaryScreen!;

        if (string.Equals(mode, "specific", StringComparison.OrdinalIgnoreCase) &&
            !string.IsNullOrWhiteSpace(targetMonitorId))
        {
            var match = all.FirstOrDefault(s =>
                string.Equals(s.DeviceName, targetMonitorId, StringComparison.OrdinalIgnoreCase));
            if (match != null) return match;
        }

        if (string.Equals(mode, "follow_active", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                IntPtr fg = GetForegroundWindow();
                if (fg != IntPtr.Zero)
                {
                    return Forms.Screen.FromHandle(fg);
                }
            }
            catch { }
        }

        return Forms.Screen.PrimaryScreen ?? all[0];
    }

    public static Rect GetWorkAreaInDips(Forms.Screen screen)
    {
        double scale = Math.Max(1.0, GetScreenDpiPercent(screen) / 100.0);
        var wa = screen.WorkingArea;
        return new Rect(
            wa.Left / scale,
            wa.Top / scale,
            wa.Width / scale,
            wa.Height / scale
        );
    }

    public static (double Left, double Top) ClampToWorkArea(
        double desiredLeft,
        double desiredTop,
        double width,
        double height,
        Forms.Screen screen)
    {
        Rect wa = GetWorkAreaInDips(screen);
        double maxLeft = Math.Max(wa.Left, wa.Right - width);
        double maxTop = Math.Max(wa.Top, wa.Bottom - height);
        return (
            Math.Clamp(desiredLeft, wa.Left, maxLeft),
            Math.Clamp(desiredTop, wa.Top, maxTop)
        );
    }
}
