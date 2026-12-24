using System.Runtime.InteropServices;
using HarfBuzzSharp;

internal static class HarfBuzzSubset
{
    // The native library bundled with HarfBuzzSharp exports the subset API.
    const string Library = "libHarfBuzzSharp";
    enum InputSet { Unicode = 1, DropTables = 3, NameIds = 4, LayoutFeatures = 6 }

    [DllImport(Library)] static extern nint hb_face_builder_create();
    [DllImport(Library)] static extern int hb_face_builder_add_table(nint face, uint tag, nint blob);
    [DllImport(Library)] static extern void hb_face_destroy(nint face);
    [DllImport(Library)] static extern nint hb_subset_input_create_or_fail();
    [DllImport(Library)] static extern void hb_subset_input_destroy(nint input);
    [DllImport(Library)] static extern nint hb_subset_input_set(nint input, InputSet set);
    [DllImport(Library)] static extern void hb_set_add(nint set, uint value);
    [DllImport(Library)] static extern void hb_set_clear(nint set);
    [DllImport(Library)] static extern nint hb_subset_or_fail(nint face, nint input);
    [DllImport(Library)] static extern nint hb_face_reference_blob(nint face);
    [DllImport(Library)] static extern nint hb_blob_get_data(nint blob, out int length);
    [DllImport(Library)] static extern void hb_blob_destroy(nint blob);

    public static byte[] Create(Face source, SortedDictionary<char, ushort> glyphs)
    {
        using var original = source.ReferenceTable(Tag.Parse("cmap"));
        var cmap = OpenTypeFont.BuildCmap(original.AsSpan(), glyphs);
        var face = hb_face_builder_create();
        var input = hb_subset_input_create_or_fail();
        try
        {
            if (face == 0 || input == 0) throw new OutOfMemoryException();
            foreach (var tag in source.Tables)
            {
                using var table = tag.ToString() == "cmap"
                    ? Blob.FromStream(new MemoryStream(cmap)) : source.ReferenceTable(tag);
                if (hb_face_builder_add_table(face, tag, table.Handle) == 0)
                    throw new InvalidDataException($"テーブルを追加できません: {tag}");
            }

            var unicode = hb_subset_input_set(input, InputSet.Unicode);
            foreach (char c in glyphs.Keys) hb_set_add(unicode, c);
            foreach (uint selector in GlyphRules.VariationSelectors) hb_set_add(unicode, selector);
            hb_set_clear(hb_subset_input_set(input, InputSet.LayoutFeatures));
            var drop = hb_subset_input_set(input, InputSet.DropTables);
            foreach (string tag in new[] { "GSUB", "GPOS", "BASE", "GDEF" })
                hb_set_add(drop, Tag.Parse(tag));
            var names = hb_subset_input_set(input, InputSet.NameIds);
            hb_set_add(names, 13);
            hb_set_add(names, 14);

            return Serialize(hb_subset_or_fail(face, input));
        }
        finally
        {
            hb_subset_input_destroy(input);
            hb_face_destroy(face);
        }
    }

    static byte[] Serialize(nint subset)
    {
        if (subset == 0) throw new InvalidDataException("フォントのサブセット化に失敗しました。");
        var blob = hb_face_reference_blob(subset);
        try
        {
            var data = hb_blob_get_data(blob, out int length);
            if (length == 0) throw new InvalidDataException("サブセットが空です。");
            var bytes = new byte[length];
            Marshal.Copy(data, bytes, 0, length);
            return bytes;
        }
        finally
        {
            hb_blob_destroy(blob);
            hb_face_destroy(subset);
        }
    }
}
