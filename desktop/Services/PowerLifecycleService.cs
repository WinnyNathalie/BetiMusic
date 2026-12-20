using System;
using Microsoft.Win32;

namespace BetiMusicDesktop.Services;

/// <summary>
/// Windows Power & Display lifecycle observer (FR-16 / FR-13).
/// Notifies BetiMusic before laptop suspend so checkpoints flush cleanly,
/// and triggers monitor re-clamping whenever displays connect or disconnect.
/// </summary>
public sealed class PowerLifecycleService : IDisposable
{
    private readonly Action _onSuspend;
    private readonly Action _onResume;
    private readonly Action _onDisplaysChanged;

    public PowerLifecycleService(
        Action onSuspend,
        Action onResume,
        Action onDisplaysChanged)
    {
        _onSuspend = onSuspend;
        _onResume = onResume;
        _onDisplaysChanged = onDisplaysChanged;

        SystemEvents.PowerModeChanged += OnPowerModeChanged;
        SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
    }

    private void OnPowerModeChanged(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Suspend)
        {
            _onSuspend();
        }
        else if (e.Mode == PowerModes.Resume)
        {
            _onResume();
        }
    }

    private void OnDisplaySettingsChanged(object? sender, EventArgs e)
    {
        _onDisplaysChanged();
    }

    public void Dispose()
    {
        SystemEvents.PowerModeChanged -= OnPowerModeChanged;
        SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged;
    }
}
