using Android.App;
using Android.Content.PM;
using Android.OS;
using Android.Views;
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
    protected override void OnCreate(Bundle? savedInstanceState)
    {
        base.OnCreate(savedInstanceState);

        // Keep the WebView's text selection when Avalonia requests focus after a touch.
        var content = FindViewById<ViewGroup>(global::Android.Resource.Id.Content);
        if (content?.GetChildAt(0) is AvaloniaView host)
            host.DescendantFocusability = DescendantFocusability.AfterDescendants;
    }

    protected override void OnPause()
    {
        if (Views.MainView.Current?.TryGetTarget(out var view) == true) view.Suspend();
        base.OnPause();
    }
}
