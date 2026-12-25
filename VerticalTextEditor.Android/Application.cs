using Android.App;
using Android.Runtime;
using Avalonia;
using Avalonia.Android;

namespace VerticalTextEditor.Android
{
    [Application]
    public class Application : AvaloniaAndroidApplication<App>
    {
        protected Application(nint javaReference, JniHandleOwnership transfer) : base(javaReference, transfer)
        {
        }

        protected override AppBuilder CustomizeAppBuilder(AppBuilder builder)
        {
            Views.MainView.PlatformWorkspace = folder => new SafWorkspace(ContentResolver!, folder);
            Views.MainView.NavigateAfterLayout = (web, navigate) =>
            {
                if (web.TryGetPlatformHandle() is not Avalonia.Platform.IAndroidWebViewPlatformHandle handle ||
                    Java.Lang.Object.GetObject<global::Android.Webkit.WebView>(
                        handle.WebKitWebView, JniHandleOwnership.DoNotTransfer) is not { } view)
                {
                    navigate();
                    return;
                }

                // The editor handles pinch gestures within the manuscript.
                view.Settings.SetSupportZoom(false);

                // Loading at the initial 1x1 size can leave WebView zoomed to 4x after layout.
                void OnLayout(object? sender, EventArgs args)
                {
                    if (view.Width <= 1 || view.Height <= 1) return;
                    Detach(null, EventArgs.Empty);
                    navigate();
                }

                void Detach(object? sender, EventArgs args)
                {
                    view.LayoutChange -= OnLayout;
                    web.AdapterDestroyed -= Detach;
                }

                web.AdapterDestroyed += Detach;
                view.LayoutChange += OnLayout;
                OnLayout(null, EventArgs.Empty);
            };
            return base.CustomizeAppBuilder(builder)
            .WithInterFont();
        }
    }
}
