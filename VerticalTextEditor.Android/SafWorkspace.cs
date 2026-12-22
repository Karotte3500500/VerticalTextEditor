using Android.Content;
using Android.Provider;
using Avalonia.Platform.Storage;
using VerticalTextEditor.Storage;
using Uri = Android.Net.Uri;
using Doc = Android.Provider.DocumentsContract.Document;

namespace VerticalTextEditor.Android;

internal sealed class SafWorkspace(ContentResolver resolver, IStorageFolder folder)
    : Workspace(folder.Path.OriginalString, folder.Name)
{
    private readonly Uri tree = Uri.Parse(folder.Path.OriginalString)!;
    private static IOException Failure() => new("ストレージで操作に失敗しました。権限を確認し、フォルダーを再選択してください。");

    private IEnumerable<(Entry Entry, string Id)> Query(string parent)
    {
        var uri = DocumentsContract.BuildChildDocumentsUriUsingTree(tree, parent);
        using var cursor = resolver.Query(uri!, [Doc.ColumnDisplayName!, Doc.ColumnMimeType!, Doc.ColumnDocumentId!],
            null, null, null) ?? throw Failure();
        while (cursor.MoveToNext())
        {
            var entry = new Entry(cursor.GetString(0)!, cursor.GetString(1) == Doc.MimeTypeDir);
            yield return (entry, cursor.GetString(2)!);
        }
    }

    private string Find(string path)
    {
        var id = DocumentsContract.GetTreeDocumentId(tree)!;
        if (path != "")
            foreach (var part in path.Split('/'))
                id = Query(id).SingleOrDefault(x => x.Entry.Name == part).Id ?? throw Failure();
        return id;
    }

    private Uri Document(string path) => DocumentsContract.BuildDocumentUriUsingTree(tree, Find(path)) ?? throw Failure();

    protected override IEnumerable<Entry> Children(string directory) => Query(Find(directory)).Select(row => row.Entry);

    protected override byte[] ReadBytes(string path)
    {
        using var input = resolver.OpenInputStream(Document(path)) ?? throw Failure();
        using var buffer = new MemoryStream();
        input.CopyTo(buffer);
        return buffer.ToArray();
    }

    protected override void WriteBytes(string path, byte[] bytes)
    {
        // A recovery copy exists before opening a provider that may truncate immediately.
        using (var output = resolver.OpenOutputStream(Document(path), "wt") ?? throw Failure())
            output.Write(bytes);
        if (!ReadBytes(path).AsSpan().SequenceEqual(bytes)) throw Failure();
    }

    protected override void CreateItem(string path, bool folder)
    {
        var mime = folder ? Doc.MimeTypeDir : path.EndsWith(".md", StringComparison.OrdinalIgnoreCase)
            ? "text/markdown" : "text/plain";
        if (DocumentsContract.CreateDocument(resolver, Document(Parent(path)), mime!, Leaf(path)) == null)
            throw Failure();
        _ = Find(path);
    }

    protected override void MoveItem(string path, string destination)
    {
        var result = Parent(path) == Parent(destination)
            ? DocumentsContract.RenameDocument(resolver, Document(path), Leaf(destination))
            : DocumentsContract.MoveDocument(resolver, Document(path), Document(Parent(path)), Document(Parent(destination)));
        if (result == null) throw Failure();
        _ = Find(destination);
    }

    protected override void DeleteItem(string path, bool folder)
    {
        if (!DocumentsContract.DeleteDocument(resolver, Document(path))) throw Failure();
    }
}
