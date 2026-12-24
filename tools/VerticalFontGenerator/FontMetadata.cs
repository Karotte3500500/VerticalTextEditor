using System.Text;
using HarfBuzzSharp;
using static OpenTypeFont;

internal static class FontMetadata
{
    const string Name = "TsuzuriVertical";

    public static Face SelectFace(Blob file)
    {
        for (int i = 0; i < file.FaceCount; i++)
        {
            var face = new Face(file, i);
            using var names = face.ReferenceTable(Tag.Parse("name"));
            if (names.Length >= 6 && EnglishNames(names.AsSpan()).GetValueOrDefault(6) == "NotoSerifCJKjp-Regular")
                return face;
            face.Dispose();
        }
        throw new InvalidDataException("Noto Serif CJK JP Regular が見つかりません。");
    }

    static Dictionary<int, string> EnglishNames(ReadOnlySpan<byte> table)
    {
        var result = new Dictionary<int, string>();
        for (int i = 0; i < U16(table, 2); i++)
        {
            int pos = 6 + 12 * i;
            if (U16(table, pos) != 3 || U16(table, pos + 4) != 0x409) continue;
            int start = U16(table, 4) + U16(table, pos + 10);
            result[U16(table, pos + 6)] = Encoding.BigEndianUnicode.GetString(table.Slice(start, U16(table, pos + 8)));
        }
        return result;
    }

    public static byte[] Rename(ReadOnlySpan<byte> table)
    {
        var names = EnglishNames(table);
        int[] ids = [0, 1, 2, 3, 4, 5, 6, 13, 14];
        foreach (int id in new[] { 1, 3, 4, 6 }) names[id] = Name;
        if (ids.Any(id => string.IsNullOrWhiteSpace(names.GetValueOrDefault(id))))
            throw new InvalidDataException("著作権、ライセンスまたはフォント情報が不足しています。");

        int start = 6 + ids.Length * 12;
        var result = new byte[start + ids.Sum(id => Encoding.BigEndianUnicode.GetByteCount(names[id]))];
        Put16(result, 2, ids.Length);
        Put16(result, 4, start);
        int offset = 0;
        for (int i = 0; i < ids.Length; i++)
        {
            int pos = 6 + i * 12;
            int length = Encoding.BigEndianUnicode.GetBytes(names[ids[i]], result.AsSpan(start + offset));
            Put16(result, pos, 3); // Windows
            Put16(result, pos + 2, 1); // Unicode BMP
            Put16(result, pos + 4, 0x409); // en-US
            Put16(result, pos + 6, ids[i]);
            Put16(result, pos + 8, length);
            Put16(result, pos + 10, offset);
            offset += length;
        }
        return result;
    }

    public static void RenameCff(Span<byte> cff)
    {
        // CFF1 Name INDEX has one entry. Move the three following sequential
        // INDEXes together, leaving all DICT absolute offsets unchanged.
        int start = cff[2];
        if (cff[0] != 1 || U16(cff, start) != 1 || cff[start + 2] != 1 || cff[start + 3] != 1)
            throw new InvalidDataException("未対応の CFF Name INDEX です。");
        int oldEnd = IndexEnd(cff, start);
        int newEnd = start + 5 + Name.Length;
        if (newEnd > oldEnd) throw new InvalidDataException("CFF フォント名が長すぎます。");
        int topDictEnd = IndexEnd(cff, oldEnd);
        int stringsEnd = IndexEnd(cff, topDictEnd);
        int end = IndexEnd(cff, stringsEnd);
        cff[start + 4] = checked((byte)(Name.Length + 1));
        Encoding.ASCII.GetBytes(Name, cff[(start + 5)..]);
        cff[oldEnd..end].CopyTo(cff[newEnd..]);
        cff[(end - (oldEnd - newEnd))..end].Clear();
    }

    static int IndexEnd(ReadOnlySpan<byte> cff, int start)
    {
        int count = U16(cff, start);
        if (count == 0) return start + 2;
        int size = cff[start + 2];
        if (size is < 1 or > 4) throw new InvalidDataException("不正な CFF INDEX です。");
        int last = start + 3 + size * count;
        int offset = 0;
        foreach (byte b in cff.Slice(last, size)) offset = checked(offset * 256 + b);
        return checked(last + size + offset - 1);
    }
}
