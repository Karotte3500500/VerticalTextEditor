using System.Text;
using VerticalTextEditor.Storage;
using VerticalTextEditor.Views;

static void Check(bool ok, string message)
{
    if (!ok) throw new Exception(message);
}

static void MustFail(Action action)
{
    try { action(); }
    catch (IOException) { return; }
    catch (UnauthorizedAccessException) { return; }
    throw new Exception("Unexpected success");
}

// Match the Android adapter's default when NavigateToString has no base URI.
var localhost = new Uri("http://localhost/");
var initial = EditorNavigation.BaseUri(android: true) ?? localhost;
Check(EditorNavigation.CanNavigate(initial, false), "Android editor startup");
Check(!EditorNavigation.CanNavigate(initial, true), "no reload after initialization");
Check(!EditorNavigation.CanNavigate(localhost, false), "no localhost navigation");
Check(!EditorNavigation.CanNavigate(new Uri("https://example.org/"), false), "no remote navigation");
Check(EditorNavigation.BaseUri(android: false) == null, "preserve desktop default");

string dir = Directory.CreateTempSubdirectory("tsuzuri-test-").FullName;
try
{
    string root = Directory.CreateDirectory(Path.Combine(dir, "作品")).FullName;
    var ws = new LocalWorkspace(root);
    var store = new SessionStore(Path.Combine(dir, "設定"));
    Directory.CreateDirectory(Path.Combine(root, ".git"));
    ws.Create("章", true);
    ws.Create("章/一.txt", false);
    ws.Create("人物.md", false);
    Check(ws.List("").Select(x => x.Name).SequenceEqual(["章","人物.md"]), "real tree");
    Check(ws.List("章").Single().Name == "一.txt", "nested listing");
    MustFail(() => ws.Create("章/一.txt", false));
    MustFail(() => ws.Create("実行.js", false));
    MustFail(() => ws.Read("../外.txt"));
    MustFail(() => ws.Delete(".git"));
    MustFail(() => ws.Move("章", "章/章"));
    MustFail(() => ws.Move("人物.md", "章/一.txt"));
    if (!OperatingSystem.IsWindows())
    {
        Directory.CreateSymbolicLink(Path.Combine(root, "リンク"), dir);
        MustFail(() => ws.Create("リンク/外.txt", false));
        MustFail(() => ws.List("リンク"));
    }
    var file = new Manuscript("雪《ゆき》\n\n<text>\n", true, "\r\n");
    store.Save(ws,"章/一.txt",file);
    var raw = File.ReadAllBytes(Path.Combine(root,"章","一.txt"));
    Check(raw.SequenceEqual(Encoding.UTF8.GetBytes("\uFEFF雪《ゆき》\r\n\r\n<text>\r\n")), "BOM and CRLF");
    Check(ws.Read("章/一.txt") == file, "read after save");
    ws.Move("章/一.txt","章/二.txt");
    ws.Move("章","本編");
    ws.Move("本編/二.txt","二.txt");
    Check(ws.Read("二.txt") == file, "move and rename");
    var edit = new Manuscript("草稿\n続き",false,"\n");
    store.Backup(ws,"二.txt",edit);
    Check(ws.Read("二.txt") == file, "backup must leave original untouched");
    var restarted = new SessionStore(Path.Combine(dir, "設定"));
    Check(restarted.Drafts(ws).Single() == "二.txt", "recovery list");
    Check(restarted.Recover(ws,"二.txt").File == edit, "recover");
    restarted.Save(ws,"二.txt",edit);
    Check(!store.Drafts(ws).Any(), "clear after save");
    Check(File.ReadAllBytes(Path.Combine(root,"二.txt")).SequenceEqual(Encoding.UTF8.GetBytes(edit.Text)), "LF");
    ws.Delete("二.txt");
    MustFail(() => store.Save(ws,"二.txt",edit));
    Check(store.Recover(ws,"二.txt").File == edit, "failed save must retain draft");
    store.Discard(ws,"二.txt");
    File.WriteAllText(Path.Combine(root,"本編",".保護"),"残す");
    MustFail(() => ws.Delete("本編"));
    Check(File.Exists(Path.Combine(root,"本編",".保護")), "hidden file");
    ws.Create("空",true);
    ws.Delete("空");
    Check(!Directory.Exists(Path.Combine(root,"空")), "delete directory");
    await BridgeTests.Run(dir);
    Console.WriteLine("Storage tests passed");
}
finally { Directory.Delete(dir, true); }
