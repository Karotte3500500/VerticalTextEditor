using System.Runtime.InteropServices;
using Avalonia.Threading;

namespace VerticalTextEditor.Views;

public partial class MainView
{
    // GTK 3 delivers touchpad pinches directly to WebKit's zoom gesture.
    // Consume them on GtkWidget::event before WebKit scales the whole page.
    private static class GtkTouchpad
    {
        private const int TouchpadPinch = 42; // GDK_TOUCHPAD_PINCH

        // Prefix of GdkEventTouchpadPinch through the cumulative scale.
        [StructLayout(LayoutKind.Sequential)]
        private struct Pinch
        {
            public int Type;
            public nint Window;
            public byte SendEvent, Phase, Fingers;
            public uint Time;
            public double X, Y, Dx, Dy, AngleDelta, Scale;
        }

        private delegate int WidgetEvent(nint widget, nint evt, nint data);
        private delegate void ClosureNotify(nint data, nint closure);
        private static readonly WidgetEvent OnEvent = HandleEvent;
        private static readonly ClosureNotify Release = (data, _) => GCHandle.FromIntPtr(data).Free();

        [DllImport("libgobject-2.0.so.0")]
        private static extern nuint g_signal_connect_data(nint instance, string signal, WidgetEvent handler,
            nint data, ClosureNotify destroy, int flags);

        [DllImport("libgtk-3.so.0")]
        private static extern int gtk_widget_get_allocated_width(nint widget);

        public static void Attach(nint widget, MainView view)
        {
            var handle = GCHandle.Alloc(view, GCHandleType.Weak);
            g_signal_connect_data(widget, "event", OnEvent, GCHandle.ToIntPtr(handle), Release, 0);
        }

        private static int HandleEvent(nint widget, nint evt, nint data)
        {
            if (Marshal.ReadInt32(evt) != TouchpadPinch) return 0;
            var pinch = Marshal.PtrToStructure<Pinch>(evt);
            if (pinch.Fingers != 2 || GCHandle.FromIntPtr(data).Target is not MainView view) return 0;

            // GTK and CSS pixels can differ with desktop font scaling.
            var width = gtk_widget_get_allocated_width(widget);
            var script = FormattableString.Invariant(
                $"window.touchpadPinch?.({pinch.Phase},{pinch.Scale},{pinch.X},{pinch.Y},{width})");
            Dispatcher.UIThread.Post(() => _ = view.Invoke(script));
            return 1;
        }
    }
}
