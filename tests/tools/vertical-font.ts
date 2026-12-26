// Required test. Run from the repository root with fonts-noto-cjk installed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'

function tables(woff: Buffer) {
  assert.equal(woff.toString('ascii', 0, 8), 'wOFFOTTO')
  assert.equal(woff.readUInt32BE(8), woff.length)
  const result: Record<string, Buffer> = {}
  for (let i = 0; i < woff.readUInt16BE(12); i++) {
    const pos = 44 + 20 * i
    const tag = woff.toString('ascii', pos, pos + 4)
    const offset = woff.readUInt32BE(pos + 4)
    const length = woff.readUInt32BE(pos + 8)
    const size = woff.readUInt32BE(pos + 12)
    assert.equal(offset % 4, 0)
    const bytes = woff.subarray(offset, offset + length)
    const data = length < size ? inflateSync(bytes) : bytes
    assert.equal(data.length, size, tag)
    let sum = 0
    for (let j = 0; j < size; j++) {
      if (tag === 'head' && j >= 8 && j < 12) continue
      sum = (sum + (data[j] << (24 - (j % 4) * 8))) >>> 0
    }
    assert.equal(sum, woff.readUInt32BE(pos + 16), tag)
    result[tag] = data
  }
  return result
}

// Compare the actual mappings, independent of how format 4 segments are grouped.
function mappings(cmap: Buffer) {
  const bmp = cmap.subarray(cmap.readUInt32BE(8))
  const variations = cmap.readUInt16BE(14) === 5 ? cmap.subarray(cmap.readUInt32BE(16)) : null
  assert.equal(bmp.readUInt16BE(0), 4)
  if (variations) assert.equal(variations.readUInt16BE(0), 14)
  const count = bmp.readUInt16BE(6) / 2
  const glyphs = new Map<string, number>()
  for (let i = 0; i < count - 1; i++) {
    const end = bmp.readUInt16BE(14 + 2 * i)
    const start = bmp.readUInt16BE(16 + 2 * (i + count))
    const delta = bmp.readInt16BE(16 + 2 * (i + 2 * count))
    const pos = 16 + 2 * (i + 3 * count)
    const offset = bmp.readUInt16BE(pos)
    for (let c = start; c <= end; c++) {
      const id = offset ? bmp.readUInt16BE(pos + offset + 2 * (c - start)) : c
      if (id) glyphs.set(String.fromCharCode(c), (id + delta) & 0xffff)
    }
  }
  return { glyphs, variations: variations?.subarray(0, variations.readUInt32BE(2)) }
}

function names(table: Buffer) {
  const result: Record<number, string> = {}
  for (let i = 0; i < table.readUInt16BE(2); i++) {
    const pos = 6 + 12 * i
    const start = table.readUInt16BE(4) + table.readUInt16BE(pos + 10)
    const bytes = table.subarray(start, start + table.readUInt16BE(pos + 8))
    result[table.readUInt16BE(pos + 6)] = Buffer.from(bytes).swap16().toString('utf16le')
  }
  return result
}

const dir = mkdtempSync(join(tmpdir(), 'vertical-font-'))
const project = ['run', '--project', 'tools/VerticalFontGenerator']
function checkFont(file: string, name: string, ...args: string[]) {
  const output = join(dir, file)
  execFileSync('dotnet', [...project, '--', ...args, '--output', output], { stdio: 'inherit' })
  const generated = readFileSync(output)
  const font = tables(generated)
  const reference = tables(readFileSync('src/VerticalTextEditor/Editor/' + file))
  const map = mappings(font.cmap)
  assert.deepEqual(map, mappings(reference.cmap))
  if (name === 'TsuzuriVertical') {
    assert.equal(map.glyphs.size, 57)
    assert.ok(map.variations)
    for (const c of '―—…') assert.ok(!map.glyphs.has(c))
    assert.equal(font.maxp.readUInt16BE(4), 61)
  } else {
    assert.deepEqual([...map.glyphs.keys()], ['—', '―', '…'])
    assert.equal(map.glyphs.get('―'), map.glyphs.get('—'))
    assert.notEqual(map.glyphs.get('―'), map.glyphs.get('…'))
    assert.equal(font.maxp.readUInt16BE(4), 3)
    for (const axis of ['h', 'v']) {
      const count = font[axis + 'hea'].readUInt16BE(34)
      for (const id of map.glyphs.values()) {
        const advance = font[axis + 'mtx'].readUInt16BE(4 * Math.min(id, count - 1))
        assert.equal(advance, font.head.readUInt16BE(18))
      }
    }
  }
  for (const tag of ['hmtx', 'vmtx', 'VORG']) assert.deepEqual(font[tag], reference[tag])
  for (const tag of ['GSUB', 'GPOS', 'GDEF', 'BASE']) assert.ok(!(tag in font))
  const info = names(font.name)
  assert.deepEqual(info, names(reference.name))
  for (const id of [1, 3, 4, 6]) assert.equal(info[id], name)
  assert.match(info[0], /Adobe/)
  assert.match(info[13], /SIL Open Font License/)
  assert.match(info[14], /OFL/)
  const cff = font['CFF ']
  const index = cff[2]
  assert.equal(cff.toString('ascii', index + 5, index + 4 + cff[index + 4]), name)
  return { output, generated }
}

try {
  const { output, generated } = checkFont('vertical.woff', 'TsuzuriVertical')
  checkFont('symbols.woff', 'TsuzuriSymbols', '--symbols')
  checkFont('symbols-vertical.woff', 'TsuzuriUpright', '--vertical-symbols')

  // The wrong input must not replace an existing output.
  assert.throws(
    () => execFileSync('dotnet', [...project, '--no-build', '--', '--input', 'README.md', '--output', output], {
      stdio: 'pipe',
    }),
    /Noto Serif CJK JP Regular/,
  )
  assert.deepEqual(readFileSync(output), generated)
  console.log('Vertical font checks passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
