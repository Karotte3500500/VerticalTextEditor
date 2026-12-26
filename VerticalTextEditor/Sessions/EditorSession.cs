using VerticalTextEditor.Storage;

namespace VerticalTextEditor.Sessions;

internal sealed record WorkspaceInfo(string Name, Entry[] Items, string[] Drafts, string? Warning);

internal sealed class EditorSession(SessionStore store)
{
    private Workspace? workspace;
    public Workspace Root => workspace ?? throw new IOException("原稿フォルダーを選択してください。");

    public string? Settings => store.Get("settings");
    public string? Recent => store.Get("recent");
    public void SaveSettings(string json) => store.Set("settings", json);

    // Do not lose the active folder if listing or persisting its replacement fails.
    public async Task<WorkspaceInfo> Open(Workspace candidate, string? bookmark, string? warning)
    {
        var info = await Task.Run(() =>
        {
            var items = candidate.List("");
            var drafts = store.Drafts(candidate).ToArray();
            store.Set("recent", bookmark ?? "");
            return new WorkspaceInfo(candidate.Name, items, drafts, warning);
        });
        workspace = candidate;
        return info;
    }

    public void Save(string path, Manuscript file) => store.Save(Root, path, file);
    public void Backup(string path, Manuscript file) => store.Backup(Root, path, file);
    public void Discard(string path) => store.Discard(Root, path);
    public Manuscript Recover(string path) => store.Recover(Root, path).File;
}
