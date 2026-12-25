using System.Text.Json;
using Avalonia.Controls;
using Avalonia.Platform.Storage;
using Avalonia.Threading;
using VerticalTextEditor.Storage;

namespace VerticalTextEditor.Views;

public partial class MainView : UserControl
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly SessionStore store = new(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VerticalTextEditor"));
    private readonly SemaphoreSlim operations = new(1, 1);
    private Workspace? workspace;
    private bool ready;
    private bool allowClose;
    private Action? restoreReaderWindow;
    public static Func<IStorageFolder, Workspace>? PlatformWorkspace { get; set; }
    public static Action<NativeWebView, Action>? NavigateAfterLayout { get; set; }
    public static WeakReference<MainView>? Current { get; private set; }

    public MainView()
    {
        InitializeComponent();
        Current = new(this);
        Web.NavigationStarted += (_, e) =>
        {
            if (!EditorNavigation.CanNavigate(e.Request, ready)) e.Cancel = true;
        };
        Web.NewWindowRequested += (_, e) => e.Handled = true;
        Web.WebMessageReceived += (_, e) =>
        {
            if (e.Body is { } body) Dispatcher.UIThread.Post(() => Receive(body));
        };
        Web.AdapterCreated += (_, _) =>
        {
            SetReaderFullscreen(false);
            ready = false;
            if (OperatingSystem.IsLinux() && Web.TryGetPlatformHandle() is Avalonia.Platform.IGtkWebViewPlatformHandle gtk)
                GtkTouchpad.Attach(gtk.WebKitWebView, this);
            if (NavigateAfterLayout is { } waitForLayout)
                waitForLayout(Web, LoadEditor);
            else
                LoadEditor();
        };
        Web.NavigationCompleted += async (_, e) =>
        {
            if (e.IsSuccess) await Invoke("window.startEditor?.()");
        };
        if (OperatingSystem.IsAndroid())
        {
            Loaded += async (_, _) =>
            {
                await Task.Delay(TimeSpan.FromSeconds(15));
                if (!ready) StartupError.IsVisible = true;
            };
        }
        AttachedToVisualTree += (_, _) =>
        {
            if (TopLevel.GetTopLevel(this) is Window window)
                window.Closing += (_, e) =>
                {
                    if (!ready || allowClose) return;
                    e.Cancel = true;
                    _ = Invoke("window.requestClose()");
                };
        };
    }

    public void Suspend() => _ = Invoke("window.suspendEditor?.()");

    private void SetReaderFullscreen(bool enabled)
    {
        if (!enabled)
        {
            var restore = restoreReaderWindow;
            restoreReaderWindow = null;
            restore?.Invoke();
            return;
        }
        if (restoreReaderWindow != null) return;
        var top = TopLevel.GetTopLevel(this);
        if (top is Window window)
        {
            var previous = window.WindowState;
            window.WindowState = WindowState.FullScreen;
            restoreReaderWindow = () => window.WindowState = previous;
        }
        else if (top != null && OperatingSystem.IsAndroid())
        {
            var insets = top.InsetsManager;
            var visible = insets?.IsSystemBarVisible;
            if (insets != null) insets.IsSystemBarVisible = false;
            top.BackRequested += ExitFullscreen;
            restoreReaderWindow = () =>
            {
                top.BackRequested -= ExitFullscreen;
                if (insets != null) insets.IsSystemBarVisible = visible ?? true;
            };
        }
    }

    private void ExitFullscreen(object? sender, Avalonia.Interactivity.RoutedEventArgs e)
    {
        e.Handled = true;
        SetReaderFullscreen(false);
        _ = Invoke("window.exitReaderFullscreen?.()");
    }

    private void LoadEditor()
    {
        using var stream = typeof(MainView).Assembly.GetManifestResourceStream("Editor.html")!;
        Web.NavigateToString(new StreamReader(stream).ReadToEnd(),
            EditorNavigation.BaseUri(OperatingSystem.IsAndroid()));
    }

    private async Task Invoke(string script)
    {
        try { await Web.InvokeScript(script + "; true"); }
        catch (Exception ex) { Console.Error.WriteLine(ex.Message); }
    }

    // All mutations, including recovery snapshots, run in message order.
    private async void Receive(string body)
    {
        await operations.WaitAsync();
        int id = 0;
        try
        {
            using var envelope = JsonDocument.Parse(body);
            var message = envelope.RootElement;
            id = message.GetProperty("id").GetInt32();
            string op = message.GetProperty("op").GetString()!;
            if (op == "quit" && TopLevel.GetTopLevel(this) is Window window)
            {
                allowClose = true;
                window.Close();
                return;
            }
            if (op == "fullscreen")
            {
                SetReaderFullscreen(message.GetProperty("value").GetBoolean());
                await Invoke($"window.respond({id},null)");
                return;
            }
            object? result = op switch
            {
                "init" => await Start(),
                "pick" => await SelectFolder(null),
                _ => await Task.Run(() => Execute(op, message))
            };
            await Invoke($"window.respond({id},{JsonSerializer.Serialize(result, Json)})");
        }
        catch (Exception ex)
        {
            await Invoke($"window.respond({id},null,{JsonSerializer.Serialize(ex.Message)})");
        }
        finally { operations.Release(); }
    }

    private async Task<object> Start()
    {
        ready = true;
        StartupError.IsVisible = false;
        bool linux = OperatingSystem.IsLinux() && !OperatingSystem.IsAndroid();
        bool mobile = OperatingSystem.IsAndroid() || OperatingSystem.IsIOS();
        string? settings = store.Get("settings");
        try
        {
            var recent = store.Get("recent");
            return new { linux, mobile, settings, root = string.IsNullOrEmpty(recent) ? null : await SelectFolder(recent) };
        }
        catch (Exception ex)
        {
            return new { linux, mobile, settings, error = "フォルダーを再選択してください。 " + ex.Message };
        }
    }

    private async Task<object?> SelectFolder(string? bookmark)
    {
        var provider = TopLevel.GetTopLevel(this)!.StorageProvider;
        using var folder = bookmark == null
            ? (await provider.OpenFolderPickerAsync(new() { Title = "原稿フォルダーを開く" })).FirstOrDefault()
            : await provider.OpenFolderBookmarkAsync(bookmark) ?? throw new IOException("アクセス権が失効しました。");
        if (folder == null) return null;
        var candidate = PlatformWorkspace?.Invoke(folder) ??
            new LocalWorkspace(folder.TryGetLocalPath() ?? throw new IOException("ローカルフォルダーを選択してください。"));
        string? token = bookmark;
        string? warning = null;
        if (token == null && folder.CanBookmark)
        {
            try { token = await folder.SaveBookmarkAsync(); }
            catch (Exception) { warning = "権限を保持できません。次回はフォルダーを再選択してください。"; }
        }
        var result = await Task.Run(() =>
        {
            var items = candidate.List("");
            var drafts = store.Drafts(candidate).ToArray();
            store.Set("recent", token ?? "");
            return new { candidate.Name, items, drafts, warning };
        });
        workspace = candidate;
        return result;
    }

    private object? Execute(string op, JsonElement message)
    {
        if (op == "settings")
        {
            store.Set("settings", message.GetProperty("value").GetRawText());
            return null;
        }
        var root = workspace ?? throw new IOException("原稿フォルダーを選択してください。");
        string path = message.GetProperty("path").GetString()!;
        Manuscript FileData() => message.GetProperty("file").Deserialize<Manuscript>(Json)!;
        switch (op)
        {
            case "list": return root.List(path);
            case "read": return root.Read(path);
            case "create": root.Create(path, message.GetProperty("folder").GetBoolean()); break;
            case "move": root.Move(path, message.GetProperty("to").GetString()!); break;
            case "delete": root.Delete(path); break;
            case "save": store.Save(root, path, FileData()); break;
            case "backup": store.Backup(root, path, FileData()); break;
            case "discard": store.Discard(root, path); break;
            case "recover": return store.Recover(root, path).File;
            default: throw new InvalidOperationException("不明な操作です。");
        }
        return null;
    }
}
