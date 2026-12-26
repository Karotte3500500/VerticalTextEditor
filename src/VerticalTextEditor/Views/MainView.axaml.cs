using VerticalTextEditor.Bridge;
using VerticalTextEditor.Sessions;
using Avalonia.Controls;
using Avalonia.Platform.Storage;
using Avalonia.Threading;
using VerticalTextEditor.Storage;

namespace VerticalTextEditor.Views;

public partial class MainView : UserControl, IEditorHost
{
    private readonly EditorSession session = new(new SessionStore(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VerticalTextEditor")));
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
        var bridge = new EditorBridge(session, this);
        Web.WebMessageReceived += (_, e) =>
        {
            if (e.Body is { } body) Dispatcher.UIThread.Post(() => { _ = bridge.Receive(body); });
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

    void IEditorHost.Ready()
    {
        ready = true;
        StartupError.IsVisible = false;
    }

    void IEditorHost.Fullscreen(bool enabled) => SetReaderFullscreen(enabled);

    Task IEditorHost.Respond(string script) => Invoke(script);

    bool IEditorHost.TryClose()
    {
        if (TopLevel.GetTopLevel(this) is not Window window) return false;
        allowClose = true;
        window.Close();
        return true;
    }

    async Task<WorkspaceInfo?> IEditorHost.SelectFolder(string? bookmark)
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
        return await session.Open(candidate, token, warning);
    }
}
