using System.Numerics;
using static System.Buffers.Binary.BinaryPrimitives;

internal static class OpenTypeFont
{
    public static ushort U16(ReadOnlySpan<byte> data, int offset) => ReadUInt16BigEndian(data[offset..]);
    public static int Offset(ReadOnlySpan<byte> data, int offset) => checked((int)ReadUInt32BigEndian(data[offset..]));
    public static void Put16(Span<byte> data, int offset, int value) =>
        WriteUInt16BigEndian(data[offset..], checked((ushort)value));
    public static void Put32(Span<byte> data, int offset, int value) =>
        WriteUInt32BigEndian(data[offset..], checked((uint)value));

    // A BMP format 4 segment per character, plus the required FFFF sentinel.
    // Keep the original format 14 for HarfBuzz to filter and renumber with the subset.
    public static byte[] BuildCmap(ReadOnlySpan<byte> source, SortedDictionary<char, ushort> glyphs)
    {
        ReadOnlySpan<byte> variations = [];
        for (int i = 0; i < U16(source, 2); i++)
        {
            var table = source[Offset(source, 8 + 8 * i)..];
            if (U16(table, 0) == 14)
                variations = table[..Offset(table, 2)];
        }
        if (variations.IsEmpty)
            throw new InvalidDataException("異体字の cmap がありません。");

        int count = glyphs.Count + 1;
        int length = 16 + 8 * count;
        const int header = 28;
        var cmap = new byte[header + length + variations.Length];
        Put16(cmap, 2, 3);
        Put16(cmap, 6, 3); // Unicode BMP
        Put32(cmap, 8, header);
        Put16(cmap, 14, 5); // Unicode variation sequences
        Put32(cmap, 16, header + length);
        Put16(cmap, 20, 3); // Windows Unicode BMP
        Put16(cmap, 22, 1);
        Put32(cmap, 24, header);
        variations.CopyTo(cmap.AsSpan(header + length));

        var bmp = cmap.AsSpan(header, length);
        Put16(bmp, 0, 4);
        Put16(bmp, 2, length);
        Put16(bmp, 6, 2 * count);
        int log = BitOperations.Log2((uint)count);
        Put16(bmp, 8, 2 << log);
        Put16(bmp, 10, log);
        Put16(bmp, 12, 2 * count - (2 << log));
        int index = 0;
        foreach (var (c, glyph) in glyphs.Append(new KeyValuePair<char, ushort>(char.MaxValue, 0)))
        {
            Put16(bmp, 14 + index, c); // endCode
            Put16(bmp, 16 + 2 * count + index, c); // startCode
            Put16(bmp, 16 + 4 * count + index, (glyph - c) & 0xffff); // idDelta
            index += 2;
        }
        return cmap;
    }
}
