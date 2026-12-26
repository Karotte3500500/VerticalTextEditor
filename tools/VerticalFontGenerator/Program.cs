using HarfBuzzSharp;

const string usage = "dotnet run --project tools/VerticalFontGenerator -- [--symbols | --vertical-symbols] [--input FONT] [--output WOFF]";
string input = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc";
string? output = null;
var kind = FontKind.Vertical;

try
{
    for (int i = 0; i < args.Length; i++)
    {
        switch (args[i])
        {
            case "-h" or "--help":
                Console.WriteLine(usage);
                return 0;
            case "--symbols" when kind == FontKind.Vertical: kind = FontKind.Symbols; break;
            case "--vertical-symbols" when kind == FontKind.Vertical: kind = FontKind.Upright; break;
            case "--input" when i + 1 < args.Length && !args[i + 1].StartsWith('-'): input = args[++i]; break;
            case "--output" when i + 1 < args.Length && !args[i + 1].StartsWith('-'): output = args[++i]; break;
            default: throw new ArgumentException(usage);
        }
    }

    var (filename, name) = kind switch
    {
        FontKind.Symbols => ("symbols.woff", "TsuzuriSymbols"),
        FontKind.Upright => ("symbols-vertical.woff", "TsuzuriUpright"),
        _ => ("vertical.woff", "TsuzuriVertical"),
    };
    output ??= Path.Combine("src", "VerticalTextEditor", "Editor", filename);
    if (Path.GetFullPath(input) == Path.GetFullPath(output))
        throw new ArgumentException("入力と出力には別のファイルを指定してください。");
    if (!File.Exists(input)) throw new FileNotFoundException($"入力フォントがありません: {input}");
    using var file = Blob.FromFile(input);
    using var face = FontMetadata.SelectFace(file);
    var glyphs = GlyphRules.Resolve(face, kind);
    var subset = HarfBuzzSubset.Create(face, glyphs);
    var woff = WoffWriter.Encode(subset, name);
    string temporary = output + "." + Guid.NewGuid().ToString("N") + ".tmp";
    try
    {
        File.WriteAllBytes(temporary, woff);
        File.Move(temporary, output, overwrite: true);
    }
    finally { File.Delete(temporary); }

    Console.WriteLine($"{output} ({glyphs.Count} 文字, {woff.Length} bytes)");
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine($"フォント生成失敗: {error.Message}");
    return 1;
}
