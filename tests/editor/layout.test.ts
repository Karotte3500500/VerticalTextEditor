import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fitScale,
  formats,
  pageLayout,
  pageRatio,
  paperBox,
  validRatio,
} from '../../src/VerticalTextEditor/Editor/layout.ts'

const settings = { vertical: true, chars: 40, lines: 16 }
test('旧設定は文庫判、カスタムは正の幅と高さを使う', () => {
  assert.equal(pageRatio(settings), 105 / 148)
  const custom = (ratioWidth: number | undefined, ratioHeight: number | undefined) => ({ pageFormat: 'custom', ratioWidth, ratioHeight })
  assert.equal(pageRatio(custom(1.5, 1)), 1.5)
  for (const bad of [0, -1, NaN, Infinity, undefined]) {
    assert.equal(validRatio(bad, 2), false)
    assert.equal(validRatio(1, bad), false)
    assert.equal(pageRatio(custom(bad, 1)), 105 / 148)
  }
})

test('縦横ともに判型、字詰め、行数、余白を保ち、極端な設定でも画面に収める', () => {
  for (const [pageFormat, , w, h] of formats) {
    for (const vertical of [true, false]) {
      for (const [chars, lines] of [
        [40, 16],
        [5, 100],
        [200, 1],
      ]) {
        const layout = pageLayout({ pageFormat, vertical, chars, lines })
        const paper = paperBox(layout, [0, layout.leading])
        assert.ok(Math.abs(paper.width / paper.height - w / h) < 1e-10)
        assert.equal(layout.measure, chars * layout.size)
        assert.equal(paper.extent, layout.leading * lines)
        assert.ok(paper.side >= paper.width * 0.08 - 1e-8)
        assert.ok(paper.top >= paper.height * 0.08 - 1e-8)
        assert.ok((vertical ? paper.extent : layout.measure) + paper.side <= paper.width * 0.9 + 1e-8)
        assert.ok((vertical ? layout.measure : paper.extent) + paper.top <= paper.height * 0.9 + 1e-8)
        for (const [width, height] of [
          [328, 500],
          [980, 750],
          [650, 170],
        ]) {
          const scale = fitScale(paper, width, height)
          assert.ok(scale > 0 && paper.width * scale <= width + 1e-8 && paper.height * scale <= height + 1e-8)
        }
      }
    }
  }
})

test('行の実測値が大きい場合は最大のページに合わせ、短い最終ページで縮めない', () => {
  const layout = pageLayout(settings)
  const extent = layout.leading * settings.lines
  assert.deepEqual(paperBox(layout, [0, extent, extent + 60]), paperBox(layout, [0, 60]))
  assert.equal(paperBox(layout, [0, extent, extent * 2 + 35, extent * 2 + 95]).extent, extent + 35)
})
