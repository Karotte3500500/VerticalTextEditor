import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'

const browser = await chromium.launch({ executablePath: process.env.CHROME })
const page = await browser.newPage({ viewport: { width: 1120, height: 960 } })
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
const html = await readFile('src/VerticalTextEditor/obj/Editor.html', 'utf8')
const key = (name: string) => page.keyboard.press(name)
const click = (selector: string) => page.locator(selector).click()
const caret = () =>
  page.evaluate(() => {
    const s = getSelection()!
    const p = s.focusNode!.parentElement!.closest('p') || s.focusNode!
    return [Array.from<Node>(document.querySelectorAll('.ProseMirror p')).indexOf(p), s.focusOffset]
  })
try {
  await page.setContent(html)
  await page.evaluate(() => {
    const files: Record<string,string> = { '本文.txt': 'あいうえお\n猫\nさしすせそ\n\nかきくけこなにぬねの', '空.txt': '' }
    window.invokeCSharpAction = (data) => {
      const { op, id, path, value } = JSON.parse(data)
      if (op === 'settings') window.saved = value
      const result =
        op === 'init'
          ? {
              linux: true,
              root: { items: Object.keys(files).map((name) => ({ name })), drafts: [], name: '原稿' },
              settings: '{"chars":5}',
            }
          : { text: files[path] }
      queueMicrotask(() => window.respond(id, result))
    }
  })
  await click('#tree [title="本文.txt"]')
  const blank = () => page.mouse.click(340, 480)
  await blank()
  assert.deepEqual(await caret(), [4, 10])
  await key('ArrowUp')
  assert.deepEqual(await caret(), [4, 9])
  await key('ArrowRight')
  assert.deepEqual(await caret(), [4, 4])
  await key('ArrowRight')
  assert.equal((await caret())[0], 3)
  await key('ArrowRight')
  assert.deepEqual(await caret(), [2, 4])
  await key('ArrowRight')
  assert.deepEqual(await caret(), [1, 1])
  await key('ArrowRight')
  assert.deepEqual(await caret(), [0, 4])
  await key('Shift+ArrowDown')
  assert.equal(await page.evaluate(() => getSelection()!.toString()), 'お')
  await key('ArrowDown')
  await key('ArrowDown')
  assert.deepEqual(await caret(), [1, 0])
  const box = await page.locator('.ProseMirror p').nth(1).boundingBox()
  assert(box)
  await page.mouse.click(box.x + box.width / 2, box.y + 80)
  assert.deepEqual(await caret(), [1, 1])
  // At half scale the two wrapped lines must still have separate caret stops.
  for (let i = 0; i < 5; i++) await key('Control+-')
  assert.equal(await page.textContent('#zoomReset'), '50%')
  await blank()
  await key('ArrowUp')
  await key('ArrowRight')
  assert.deepEqual(await caret(), [4, 4])
  await key('Shift+ArrowDown')
  await key('Control+=')
  assert.equal(await page.evaluate(() => getSelection()!.toString()), 'こ')
  await key('Control+0')
  assert.equal(await page.textContent('#zoomReset'), '100%')
  for (const theme of ['dark', 'beige', 'light']) {
    await click('#settings')
    await page.selectOption('[name=theme]', theme)
    await click('#actions .primary')
    await page.waitForFunction((t) => window.saved?.theme === t, theme)
    assert.equal(await page.getAttribute('html', 'data-theme'), theme)
    assert.equal(await page.textContent('#status'), '保存済み')
  }
  await click('#direction')
  await page.mouse.click(420, 820)
  assert.deepEqual(await caret(), [4, 10])
  await click('#tree [title="空.txt"]')
  await blank()
  await click('#zoomIn')
  assert.equal(await page.textContent('#zoomReset'), '110%')
  await page.keyboard.insertText('雪')
  assert.equal(await page.textContent('.ProseMirror'), '雪')
  await key('Shift+ArrowLeft')
  await click('#ruby')
  await page.fill('[name=base]', '吹雪')
  await page.fill('[name=reading]', 'ふぶき')
  await click('#actions .primary')
  await page.locator('.ProseMirror ruby').waitFor()
  assert.equal(await page.textContent('.ProseMirror ruby span'), '吹雪')
  assert.equal(await page.textContent('.ProseMirror rt'), 'ふぶき')
  await click('#undo')
  assert.equal(await page.textContent('.ProseMirror'), '雪')
  assert.deepEqual(errors, [])
  console.log('Interaction tests passed')
} finally {
  await browser.close()
}
