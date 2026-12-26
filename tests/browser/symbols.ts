import type { Settings } from '../../src/VerticalTextEditor/Editor/contracts.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const html = await readFile('src/VerticalTextEditor/obj/Editor.html', 'utf8')
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1150, height: 930 } })
const errors: string[] = []
page.on('pageerror', (error) => errors.push(error.message))
const click = (selector: string) => page.locator(selector).click()
const key = (name: string) => page.keyboard.press(name)
const ready = (n: number) =>
  page.waitForFunction((n) =>
    document.querySelector('#pageNo')!.textContent!.startsWith(n + ' / ') &&
    document.querySelector<HTMLElement>('#reader')!.style.visibility === 'visible', n)

async function open(settings: Partial<Settings>, text: string) {
  await page.goto('about:blank')
  await page.setContent(html)
  await page.evaluate(async ({ settings, text }) => {
    window.invokeCSharpAction = (data) => {
      const { op, id, file } = JSON.parse(data)
      if (op === 'save') window.savedManuscript = file.text
      const result = op === 'init'
        ? { settings: JSON.stringify(settings), root: { name: '原稿', items: [{ name: '本.txt' }], drafts: [] } }
        : { text }
      queueMicrotask(() => window.respond(id, result))
    }
    await window.startEditor()
  }, { settings: { theme: 'light', ...settings }, text })
  await click('[title="本.txt"]')
  await page.locator('.ProseMirror p').first().waitFor()
  await page.evaluate(() => document.fonts.ready)
}

type Stroke = [string, number, number, boolean]
const dashes: Stroke[] = [['――', 1, 200, true], ['——', 1, 200, true], ['―—', 1, 200, true]]

// Check the full length and thickness, including at a non-integral reader scale.
async function checkStrokes(root: string, vertical: boolean, expected: Stroke[] = [...dashes, ['……', 6, 200, true]]) {
  const png = await page.screenshot()
  const rows = await page.locator(root).evaluate(async (root, { vertical, png, count }) => {
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes]))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    return [...root.querySelectorAll('p')].slice(0, count).map((p) => {
      const span = p.querySelector('.symbols')!
      const box = span.getBoundingClientRect()
      const start = vertical ? box.y : box.x
      const length = vertical ? box.height : box.width
      const cross = vertical ? box.x : box.y
      const width = vertical ? box.width : box.height
      let groups = 0, previous = false, low = Infinity, high = -Infinity, minInk = Infinity
      for (let a = Math.ceil(start + 1); a < Math.floor(start + length - 1); a++) {
        let ink = 0
        for (let b = Math.round(cross); b < Math.round(cross + width); b++) {
          const index = vertical ? a * canvas.width + b : b * canvas.width + a
          // Sum antialiased edges across the stroke. The green channel stays
          // above 200 on both the light paper and the selection highlight.
          const green = pixels[index * 4 + 1]
          if (green < 200) {
            ink += 255 - green
            low = Math.min(low, b)
            high = Math.max(high, b)
          }
        }
        if (ink && !previous) groups++
        minInk = Math.min(minInk, ink)
        previous = ink > 0
      }
      const range = document.createRange()
      range.selectNodeContents(p.firstChild!)
      const kana = range.getBoundingClientRect()
      const em = vertical ? kana.height : kana.width
      const center = vertical ? kana.x + kana.width / 2 : kana.y + kana.height / 2
      const centered = Math.abs((low + high + 1) / 2 - center) <= 1 + em * 0.07
      if (span.classList.contains('dash')) {
        const scale = em / parseFloat(getComputedStyle(span).fontSize)
        const maxWidth = scale === 1 ? 1 : Math.ceil(scale) + 1
        // A solid 1px stroke contributes 212 (255 - 43) in the light theme.
        const thickness = high >= low ? high - low + 1 : 0
        if (minInk < 106 || thickness > maxWidth) {
          throw new Error(`${span.textContent} stroke has minInk=${minInk}, width=${thickness}px at scale ${scale}`)
        }
      }
      return [span.textContent, groups, Math.round((length / em) * 100), centered]
    })
  }, { vertical, png: png.toString('base64'), count: expected.length })
  assert.deepEqual(rows, expected)
}

async function visible() {
  return page.locator('#book p').nth(4).evaluate((p) => {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let text = ''
    while (walker.nextNode()) {
      const node = walker.currentNode as Text
      for (let i = 0; i < node.length; i++) {
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const r = [...range.getClientRects()].find((r) => r.width && r.height)!
        if (p.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) text += node.data[i]
      }
    }
    return text
  })
}

try {
  for (const vertical of [true, false]) {
    await open({ vertical, chars: 40, lines: 16, size: 10 }, 'あ――い\nあ——い\nあ―—い')
    await checkStrokes('.ProseMirror', vertical, dashes)
    await click('#mode')
    await ready(1)
    for (const [width, height] of [[880, 760], [720, 360], [1400, 1700], [1150, 930]]) {
      await page.setViewportSize({ width, height })
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      await checkStrokes('#book', vertical, dashes)
    }

    for (const run of ['――', '——', '―――']) {
      const text = [
        'あ――い', 'あ——い', 'あ―—い', 'あ……い', 'あいうえ' + run + 'お', 'ー-−', '―　―', '――――――',
      ].join('\n')
      const settings = { vertical, chars: 5, lines: 5, size: 28, spacing: 2, font: 'Noto Sans CJK JP' }
      await open(settings, text)
      assert.equal(await page.locator('.ProseMirror p').nth(5).locator('.symbols').count(), 0)
      assert.equal(await page.locator('.ProseMirror p').nth(6).locator('.dash').count(), 2)
      const last = page.locator('.ProseMirror p').last().locator('.dash')
      assert.equal(await last.evaluate((s) => s.getClientRects().length), 2)
      if (run === '――') await checkStrokes('.ProseMirror', vertical)
      await click('#mode')
      await ready(1)
      if (run === '――') await checkStrokes('#book', vertical)
      assert.equal(await visible(), 'あいうえ')
      await click('#next')
      await ready(2)
      assert.equal(await visible(), run + 'お')
      await click('#mode')

      const forward = vertical ? 'ArrowDown' : 'ArrowRight'
      await key('Control+Home')
      await key(forward)
      await key(forward)
      // Native horizontal caret movement updates ProseMirror on selectionchange.
      const selectionChanged = page.evaluate(() => new Promise<void>((resolve, reject) => {
        const signal = AbortSignal.timeout(5000)
        signal.addEventListener('abort', () => reject(signal.reason))
        function onSelectionChange() {
          if (getSelection()!.toString() !== '―') return
          document.removeEventListener('selectionchange', onSelectionChange)
          resolve()
        }
        document.addEventListener('selectionchange', onSelectionChange, { signal })
      }))
      await key('Shift+' + forward)
      await selectionChanged
      assert.equal(await page.evaluate(() => getSelection()!.toString()), '―')
      if (run === '――') await checkStrokes('.ProseMirror', vertical)
      const copied = await page.locator('.ProseMirror').evaluate((editor) => {
        const clipboardData = new DataTransfer()
        editor.dispatchEvent(new ClipboardEvent('copy', { clipboardData, cancelable: true }))
        return clipboardData.getData('text/plain')
      })
      assert.equal(copied, '―')
      await key('Backspace')
      await key('Control+s')
      await page.waitForFunction(() => window.savedManuscript)
      assert.equal(await page.evaluate(() => window.savedManuscript), text.replace('あ――い', 'あ―い'))
      await key('Control+z')
      assert.equal(await page.locator('.ProseMirror p').first().textContent(), 'あ――い')
    }
  }
  await open({ vertical: true }, '｜――《しるし》　……［＃「……」に傍点］　12［＃「12」は縦中横］')
  for (const root of ['.ProseMirror', '#book']) {
    if (root === '#book') {
      await click('#mode')
      await ready(1)
    }
    assert.equal(await page.textContent(root + ' ruby .symbols'), '――')
    assert.equal(await page.textContent(root + ' .dots .symbols'), '……')
    assert.equal(await page.locator(root + ' .combine').evaluate((el) => getComputedStyle(el).textCombineUpright), 'all')
  }
  assert.deepEqual(errors, [])
  console.log('Symbol tests passed')
} finally {
  await browser.close()
}
