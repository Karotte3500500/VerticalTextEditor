import type { CDPSession } from 'playwright-core'
import type { Settings } from '../../src/VerticalTextEditor/Editor/contracts.ts'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  // Reproduce the space taken by Windows scrollbars while leaving fullscreen.
  ignoreDefaultArgs: ['--hide-scrollbars'],
})
const html = await readFile('src/VerticalTextEditor/obj/Editor.html', 'utf8')
const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, hasTouch: true })
page.setDefaultTimeout(15000)
const errors: string[] = []
page.on('pageerror', (error) => errors.push(error.message))
const click = (selector: string) => page.locator(selector).click()
const field = (name: string) => page.locator('[name="' + name + '"]')
const apply = () => click('#actions .primary')
const ready = (number: number | string, total = 3) =>
  page.waitForFunction((s) => document.querySelector('#pageNo')!.textContent === s, number + ' / ' + total)

async function open(settings: Partial<Settings>, { continuous = false, mobile = false, total = 3 } = {}) {
  await page.goto('about:blank')
  await page.setContent(html)
  await page.evaluate(
    async ({ settings, continuous, mobile, total }) => {
      const lines = Array((total - 1) * 16 + 1).fill('雪'.repeat(40))
      lines[2] = ''
      lines[15] = '「春の終わり。」'
      lines[16] = '｜明日《あしたというながいよみ》の天気'
      lines[lines.length - 1] = '最後の一行'
      window.invokeCSharpAction = (data) => {
        const { op, id, value } = JSON.parse(data)
        if (op === 'settings') window.saved = value
        if (op === 'fullscreen') (window.fullscreenRequests ??= []).push(value)
        const result =
          op === 'init'
            ? {
                mobile,
                settings: JSON.stringify(settings),
                root: { name: '原稿', items: [{ name: '本.txt' }], drafts: [] },
              }
            : { text: continuous ? '雪'.repeat(1281) : lines.join('\n') }
        queueMicrotask(() => window.respond(id, result))
      }
      await window.startEditor()
    },
    { settings, continuous, mobile, total },
  )
  if (await page.locator('#sidebar').isHidden()) await click('#menu')
  await click('[title="本.txt"]')
  await click('#mode')
  await ready(1, total)
}

async function checkPage(ratio: number, first: number, last: number, selector = '#page') {
  const sheet = page.locator(selector)
  await sheet.waitFor()
  const result = await sheet.evaluate((sheet) => {
    const reader = document.querySelector('#reader')!
    const box = sheet.getBoundingClientRect()
    const area = reader.getBoundingClientRect()
    const paragraphs = Array.from(sheet.querySelectorAll('p'))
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

async function resize(width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
}

async function pinch(session: CDPSession, from: number, to: number, centerX = 180, centerY = 360) {
  for (const [type, radius] of [['touchStart', from], ['touchMove', to], ['touchEnd', 0]] as const) {
    const touchPoints = radius ? [centerX - radius, centerX + radius].map((x, id) => ({ x, y: centerY, id })) : []
    await session.send('Input.dispatchTouchEvent', { type, touchPoints })
  }
}

async function checkSpread(...[left, right]: string[]) {
  assert.equal(await page.getAttribute('#spread', 'aria-pressed'), 'true')
  const sheets = await page.locator('.sheet').evaluateAll((sheets) =>
    sheets.map((sheet) => {
      const box = sheet.getBoundingClientRect()
      const folio = sheet.querySelector('.folio')!
      const number = folio.getBoundingClientRect()
      return {
        x: box.x, width: box.width, height: box.height,
        label: folio.textContent,
        visible: getComputedStyle(sheet).visibility === 'visible',
        left: number.x < box.x + box.width / 2,
        bottom: number.y > box.y + box.height * 0.9 && number.bottom <= box.bottom,
      }
    }).sort((a, b) => a.x - b.x),
  )
  assert.deepEqual(sheets.map((s) => s.label), [left, right])
  assert.equal(sheets[0].width, sheets[1].width)
  assert.equal(sheets[0].height, sheets[1].height)
  assert.ok(sheets[0].x + sheets[0].width < sheets[1].x)
  for (const [i, sheet] of sheets.entries()) {
    assert.equal(sheet.visible, !!sheet.label)
    if (sheet.label) assert.ok(sheet.bottom && sheet.left === (i === 0))
  }
}

try {
  const a6 = 105 / 148
  await open({})
  const originalSize = await checkPage(a6, 0, 15)
  await click('#fullscreen')
  await resize(1920, 1080)
  await page.mouse.move(960, 540)
  await click('#fullscreen')
  await resize(1200, 900)
  assert.equal(await page.textContent('#notice'), '')
  assert.deepEqual(await checkPage(a6, 0, 15), originalSize)

  const handle = page.getByRole('separator', { name: 'サイドバーの幅' })
  const sidebarWidth = async () => (await page.locator('#sidebar').boundingBox())!.width
  assert.equal(await sidebarWidth(), 255)
  await handle.hover()
  await page.mouse.down()
  await page.mouse.move(800, 450)
  assert.equal(await sidebarWidth(), 560)
  await page.mouse.move(400, 450)
  assert.equal(await sidebarWidth(), 400)
  assert.equal(await page.evaluate(() => window.saved), undefined)
  await page.mouse.up()
  const resized = await page.evaluate(() => window.saved)
  assert.equal(resized.sidebarWidth, 400)
  await open(resized)
  assert.equal(await sidebarWidth(), 400)
  await resize(800, 900)
  assert.equal(await sidebarWidth(), 320)
  assert.equal((await page.locator('#reader').boundingBox())!.width, 480)
  await checkPage(a6, 0, 15)
  await handle.click()
  await click('#menu')
  assert.equal((await page.locator('#reader').boundingBox())!.width, 800)
  await click('#menu')
  assert.equal(await sidebarWidth(), 320)
  await resize(760, 900)
  await click('#menu')
  assert(await handle.isHidden())
  assert.equal(await sidebarWidth(), 320)
  assert.equal((await page.locator('#reader').boundingBox())!.width, 760)
  await resize(1200, 900)
  assert.equal(await sidebarWidth(), 400)
  await handle.press('ArrowLeft')
  assert.equal(await sidebarWidth(), 390)
  assert.equal(await page.textContent('#pageNo'), '1 / 3')
  await handle.dblclick()
  assert.equal(await sidebarWidth(), 255)
  assert.equal(await page.evaluate(() => window.saved.sidebarWidth), 255)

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
      await resize(width, height)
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
  // The page number stays the same. Wait for the dialog's close handler to apply the new format.
  await page.waitForFunction(() => window.saved?.pageFormat === 'shinsho')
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
  await page.waitForFunction(() => window.saved?.pageFormat === 'custom')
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
    await open({ vertical }, { continuous: true })
    for (const n of [1, 2, 3]) {
      await ready(n)
      const visible = await page.evaluate(() => {
        const p = document.querySelector('#book p')!
        const range = document.createRange()
        return [0, 639, 640, 1279, 1280].filter((i) => {
          range.setStart(p.firstChild!, i)
          range.setEnd(p.firstChild!, i + 1)
          const r = [...range.getClientRects()].find((rect) => rect.width > 0 && rect.height > 0)!
          return p.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })
      })
      assert.deepEqual(visible, [[0, 639], [640, 1279], [1280]][n - 1])
      if (n < 3) await click('#next')
    }
  }
  for (const vertical of [true, false]) {
    await open({ vertical })
    assert.equal(await page.getAttribute('#single', 'aria-pressed'), 'true')
    await click('#next')
    await click('#next')
    await click('#spread')
    await ready('2–3')
    assert(await page.locator('#next').isDisabled())
    for (const [width, height] of [[360, 720], [1200, 900]]) {
      await resize(width, height)
      await checkSpread(...(vertical ? ['3', '2'] : ['2', '3']))
      await checkPage(a6, 16, 31)
      await checkPage(a6, 32, 32, '#facing')
    }
    await click('#single')
    await ready(3)
    await checkPage(a6, 32, 32)
    assert.equal(await page.evaluate(() => window.saved.spread), false)
    await click('#spread')
    const restored = await page.evaluate(() => window.saved)
    await open(restored, { total: 4 })
    const first = vertical ? ['1', ''] : ['', '1']
    await checkSpread(...first)
    const firstBox = await page.locator('#page').boundingBox()
    assert(await page.locator('#previous').isDisabled())
    await page.keyboard.press(vertical ? 'ArrowLeft' : 'ArrowRight')
    await ready('2–3', 4)
    assert.deepEqual(await page.locator('#facing').boundingBox(), firstBox)
    const secondBox = await page.locator('#page').boundingBox()
    await checkPage(a6, 32, 47, '#facing')
    await click('#next')
    await ready(4, 4)
    await checkSpread(...(vertical ? ['', '4'] : ['4', '']))
    assert.deepEqual(await page.locator('#page').boundingBox(), secondBox)
    await checkPage(a6, 48, 48)
    assert(await page.locator('#next').isDisabled())
    await click('#previous')
    await ready('2–3', 4)
    await click('#previous')
    await checkSpread(...first)
  }

  for (const vertical of [true, false]) {
    await open({ vertical })
    if (!vertical) await click('#menu')
    await click('#next')
    await page.evaluate(() => { window.firstLine = document.querySelector('#book p') })
    await page.keyboard.press('F11')
    await page.locator('body.fullscreen').waitFor()
    for (const selector of ['header', '#sidebar', '#tabs', 'footer', '#pages']) {
      assert(await page.locator(selector).isHidden(), selector)
    }
    assert.deepEqual(await page.locator('#reader').boundingBox(), { x: 0, y: 0, width: 1200, height: 900 })
    await checkPage(a6, 16, 31)
    const box = await page.locator('#page').boundingBox()
    assert(box)
    assert.equal(box.y, 9)
    assert.equal(box.height, 882)
    await page.mouse.move(600, 450)
    await page.locator('#pages').waitFor()
    assert.deepEqual(await page.locator('#page').boundingBox(), box)
    await page.locator('#pages').waitFor({ state: 'hidden', timeout: 5000 })
    assert.deepEqual(await page.locator('#page').boundingBox(), box)
    await page.mouse.click(vertical ? 50 : 1150, 450)
    await ready(3)
    await page.mouse.click(vertical ? 1150 : 50, 450)
    await ready(2)
    await page.keyboard.press(vertical ? 'ArrowLeft' : 'ArrowRight')
    await ready(3)
    await page.mouse.move(600, 450)
    await page.locator('#pages').waitFor()
    await page.mouse.click(600, 450)
    await page.mouse.move(640, 460)
    assert(await page.locator('#pages').isHidden())
    await page.mouse.click(600, 450)
    await ready(3)
    await click('#spread')
    await ready('2–3')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#sidebar').isVisible(), vertical)
    await checkSpread(...(vertical ? ['3', '2'] : ['2', '3']))
    assert.equal(await page.textContent('#notice'), '')
    await click('#fullscreen')
    assert(await page.locator('#pages').isHidden())
    await page.mouse.move(560, 450)
    await page.locator('#pages').waitFor()
    await resize(360, 720)
    await checkSpread(...(vertical ? ['3', '2'] : ['2', '3']))
    await resize(1200, 900)
    await page.keyboard.press('F11')
    await click('#single')
    await ready(3)
    assert.equal(await page.textContent('#notice'), '')
    assert(await page.evaluate(() => window.firstLine === document.querySelector('#book p')))
    assert.equal(await page.locator('#sidebar').isVisible(), vertical)
    assert.deepEqual(await page.evaluate(() => window.fullscreenRequests), [true, false, true, false])
    await click('#mode')
    await page.keyboard.press('F11')
    assert(await page.locator('#tools').isVisible())
    assert(await page.locator('#fullscreen').isHidden())
  }

  const session = await page.context().newCDPSession(page)
  await open({})
  const header = await page.locator('header').boundingBox()
  // WebKitGTK forwards the gesture separately from DOM wheel/touch events.
  // Model a GTK widget twice as wide as the CSS viewport.
  const gtkPinch = (x: number, y: number, scale: number) => page.evaluate(([x, y, scale]) => {
    window.touchpadPinch(0, 1, x, y, 2400)
    window.touchpadPinch(1, 1.2, x, y, 2400)
    window.touchpadPinch(1, scale, x, y, 2400)
    window.touchpadPinch(2, scale, x, y, 2400)
  }, [x, y, scale])
  await gtkPinch(1400, 900, 2)
  assert.equal(await page.textContent('#zoomReset'), '200%')
  await gtkPinch(1400, 40, 1.5)
  await gtkPinch(100, 900, 0.5)
  assert.equal(await page.textContent('#zoomReset'), '200%')
  await click('#mode')
  await gtkPinch(1400, 900, 0.75)
  assert.equal(await page.textContent('#zoomReset'), '75%')
  await click('#settings')
  await gtkPinch(1400, 900, 2)
  assert.equal(await page.textContent('#zoomReset'), '75%')
  await page.keyboard.press('Escape')

  // Chromium sends touchpad pinches as Ctrl+wheel. Use the native gesture
  // so missing preventDefault() would also change the visual viewport.
  await session.send('Input.synthesizePinchGesture', { x: 700, y: 450, scaleFactor: 2, gestureSourceType: 'mouse' })
  await page.waitForFunction(() => parseInt(document.querySelector('#zoomReset')!.textContent!) > 75)
  assert.equal(await page.evaluate(() => visualViewport!.scale), 1)
  assert.deepEqual(await page.locator('header').boundingBox(), header)

  await resize(360, 720)
  for (const vertical of [true, false]) {
    await open({ vertical }, { mobile: true })
    await click('#next')
    const [width] = await checkPage(a6, 16, 31)
    const header = await page.locator('header').boundingBox()
    const cut = () => page.locator('#book').evaluate((el) => el.style.transform)
    const start = await cut()
    await pinch(session, 50, 100)
    assert.equal(await page.textContent('#zoomReset'), '200%')
    assert.equal(await page.evaluate(() => visualViewport!.scale), 1)
    assert.deepEqual(await page.locator('header').boundingBox(), header)
    assert.ok(Math.abs((await page.locator('#page').boundingBox())!.width - width * 2) < 1)
    assert.equal(await cut(), start)
    await click('#mode')
    assert.equal(await page.textContent('#zoomReset'), '100%')
    await pinch(session, 100, 50)
    const edit = await page.locator('#edit').boundingBox()
    assert(edit)
    assert.equal(vertical ? edit.height : edit.width, 400)
    assert.deepEqual(await page.locator('header').boundingBox(), header)
    await click('#mode')
    await ready(2)
    assert.equal(await page.textContent('#zoomReset'), '200%')
    await click('#zoomReset')
    await checkPage(a6, 16, 31)

    // At high zoom the empty half of the first spread can fill the viewport.
    await resize(720, 360)
    await click('#spread')
    await click('#fullscreen')
    await pinch(session, 25, 125, 360, 180)
    assert.equal(await page.textContent('#zoomReset'), '500%')
    await page.keyboard.press('PageUp')
    await ready(1)
    const first = await page.locator('#page').boundingBox()
    assert(first)
    assert.ok(first.x <= 360 && first.x + first.width >= 360)
    await page.keyboard.press('Escape')
    await resize(360, 720)
  }
  await session.detach()
  await open({}, { mobile: true })
  assert(await page.locator('#pageMode').isHidden())
  await click('#fullscreen')
  await page.touchscreen.tap(20, 360)
  await ready(2)
  assert(await page.locator('#pages').isHidden())
  await page.touchscreen.tap(180, 360)
  await page.waitForTimeout(3200)
  assert(await page.locator('#pages').isVisible())
  await page.touchscreen.tap(180, 360)
  assert(await page.locator('#pages').isHidden())
  await page.touchscreen.tap(180, 360)
  await ready(2)
  await page.locator('#fullscreen').tap()
  assert(await page.locator('header').isVisible())
  await click('#fullscreen')
  await page.touchscreen.tap(20, 360)
  await ready(3)
  await resize(720, 360)
  const landscapePage = await page.locator('#page').boundingBox()
  assert(landscapePage)
  assert.equal(landscapePage.y, 4)
  assert.equal(landscapePage.height, 352)
  await page.evaluate(() => window.exitReaderFullscreen())
  assert(await page.locator('header').isVisible())
  assert(await page.locator('#reader').isVisible())
  assert.deepEqual(await page.evaluate(() => window.fullscreenRequests), [true, false, true])
  assert(await page.locator('#spread').isVisible())
  await ready(3)
  await click('#spread')
  await checkSpread('3', '2')
  assert.equal(await page.evaluate(() => window.saved), undefined)
  await resize(360, 720)
  await ready(3)
  assert(await page.locator('#pageMode').isHidden())
  await checkPage(a6, 32, 32)
  await resize(720, 360)
  assert(await page.locator('#facing').isHidden())
  await open({ spread: true }, { mobile: true })
  assert.equal(await page.getAttribute('#single', 'aria-pressed'), 'true')
  await click('#spread')
  await click('#direction')
  await ready(1)
  assert.equal(await page.evaluate(() => window.saved.spread), undefined)
  await resize(599, 360)
  assert(await page.locator('#pageMode').isHidden())
  assert.equal(await page.getAttribute('#single', 'aria-pressed'), 'true')

  // A portrait tablet is wider than the mobile breakpoint but still single-page.
  await resize(820, 1180)
  await open({}, { mobile: true })
  assert(await page.locator('#pageMode').isHidden())
  await resize(1180, 820)
  assert.equal(await page.getAttribute('#single', 'aria-pressed'), 'true')
  await click('#spread')
  await click('#next')
  await checkSpread('3', '2')
  await checkPage(a6, 16, 31)
  await checkPage(a6, 32, 32, '#facing')
  await resize(820, 1180)
  await ready(2)
  assert(await page.locator('#pageMode').isHidden())
  await checkPage(a6, 16, 31)
  assert.deepEqual(errors, [])
  console.log('Reader tests passed')
} finally {
  await browser.close()
}
