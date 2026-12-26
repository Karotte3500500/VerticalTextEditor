using System.Text;

namespace VerticalTextEditor.Storage;

public record Entry(string Name, bool Folder, bool Hidden = false);
public record Manuscript(string Text, bool Bom, string Newline)
{
    private static readonly UTF8Encoding Utf8 = new(false, true);

    public static Manuscript Decode(byte[] bytes)
    {
        bool bom = bytes.AsSpan().StartsWith(Encoding.UTF8.Preamble);
        string raw = Utf8.GetString(bytes.AsSpan(bom ? 3 : 0));
        if (raw.Contains('\0')) throw new IOException("テキスト以外のデータが含まれています。");
        return new(raw.Replace("\r\n", "\n"), bom, raw.Contains("\r\n") ? "\r\n" : "\n");
    }

    public byte[] Encode()
    {
        string body = Newline == "\r\n" ? Text.Replace("\n", "\r\n") : Text;
        return Utf8.GetBytes(Bom ? "\uFEFF" + body : body);
    }
}

// Paths sent across the bridge are relative, slash-separated display names.
public abstract class Workspace(string id, string name)
{
    public string Id { get; } = id;
    public string Name { get; } = name;
    protected abstract IEnumerable<Entry> Children(string directory);
    protected abstract byte[] ReadBytes(string path);
    protected abstract void WriteBytes(string path, byte[] bytes);
    protected abstract void CreateItem(string path, bool folder);
    protected abstract void MoveItem(string path, string destination);
    protected abstract void DeleteItem(string path, bool folder);

    public static bool Supported(string name) =>
        name.EndsWith(".txt", StringComparison.OrdinalIgnoreCase) ||
        name.EndsWith(".md", StringComparison.OrdinalIgnoreCase);

    public static string Parent(string path) => path.LastIndexOf('/') is int i && i >= 0 ? path[..i] : "";
    public static string Leaf(string path) => path[(path.LastIndexOf('/') + 1)..];
    public static string Join(string directory, string name) => directory == "" ? name : directory + "/" + name;

    private static bool Valid(string name) => !string.IsNullOrWhiteSpace(name) && !name.StartsWith('.') &&
        !name.EndsWith('.') && !name.EndsWith(' ') && !name.Any(char.IsControl) &&
        name.IndexOfAny(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) < 0;

    private static void Validate(string path)
    {
        if (!path.Split('/').All(Valid)) throw new IOException("名前またはパスが不正です。");
    }

    private static bool Visible(Entry e) => !e.Hidden && Valid(e.Name) && (e.Folder || Supported(e.Name));

    public Entry[] List(string directory)
    {
        if (directory != "") Validate(directory);
        return Children(directory).Where(Visible).OrderByDescending(x => x.Folder)
            .ThenBy(x => x.Name, StringComparer.Ordinal).ToArray();
    }

    private void Available(string path, bool folder)
    {
        Validate(path);
        if (!folder && !Supported(path)) throw new IOException("拡張子は .txt または .md を指定してください。");
        if (Children(Parent(path)).Any(i => string.Equals(i.Name, Leaf(path), StringComparison.OrdinalIgnoreCase)))
            throw new IOException("同じ名前が既に使われています。");
    }

    private Entry Existing(string path)
    {
        Validate(path);
        return List(Parent(path)).SingleOrDefault(x => x.Name == Leaf(path))
            ?? throw new IOException("対象が見つかりません。フォルダーを開き直してください。");
    }

    public Manuscript Read(string path)
    {
        Validate(path);
        if (!Supported(path)) throw new IOException("未対応のファイルです。");
        return Manuscript.Decode(ReadBytes(path));
    }

    public void Write(string path, Manuscript file)
    {
        if (Existing(path).Folder) throw new IOException("ファイルではありません。");
        WriteBytes(path, file.Encode());
    }

    public void Create(string path, bool folder)
    {
        Available(path, folder);
        CreateItem(path, folder);
    }

    public void Move(string path, string destination)
    {
        var item = Existing(path);
        if (destination.StartsWith(path + "/", StringComparison.OrdinalIgnoreCase))
            throw new IOException("自分自身の中には移動できません。");
        if (Parent(path) != Parent(destination) && Leaf(path) != Leaf(destination))
            throw new IOException("移動と改名は別々に行ってください。");
        Available(destination, item.Folder);
        MoveItem(path, destination);
    }

    private void CheckTree(string directory)
    {
        foreach (var item in Children(directory))
        {
            if (!Visible(item)) throw new IOException("非表示または未対応の項目が含まれるため削除できません。");
            if (item.Folder) CheckTree(Join(directory, item.Name));
        }
    }

    public void Delete(string path)
    {
        bool folder = Existing(path).Folder;
        if (folder) CheckTree(path);
        DeleteItem(path, folder);
    }
}
