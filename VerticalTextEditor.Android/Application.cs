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
            return base.CustomizeAppBuilder(builder)
            .WithInterFont();
        }
    }
}
