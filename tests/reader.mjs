import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const html = await readFile('VerticalTextEditor/obj/Editor.html', 'utf8')
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const click = (selector) => page.locator(selector).click()
const field = (name) => page.locator('[name="' + name + '"]')
const apply = () => click('#actions .primary')
const ready = (number) =>
  page.waitForFunction((n) => document.querySelector('#pageNo').textContent === n + ' / 3', number)

async function open(settings, continuous = false) {
  await page.goto('about:blank')
  await page.setContent(html)
  await page.evaluate(
    async ({ settings, continuous }) => {
      const lines = Array(33).fill('雪'.repeat(40))
      lines[2] = ''
      lines[15] = '「春の終わり。」'
      lines[16] = '｜明日《あしたというながいよみ》の天気'
      lines[32] = '最後の一行'
      window.invokeCSharpAction = (data) => {
        const { op, id, value } = JSON.parse(data)
        if (op === 'settings') window.saved = value
        const result =
          op === 'init'
            ? {
                settings: JSON.stringify(settings),
                root: { name: '原稿', items: [{ name: '本.txt' }], drafts: [] },
              }
            : { text: continuous ? '雪'.repeat(1281) : lines.join('\n') }
        queueMicrotask(() => respond(id, result))
      }
      await startEditor()
    },
    { settings, continuous },
  )
  await click('[title="本.txt"]')
  await click('#mode')
  await ready(1)
}

async function checkPage(ratio, first, last) {
  await page.locator('#page').waitFor()
  const result = await page.evaluate(() => {
    const reader = document.querySelector('#reader')
    const box = document.querySelector('#page').getBoundingClientRect()
    const area = reader.getBoundingClientRect()
    const paragraphs = Array.from(document.querySelectorAll('#book p'))
    const visible = []
    // Hit-test actual body glyphs, including the first and last line of each page.
    for (const [index, p] of paragraphs.entries()) {
      if (!p.textContent) continue
      const range = document.createRange()
      range.selectNodeContents(p)
      const rect = range.getClientRects()[0]
      const element = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      if (p.contains(element)) visible.push(index)
    }
    return {
      width: box.width,
      height: box.height,
      visible,
      inside:
        box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom,
      scroll: [reader.scrollWidth - reader.clientWidth, reader.scrollHeight - reader.clientHeight],
    }
  })
  assert.ok(result.inside)
  assert.ok(Math.abs(result.width - result.height * ratio) < 0.1)
  assert.deepEqual(result.scroll, [0, 0])
  const expected = Array.from({ length: last - first + 1 }, (_, i) => i + first).filter((i) => i !== 2)
  assert.deepEqual(result.visible, expected)
  return [result.width, result.height]
}

try {
  const a6 = 105 / 148
  await open({ size: 24, spacing: 2 })
  for (const vertical of [true, false]) {
    if (!vertical) await click('#direction')
    await ready(1)
    const first = await checkPage(a6, 0, 15)
    await click('#next')
    await ready(2)
    await checkPage(a6, 16, 31)
    await page.evaluate(() => {
      window.firstLine = document.querySelector('#book p')
    })
    for (const [width, height] of [
      [360, 720],
      [720, 360],
      [1200, 900],
    ]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      await checkPage(a6, 16, 31)
      assert(await page.evaluate(() => window.firstLine === document.querySelector('#book p')))
      assert.equal(await page.textContent('#pageNo'), '2 / 3')
    }
    await click('#next')
    await ready(3)
    assert.deepEqual(await checkPage(a6, 32, 32), first)
    await click('#previous')
    await click('#previous')
  }
  await click('#settings')
  assert.equal(await field('pageFormat').inputValue(), 'a6')
  assert(await field('ratioWidth').isHidden())
  await field('pageFormat').selectOption('shinsho')
  await apply()
  await ready(1)
  await checkPage(103 / 182, 0, 15)
  await click('#settings')
  await field('pageFormat').selectOption('custom')
  for (const value of ['', '0', '-1']) {
    await field('ratioWidth').fill(value)
    await apply()
    assert(await page.locator('#dialog').isVisible())
    assert.equal(await page.evaluate(() => window.saved.pageFormat), 'shinsho')
  }
  await field('ratioWidth').fill('1.5')
  await field('ratioHeight').fill('1')
  await apply()
  await ready(1)
  await checkPage(1.5, 0, 15)
  const saved = await page.evaluate(() => window.saved)
  assert.equal(saved.ratioWidth, 1.5)
  await open(saved)
  await checkPage(1.5, 0, 15)
  await click('#mode')
  assert.deepEqual(
    await page.locator('#edit').evaluate((el) => {
      const style = getComputedStyle(el)
      return [style.fontSize, style.lineHeight]
    }),
    ['24px', '48px'],
  )
  assert.equal(await page.textContent('#status'), '保存済み')
  // A single paragraph spanning three pages. Check both sides of the
  // 640-character boundary, not just the total page count.
  for (const vertical of [true, false]) {
    await open({ vertical }, true)
    for (const n of [1, 2, 3]) {
      await ready(n)
      const visible = await page.evaluate(() => {
        const p = document.querySelector('#book p')
        const range = document.createRange()
        return [0, 639, 640, 1279, 1280].filter((i) => {
          range.setStart(p.firstChild, i)
          range.setEnd(p.firstChild, i + 1)
          const r = [...range.getClientRects()].find((rect) => rect.width > 0 && rect.height > 0)
          return p.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })
      })
      assert.deepEqual(visible, [[0, 639], [640, 1279], [1280]][n - 1])
      if (n < 3) await click('#next')
    }
  }
  assert.deepEqual(errors, [])
  console.log('Reader tests passed')
} finally {
  await browser.close()
}
