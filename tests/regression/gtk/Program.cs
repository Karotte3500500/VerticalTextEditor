// GTK 3 native WebView integration test for Linux x64.
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.ApplicationLifetimes;
using Avalonia.Platform;
using Avalonia.Threading;
using VerticalTextEditor.Views;
using System.Runtime.InteropServices;

internal static class GtkTests
{
    const string Gdk = "libgdk-3.so.0";
    const string Gtk = "libgtk-3.so.0";
    [DllImport(Gdk)] static extern nint gdk_event_new(int type);
    [DllImport(Gdk)] static extern void gdk_event_free(nint e);
    [DllImport(Gdk)] static extern void gdk_event_set_device(nint e, nint device);
    [DllImport(Gdk)] static extern nint gdk_display_get_default();
    [DllImport(Gdk)] static extern nint gdk_display_get_default_seat(nint display);
    [DllImport(Gdk)] static extern nint gdk_seat_get_pointer(nint seat);
    [DllImport(Gtk)] static extern nint gtk_widget_get_window(nint widget);
    [DllImport(Gtk)] static extern void gtk_main_do_event(nint e);
    [DllImport("libgobject-2.0.so.0")] static extern nint g_object_ref(nint obj);
    delegate int Callback(nint data);
    [DllImport("libglib-2.0.so.0")] static extern uint g_timeout_add(uint ms, Callback callback, nint data);
    static int step;
    static double x, y, factor;
    // Keep the callback rooted until GLib releases its timer.
    static readonly Callback cb = Send;

    // Exercise GTK's native event path on x64. The phase and cumulative scale
    // use the GTK 3 GdkEventTouchpadPinch ABI, not a DOM gesture.
    static int Send(nint web)
    {
        var e = gdk_event_new(42);
        Marshal.WriteIntPtr(e, 8, g_object_ref(gtk_widget_get_window(web)));
        Marshal.WriteByte(e, 17, (byte)(step == 0 ? 0 : step == 6 ? 2 : 1));
        Marshal.WriteByte(e, 18, 2);
        Marshal.WriteInt32(e, 20, Environment.TickCount);
        double scale = 1 + (factor - 1) * Math.Min(step, 5) / 5;
        Marshal.Copy(new double[] { x, y, 0, 0, 0, scale, x, y }, 0, e + 24, 8);
        gdk_event_set_device(e, gdk_seat_get_pointer(gdk_display_get_default_seat(gdk_display_get_default())));
        gtk_main_do_event(e);
        gdk_event_free(e);
        return ++step <= 6 ? 1 : 0;
    }

    static bool completed;
    static async void Run()
    {
        try
        {
            await CheckEditor();
            // Exercise requestClose / quit and let the native view detach before
            // the process exits. A hung close is a failure (run.sh timeout).
            if (Application.Current?.ApplicationLifetime is not IClassicDesktopStyleApplicationLifetime
                { MainWindow: { } window })
                throw new InvalidOperationException("Missing desktop window");
            window.Close();
            completed = true;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            Environment.Exit(1);
        }
    }

    static async Task CheckEditor()
    {
        MainView? view = null;
        while (MainView.Current?.TryGetTarget(out view) != true) await Task.Delay(100);
        var web = view!.FindControl<NativeWebView>("Web")!;
        async Task Wait(string condition)
        {
            for (int i = 0; i < 300; i++)
            {
                if (await web.InvokeScript($"Boolean({condition})") == "true") return;
                await Task.Delay(100);
            }
            throw new TimeoutException(condition);
        }
        await Wait("document.querySelector('#tree [title=\"test.txt\"]')");
        var widget = ((IGtkWebViewPlatformHandle)web.TryGetPlatformHandle()!).WebKitWebView;
        await web.InvokeScript("document.querySelector('#tree button').click(); true");
        await Wait("document.querySelector('.ProseMirror ruby')");
        async Task Pinch(double px, double py, double scale, int percent)
        {
            step = 0;
            x = px;
            y = py;
            factor = scale;
            g_timeout_add(60, cb, widget);
            await Task.Delay(800);
            await Wait($"document.querySelector('#zoomReset').innerText === '{percent}%' && visualViewport.scale === 1 && visualViewport.width === innerWidth");
            Console.WriteLine($"GTK pinch {percent}%");
        }
        await Pinch(650, 350, 2, 200);
        await Pinch(50, 20, 1.5, 200);
        await web.InvokeScript("document.getElementById('mode').click(); true");
        await Wait("document.querySelector('#pageNo').textContent === '1 / 3'");
        await Pinch(650, 350, 1.6, 160);
        await Pinch(650, 350, 0.5, 80);
        await Wait("document.querySelector('#pageNo').textContent === '1 / 3'");
        // Go back to editing. Exercise the real WebKit message adapter, not a mock.
        await web.InvokeScript("document.getElementById('mode').click(); true");
        await Wait("document.activeElement.classList.contains('ProseMirror')");
        await web.InvokeScript("document.execCommand('insertText', false, '先頭'); true");
        await Wait("document.getElementById('status').textContent === '未保存'");
        await web.InvokeScript("document.getElementById('save').click(); true");
        await Wait("document.getElementById('status').textContent === '保存済み'");
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (RuntimeInformation.ProcessArchitecture != Architecture.X64 || !OperatingSystem.IsLinux())
            throw new PlatformNotSupportedException();
        // Never run an editing test against the desktop user's persisted bookmark.
        var data = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var parent = Directory.GetParent(data)?.FullName;
        if (parent == null || Directory.GetParent(parent)?.FullName != Path.GetFullPath("artifacts/regression") ||
            !Path.GetFileName(parent).StartsWith("gtk.", StringComparison.Ordinal) ||
            System.Text.Json.JsonSerializer.Deserialize<string>(
                File.ReadAllText(Path.Combine(data, "VerticalTextEditor", "recent.json"))) != Path.Combine(parent, "work"))
            throw new InvalidOperationException("Use tests/regression/gtk/run.sh for isolated storage.");
        Dispatcher.UIThread.Post(Run);
        var result = AppBuilder.Configure<VerticalTextEditor.App>().UsePlatformDetect().WithInterFont()
            .StartWithClassicDesktopLifetime(args);
        return completed ? result : 1;
    }
}
