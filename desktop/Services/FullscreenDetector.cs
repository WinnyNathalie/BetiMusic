using System;
using System.Runtime.InteropServices;
using Forms = System.Windows.Forms;

namespace BetiMusicDesktop.Services;

/// <summary>
/// Lightweight Win32 fullscreen foreground detector (FR-12).
/// Used to auto-hide the floating island during fullscreen video/games/presentations
/// without stealing focus or clearing saved island coordinates.
/// </summary>
public static class FullscreenDetector
{
    [StructLayout(LayoutKind.Sequential)]
    private struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern IntPtr GetDesktopWindow();

    [DllImport("user32.dll")]
    private static extern IntPtr GetShellWindow();

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    public static bool IsAnotherAppFullscreen()
    {
        try
        {
            IntPtr fg = GetForegroundWindow();
            if (fg == IntPtr.Zero || fg == GetDesktopWindow() || fg == GetShellWindow())
            {
                return false;
            }

            GetWindowThreadProcessId(fg, out uint pid);
            if (pid == (uint)Environment.ProcessId)
            {
                return false;
            }

            if (!GetWindowRect(fg, out RECT r)) return false;

            var screen = Forms.Screen.FromHandle(fg);
            var b = screen.Bounds;

            return r.Left <= b.Left + 2 &&
                   r.Top <= b.Top + 2 &&
                   r.Right >= b.Right - 2 &&
                   r.Bottom >= b.Bottom - 2;
        }
        catch
        {
            return false;
        }
    }
}
