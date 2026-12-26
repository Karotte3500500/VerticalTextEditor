using System.Text.Json;
using VerticalTextEditor.Sessions;
using VerticalTextEditor.Storage;

namespace VerticalTextEditor.Bridge;

internal interface IEditorHost
{
    void Ready();
    Task<WorkspaceInfo?> SelectFolder(string? bookmark);
    void Fullscreen(bool enabled);
    bool TryClose();
    Task Respond(string script);
}

internal sealed class EditorBridge(EditorSession session, IEditorHost host)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly SemaphoreSlim operations = new(1, 1);

    // The WebView posts on the UI thread. Hold the gate through the response,
    // including when a folder picker or a background write yields.
    public async Task Receive(string body)
    {
        await operations.WaitAsync();
        int id = 0;
        try
        {
            using var envelope = JsonDocument.Parse(body);
            var message = envelope.RootElement;
            id = message.GetProperty("id").GetInt32();
            string op = message.GetProperty("op").GetString()!;
            if (op == "quit" && host.TryClose()) return;

            object? result = op switch
            {
                "init" => await Start(),
                "pick" => await host.SelectFolder(null),
                "fullscreen" => Fullscreen(message.GetProperty("value").GetBoolean()),
                _ => await Task.Run(() => Execute(op, message))
            };
            await host.Respond($"window.respond({id},{JsonSerializer.Serialize(result, Json)})");
        }
        catch (Exception ex)
        {
            await host.Respond($"window.respond({id},null,{JsonSerializer.Serialize(ex.Message)})");
        }
        finally { operations.Release(); }
    }

    private object? Fullscreen(bool enabled)
    {
        host.Fullscreen(enabled);
        return null;
    }

    private async Task<object> Start()
    {
        host.Ready();
        bool linux = OperatingSystem.IsLinux() && !OperatingSystem.IsAndroid();
        bool mobile = OperatingSystem.IsAndroid() || OperatingSystem.IsIOS();
        var settings = session.Settings;
        try
        {
            var recent = session.Recent;
            return new { linux, mobile, settings, root = string.IsNullOrEmpty(recent) ? null : await host.SelectFolder(recent) };
        }
        catch (Exception ex)
        {
            return new { linux, mobile, settings, error = "フォルダーを再選択してください。 " + ex.Message };
        }
    }

    private object? Execute(string op, JsonElement message)
    {
        if (op == "settings")
        {
            session.SaveSettings(message.GetProperty("value").GetRawText());
            return null;
        }
        var root = session.Root;
        string path = message.GetProperty("path").GetString()!;
        Manuscript FileData() => message.GetProperty("file").Deserialize<Manuscript>(Json)!;
        switch (op)
        {
            case "list": return root.List(path);
            case "read": return root.Read(path);
            case "create": root.Create(path, message.GetProperty("folder").GetBoolean()); break;
            case "move": root.Move(path, message.GetProperty("to").GetString()!); break;
            case "delete": root.Delete(path); break;
            case "save": session.Save(path, FileData()); break;
            case "backup": session.Backup(path, FileData()); break;
            case "discard": session.Discard(path); break;
            case "recover": return session.Recover(path);
            default: throw new InvalidOperationException("不明な操作です。");
        }
        return null;
    }
}
