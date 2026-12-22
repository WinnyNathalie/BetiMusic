using System.IO;
using System.Windows;
using System.Windows.Controls;
using Windows.Media.Control;
using Windows.Media.Core;
using Windows.Media.Playback;
using BetiMusicDesktop;
using BetiMusicDesktop.Services;

internal static class MediaSmoke
{
    [STAThread]
    public static int Main()
    {
        var app = new Application();
        app.Startup += async (_, _) =>
        {
            try { await Run(); app.Shutdown(0); }
            catch (Exception ex) { Console.Error.WriteLine(ex); app.Shutdown(1); }
        };
        return app.Run();
    }

    private static async Task Run()
    {
        var broker = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        if (broker.GetSessions().Count != 0)
            throw new InvalidOperationException("Close other media sessions before this test.");

        string title = Guid.NewGuid().ToString();
        string file = Path.Combine(Path.GetTempPath(), title + ".wav");
        try
        {
            // 45 seconds of local PCM silence.
            using (var writer = new BinaryWriter(File.Create(file)))
            {
                int size = 45 * 16000;
                writer.Write("RIFF"u8); writer.Write(size + 36); writer.Write("WAVEfmt "u8);
                writer.Write(16); writer.Write((short)1); writer.Write((short)1);
                writer.Write(8000); writer.Write(16000); writer.Write((short)2); writer.Write((short)16);
                writer.Write("data"u8); writer.Write(size); writer.Write(new byte[size]);
            }
            using var player = new MediaPlayer();
            using var source = MediaSource.CreateFromUri(new Uri(file));
            var item = new MediaPlaybackItem(source);
            var props = item.GetDisplayProperties();
            props.Type = Windows.Media.MediaPlaybackType.Music;
            props.MusicProperties.Title = title;
            props.MusicProperties.Artist = "Local fixture";
            item.ApplyDisplayProperties(props);
            player.Source = item;

            bool webCall = false;
            var island = new IslandWindow((_, _) => webCall = true, _ =>
            {
                webCall = true;
                return Task.FromResult(new LyricsResponse());
            });
            island.SetStandalone(true);
            DesktopState? state = null;
            using var service = new SystemMediaService(s =>
            {
                state = s;
                if (s != null) island.UpdateState(s);
            });

            async Task Expect(string step, Func<DesktopState, bool> condition)
            {
                for (int attempt = 0; attempt < 60; attempt++)
                {
                    await Task.Delay(150);
                    if (state?.CurrentTrack?.Title == title && condition(state) && !webCall)
                    {
                        Console.WriteLine("PASS " + step);
                        return;
                    }
                }
                throw new Exception("Failed " + step);
            }

            service.Start();
            player.Play();
            await Expect("metadata and native controls", s => s.External && s.IsPlaying &&
                s.CurrentTrack?.Artist == "Local fixture" && s.CurrentTime > 0 &&
                ((TextBlock)island.FindName("ExpTitleText")).Text == title &&
                ((TextBlock)island.FindName("CompactSource")).Text == "Media");
            service.Command("togglePlay", null);
            await Expect("pause", s => !s.IsPlaying);
            service.Command("togglePlay", null);
            await Expect("resume", s => s.IsPlaying);
            service.Command("seek", 20.0);
            await Expect("seek and timeline", s => s.CurrentTime >= 20 &&
                Math.Abs(player.PlaybackSession.Position.TotalSeconds - s.CurrentTime) < 2);
        }
        finally { File.Delete(file); }
    }
}
