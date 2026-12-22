namespace VerticalTextEditor.Storage;

public sealed class LocalWorkspace(string root) : Workspace(Path.GetFullPath(root), new DirectoryInfo(root).Name)
{
    private string Resolve(string relative, bool create = false)
    {
        string full = Id;
        if (relative.Length == 0) return full;
        var parts = relative.Split('/');
        for (int i = 0; i < parts.Length; i++)
        {
            full = Path.Combine(full, parts[i]);
            if (create && i == parts.Length - 1) break;
            if ((File.GetAttributes(full) & (FileAttributes.Hidden | FileAttributes.ReparsePoint)) != 0)
                throw new IOException("リンクや隠しファイルは開けません。");
        }
        return full;
    }

    protected override IEnumerable<Entry> Children(string directory) =>
        new DirectoryInfo(Resolve(directory)).EnumerateFileSystemInfos().Select(i =>
            new Entry(i.Name, i is DirectoryInfo, (i.Attributes & (FileAttributes.Hidden | FileAttributes.ReparsePoint)) != 0));

    protected override byte[] ReadBytes(string path) => File.ReadAllBytes(Resolve(path));

    protected override void WriteBytes(string path, byte[] bytes)
    {
        string target = Resolve(path);
        using (File.Open(target, FileMode.Open, FileAccess.Write, FileShare.Read)) { }
        AtomicWrite(target, bytes);
    }

    public static void AtomicWrite(string path, byte[] bytes)
    {
        var temp = Path.Combine(Path.GetDirectoryName(path)!, "." + Guid.NewGuid() + ".tmp");
        try
        {
            using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                if (!OperatingSystem.IsWindows())
                    File.SetUnixFileMode(temp, File.Exists(path) ? File.GetUnixFileMode(path) :
                        UnixFileMode.UserRead | UnixFileMode.UserWrite);
                stream.Write(bytes);
                stream.Flush(true);
            }
            File.Move(temp, path, true);
        }
        finally { File.Delete(temp); }
    }

    protected override void CreateItem(string path, bool folder)
    {
        string target = Resolve(path, true);
        if (folder) Directory.CreateDirectory(target);
        else File.Open(target, FileMode.CreateNew, FileAccess.Write).Dispose();
    }

    protected override void MoveItem(string path, string destination)
    {
        string source = Resolve(path), target = Resolve(destination, true);
        if (Directory.Exists(source)) Directory.Move(source, target);
        else File.Move(source, target);
    }

    protected override void DeleteItem(string path, bool folder)
    {
        if (folder) Directory.Delete(Resolve(path), true);
        else File.Delete(Resolve(path));
    }
}
