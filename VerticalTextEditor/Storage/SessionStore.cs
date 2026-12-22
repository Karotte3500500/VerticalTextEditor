using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace VerticalTextEditor.Storage;

public record Draft(string Path, Manuscript File);

public sealed class SessionStore(string directory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static string Key(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    private string DraftDirectory(Workspace workspace) => Path.Combine(directory, Key(workspace.Id));
    private string DraftPath(Workspace workspace, string path) => Path.Combine(DraftDirectory(workspace), Key(path) + ".json");

    private static void Store<T>(string path, T data)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        LocalWorkspace.AtomicWrite(path, JsonSerializer.SerializeToUtf8Bytes(data, Json));
    }

    public void Set(string key, string value) => Store(Path.Combine(directory, key + ".json"), value);

    public string? Get(string key)
    {
        var path = Path.Combine(directory, key + ".json");
        return File.Exists(path) ? JsonSerializer.Deserialize<string>(File.ReadAllBytes(path)) : null;
    }

    public IEnumerable<string> Drafts(Workspace workspace)
    {
        string folder = DraftDirectory(workspace);
        if (!Directory.Exists(folder)) yield break;
        foreach (string file in Directory.EnumerateFiles(folder, "*.json"))
            yield return JsonSerializer.Deserialize<Draft>(File.ReadAllBytes(file), Json)!.Path;
    }

    public Draft Recover(Workspace workspace, string path) =>
        JsonSerializer.Deserialize<Draft>(File.ReadAllBytes(DraftPath(workspace, path)), Json)!;

    public void Backup(Workspace workspace, string path, Manuscript file) =>
        Store(DraftPath(workspace, path), new Draft(path, file));

    public void Discard(Workspace workspace, string path) => File.Delete(DraftPath(workspace, path));

    public void Save(Workspace workspace, string path, Manuscript file)
    {
        Backup(workspace, path, file);
        workspace.Write(path, file);
        Discard(workspace, path);
    }
}
