using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text.Json.Serialization;
using System.Windows;
using System.Windows.Interop;

namespace BetiMusicDesktop.Services;

public sealed class HotkeyStatusInfo
{
    [JsonPropertyName("action")]
    public string Action { get; set; } = "";

    [JsonPropertyName("label")]
    public string Label { get; set; } = "";

    [JsonPropertyName("shortcut")]
    public string Shortcut { get; set; } = "";

    [JsonPropertyName("registered")]
    public bool Registered { get; set; }

    [JsonPropertyName("conflict")]
    public bool Conflict { get; set; }
}

/// <summary>
/// Windows Global Hotkeys manager (FR-14).
/// Registers Win32 RegisterHotKey bindings with conflict detection and clean disposal.
/// </summary>
public sealed class HotkeyService : IDisposable
{
    private const int WM_HOTKEY = 0x0312;
    private const uint MOD_ALT = 0x0001;
    private const uint MOD_CONTROL = 0x0002;
    private const uint MOD_NOREPEAT = 0x4000;

    private const uint VK_SPACE = 0x20;
    private const uint VK_LEFT = 0x25;
    private const uint VK_UP = 0x26;
    private const uint VK_RIGHT = 0x27;
    private const uint VK_DOWN = 0x28;
    private const uint VK_I = 0x49;
    private const uint VK_T = 0x54;

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    private sealed record BindingSpec(
        int Id,
        string Action,
        string Label,
        string Shortcut,
        uint Modifiers,
        uint VirtualKey
    );

    private static readonly BindingSpec[] Specs =
    {
        new(9101, "togglePlay", "Play / Pause", "Ctrl+Alt+Space", MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_SPACE),
        new(9102, "next", "Next Track", "Ctrl+Alt+Right", MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_RIGHT),
        new(9103, "prev", "Previous Track", "Ctrl+Alt+Left", MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_LEFT),
        new(9104, "volumeUp", "Volume Up", "Ctrl+Alt+Up", MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_UP),
        new(9105, "volumeDown", "Volume Down", "Ctrl+Alt+Down", MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_DOWN),
        new(9106, "toggleIsland", "Show / Hide Island", "Ctrl+Alt+I", MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_I),
        new(9107, "toggleClickThrough", "Toggle Click-Through", "Ctrl+Alt+T", MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_T),
    };

    private HwndSource? _source;
    private IntPtr _hwnd;
    private readonly Action<string> _onTriggered;
    private readonly List<HotkeyStatusInfo> _statuses = new();
    private bool _enabled = true;

    public HotkeyService(Action<string> onTriggered)
    {
        _onTriggered = onTriggered;
    }

    public IReadOnlyList<HotkeyStatusInfo> Statuses => _statuses;

    public void Attach(Window hostWindow, bool enabled)
    {
        _enabled = enabled;
        var helper = new WindowInteropHelper(hostWindow);
        _hwnd = helper.EnsureHandle();
        _source = HwndSource.FromHwnd(_hwnd);
        _source?.AddHook(WndProc);
        ApplyEnabled(enabled);
    }

    public void ApplyEnabled(bool enabled)
    {
        _enabled = enabled;
        UnregisterAll();
        _statuses.Clear();

        foreach (var spec in Specs)
        {
            bool ok = false;
            bool conflict = false;
            if (_enabled && _hwnd != IntPtr.Zero)
            {
                ok = RegisterHotKey(_hwnd, spec.Id, spec.Modifiers, spec.VirtualKey);
                conflict = !ok;
            }
            _statuses.Add(new HotkeyStatusInfo
            {
                Action = spec.Action,
                Label = spec.Label,
                Shortcut = spec.Shortcut,
                Registered = ok,
                Conflict = conflict
            });
        }
    }

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == WM_HOTKEY)
        {
            int id = wParam.ToInt32();
            foreach (var spec in Specs)
            {
                if (spec.Id == id)
                {
                    handled = true;
                    _onTriggered(spec.Action);
                    break;
                }
            }
        }
        return IntPtr.Zero;
    }

    private void UnregisterAll()
    {
        if (_hwnd == IntPtr.Zero) return;
        foreach (var spec in Specs)
        {
            try { UnregisterHotKey(_hwnd, spec.Id); } catch { }
        }
    }

    public void Dispose()
    {
        UnregisterAll();
        if (_source != null)
        {
            _source.RemoveHook(WndProc);
            _source = null;
        }
    }
}
