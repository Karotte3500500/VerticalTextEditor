using System.Text;
using VerticalTextEditor.Storage;

var (mode, dir) = (args[0], Path.GetFullPath(args[1]));
var project = Directory.CreateDirectory(Path.Combine(dir, "作品")).FullName;
var root = new LocalWorkspace(project);
var store = new SessionStore(Path.Combine(dir, "session"));
const string settings = """{"theme":"dark","chars":30,"vertical":false,"pageFormat":"a6"}""";
const string original = "｜空《そら》――……\n\n［＃不明］<script>bad()</script>\n";

static void Check(bool condition)
{
    if (!condition) throw new InvalidDataException("Incompatible " + Environment.CommandLine);
}

if (mode == "seed")
{
    store.Set("settings", settings);
    store.Set("recent", project);
    root.Create("章", true);
}
Check(store.Get("settings") == settings && store.Get("recent") == project);
foreach (bool bom in new[] { false, true })
foreach (string eol in new[] { "\n", "\r\n" })
{
    var path = $"章/{bom}-{eol.Length}.txt";
    var file = new Manuscript(original, bom, eol);
    var draft = file with { Text = original + "続き\n" };
    var full = Path.Combine(project, path);
    byte[] Bytes(string text) => Encoding.UTF8.GetBytes((bom ? "\uFEFF" : "") + text.Replace("\n", eol));
    if (mode == "seed")
    {
        File.WriteAllBytes(full, Bytes(original));
        store.Backup(root, path, draft);
    }
    if (mode == "verify")
    {
        Check(!store.Drafts(root).Any());
        Check(root.Read(path) == draft);
        Check(File.ReadAllBytes(full).SequenceEqual(Bytes(draft.Text)));
        continue;
    }
    Check(root.Read(path) == file);
    Check(store.Drafts(root).Contains(path));
    var recovery = store.Recover(root, path);
    Check(recovery == new Draft(path, draft));
    Check(File.ReadAllBytes(full).SequenceEqual(Bytes(original)));
    if (mode == "save") store.Save(root, path, recovery.File);
}
Console.WriteLine($"Compatibility {mode} passed");
