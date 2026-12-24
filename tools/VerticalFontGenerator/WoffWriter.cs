using System.IO.Compression;
using System.Text;
using static System.Buffers.Binary.BinaryPrimitives;
using static OpenTypeFont;

internal static class WoffWriter
{
    static int Aligned(int length) => (length + 3) & ~3;

    static uint Checksum(ReadOnlySpan<byte> bytes)
    {
        uint sum = 0;
        while (bytes.Length >= 4)
        {
            sum += ReadUInt32BigEndian(bytes);
            bytes = bytes[4..];
        }
        for (int i = 0; i < bytes.Length; i++) sum += (uint)bytes[i] << (24 - i * 8);
        return sum;
    }

    public static byte[] Encode(byte[] subset, string name)
    {
        // Rebuild the sfnt directory in tag order, also used as WOFF storage order.
        int count = U16(subset, 4);
        int size = 12 + count * 16;
        var tables = new byte[count][];
        byte[]? head = null;
        uint sum = 0;
        for (int i = 0; i < count; i++)
        {
            var entry = subset.AsSpan(12 + 16 * i, 16);
            var data = subset.AsSpan(Offset(entry, 8), Offset(entry, 12)).ToArray();
            switch (Encoding.ASCII.GetString(entry[..4]))
            {
                case "CFF ": FontMetadata.RenameCff(data, name); break;
                case "name": data = FontMetadata.Rename(data, name); break;
                case "head":
                    head = data;
                    Put32(head, 8, 0);
                    break;
            }
            tables[i] = data;
            uint checksum = Checksum(data);
            sum += checksum;
            WriteUInt32BigEndian(entry[4..], checksum);
            Put32(entry, 8, size);
            Put32(entry, 12, data.Length);
            size += Aligned(data.Length);
        }
        if (head is null) throw new InvalidDataException("head がありません。");
        sum += Checksum(subset.AsSpan(0, 12 + count * 16));
        WriteUInt32BigEndian(head.AsSpan(8), 0xb1b0afba - sum);

        int position = 44 + 20 * count;
        var woff = new byte[position + size];
        "wOFF"u8.CopyTo(woff);
        subset.AsSpan(0, 4).CopyTo(woff.AsSpan(4));
        Put16(woff, 12, count);
        Put32(woff, 16, size);
        head.AsSpan(4, 4).CopyTo(woff.AsSpan(20));
        for (int i = 0; i < count; i++)
        {
            var entry = subset.AsSpan(12 + 16 * i, 16);
            var record = woff.AsSpan(44 + 20 * i, 20);
            var data = tables[i];
            using var buffer = new MemoryStream();
            using (var stream = new ZLibStream(buffer, CompressionLevel.SmallestSize, leaveOpen: true))
                stream.Write(data);
            if (buffer.Length < data.Length) data = buffer.ToArray();

            entry[..4].CopyTo(record);
            Put32(record, 4, position);
            Put32(record, 8, data.Length);
            Put32(record, 12, tables[i].Length);
            entry[4..8].CopyTo(record[16..]);
            data.CopyTo(woff, position);
            position += Aligned(data.Length);
        }
        Put32(woff, 8, position);
        return woff[..position];
    }
}
