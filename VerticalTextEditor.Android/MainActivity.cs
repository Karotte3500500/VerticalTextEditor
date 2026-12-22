using Android.App;
using Android.Content.PM;
using Avalonia;
using Avalonia.Android;

namespace VerticalTextEditor.Android;

[Activity(
    Label = "綴り",
    WindowSoftInputMode = global::Android.Views.SoftInput.AdjustResize,
    Theme = "@style/MyTheme.NoActionBar",
    Icon = "@drawable/icon",
    MainLauncher = true,
    ConfigurationChanges = ConfigChanges.Orientation | ConfigChanges.ScreenSize | ConfigChanges.UiMode)]
public class MainActivity : AvaloniaMainActivity
{
    protected override void OnPause()
    {
        if (Views.MainView.Current?.TryGetTarget(out var view) == true) view.Suspend();
        base.OnPause();
    }
}
