using System.Text;
using System.Text.Json;
using VerticalTextEditor.Bridge;
using VerticalTextEditor.Sessions;
using VerticalTextEditor.Storage;

internal sealed class BridgeTests(EditorSession session, string directory) : IEditorHost
{
    private readonly List<JsonElement> replies = [];
    private readonly TaskCompletionSource picker = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private bool ready, fullscreen, closed;

    public void Ready() => ready = true;
    public void Fullscreen(bool enabled) => fullscreen = enabled;
    public bool TryClose() => closed = true;
    public async Task<WorkspaceInfo?> SelectFolder(string? bookmark)
    {
        if (bookmark == "expired") throw new IOException("権限失効");
        if (bookmark == null) await picker.Task;
        return await session.Open(new LocalWorkspace(directory), "bookmark", null);
    }

    public Task Respond(string script)
    {
        const string prefix = "window.respond(";
        Check(script.StartsWith(prefix) && script.EndsWith(')'), "response format");
        replies.Add(JsonSerializer.Deserialize<JsonElement>("[" + script[prefix.Length..^1] + "]"));
        return Task.CompletedTask;
    }

    private static void Check(bool ok, string label)
    {
        if (!ok) throw new Exception("Bridge: " + label);
    }

    public static async Task Run(string dir)
    {
        var work = Directory.CreateDirectory(Path.Combine(dir, "通信")).FullName;
        var store = new SessionStore(Path.Combine(dir, "通信設定"));
        var session = new EditorSession(store);
        var host = new BridgeTests(session, work);
        var bridge = new EditorBridge(session, host);
        var replies = host.replies;
        var file = new { text = "雪\n</script>\n", bom = true, newline = "\r\n" };
        const string path = "原稿.txt";
        Task Send(object message) => bridge.Receive(JsonSerializer.Serialize(message));

        await Send(new { id = 1, op = "init" });
        Check(host.ready && replies[0][1].GetProperty("root").ValueKind == JsonValueKind.Null, "startup");
        var pick = Send(new { id = 2, op = "pick" });
        var create = Send(new { id = 3, op = "create", path, folder = false });
        var backup = Send(new { id = 4, op = "backup", path, file });
        Check(replies.Count == 1 && !File.Exists(Path.Combine(work, path)), "picker gates writes");
        host.picker.SetResult();
        await Task.WhenAll(pick, create, backup);
        Check(replies[1][1].GetProperty("name").GetString() == "通信", "workspace response");
        Check(File.ReadAllBytes(Path.Combine(work, path)).Length == 0, "backup is separate");
        await Send(new { id = 5, op = "recover", path });
        Check(replies[4][1].GetProperty("text").GetString() == file.text, "escaped response");
        await Send(new { id = 6, op = "save", path, file });
        Check(File.ReadAllBytes(Path.Combine(work, path)).SequenceEqual(
            Encoding.UTF8.GetBytes("\uFEFF雪\r\n</script>\r\n")), "save bytes");
        await Send(new { id = 7, op = "read", path = "../outside.txt" });
        Check(replies[6][1].ValueKind == JsonValueKind.Null &&
            replies[6][2].GetString() == "名前またはパスが不正です。", "error reply");
        await Send(new { id = 8, op = "settings", value = new { chars = 30 } });
        await Send(new { id = 9, op = "init" });
        Check(replies[8][1].GetProperty("settings").GetString() == """{"chars":30}""", "settings wire format");
        Check(replies[8][1].GetProperty("root").GetProperty("drafts").GetArrayLength() == 0, "successful save clears draft");
        await Send(new { id = 10, op = "fullscreen", value = true });
        Check(host.fullscreen && replies[9][1].ValueKind == JsonValueKind.Null, "fullscreen");
        await Send(new { id = 11, op = "move", path, to = "次.md" });
        await Send(new { id = 12, op = "list", path = "" });
        Check(replies[11][1][0].GetProperty("name").GetString() == "次.md", "move");
        await Send(new { id = 13, op = "delete", path = "次.md" });
        await Send(new { id = 14, op = "save", path, file });
        Check(replies[13].GetArrayLength() == 3 && store.Drafts(session.Root).Single() == path, "failed save");
        await Send(new { id = 15, op = "discard", path });
        Check(!store.Drafts(session.Root).Any(), "discard");
        store.Set("recent", "expired");
        await Send(new { id = 16, op = "init" });
        Check(replies[15][1].GetProperty("error").GetString() == "フォルダーを再選択してください。 権限失効", "expired bookmark");
        await Send(new { id = 17, op = "quit" });
        Check(host.closed && replies.Select(x => x[0].GetInt32()).SequenceEqual(Enumerable.Range(1, 16)), "ordered responses");
        Console.WriteLine("Bridge tests passed");
    }
}
