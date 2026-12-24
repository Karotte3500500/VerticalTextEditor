using HarfBuzzSharp;

internal static class GlyphRules
{
    const string Vertical = "ー、。〈〉《》「」『』【】〔〕〖〗〘〙〚〛〜～（）［］｛｝，．" +
                            "ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ";
    // WebKitGTK rotates these itself in mixed text orientation.
    const string Original = "―‥…⋯";
    public static ReadOnlySpan<uint> VariationSelectors => [0xfe00, 0xfe01];

    public static SortedDictionary<char, ushort> Resolve(Face face)
    {
        using var font = new Font(face);
        font.SetFunctionsOpenType();
        ushort Nominal(char c) => font.TryGetNominalGlyph(c, out var glyph)
            ? checked((ushort)glyph) : throw new InvalidDataException($"字形がありません: {c}");

        var glyphs = new SortedDictionary<char, ushort>();
        // Shape one character at a time. Horizontal direction avoids automatic 'vert'.
        var vrt2 = Feature.Parse("vrt2=1");
        foreach (char c in Vertical)
        {
            using var buffer = new HarfBuzzSharp.Buffer();
            buffer.AddUtf16(c.ToString());
            buffer.GuessSegmentProperties();
            buffer.Direction = Direction.LeftToRight;
            font.Shape(buffer, vrt2);
            var result = buffer.GetGlyphInfoSpan();
            if (result.Length != 1 || result[0].Codepoint == 0 || result[0].Codepoint == Nominal(c))
                throw new InvalidDataException($"縦書き字形がありません: {c}");
            glyphs.Add(c, checked((ushort)result[0].Codepoint));
        }
        foreach (char c in Original)
            glyphs.Add(c, Nominal(c));
        glyphs.Add('—', Nominal('―'));

        foreach (char c in "、。，．")
            foreach (uint selector in VariationSelectors)
                if (!font.TryGetVariationGlyph(c, selector, out _))
                    throw new InvalidDataException($"異体字がありません: {c} U+{selector:X4}");
        return glyphs;
    }
}
