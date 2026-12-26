import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'

const browser = await chromium.launch({ executablePath: process.env.CHROME, headless: true })
const page = await browser.newPage({ viewport: { width: 1200, height: 1050 } })
page.setDefaultTimeout(40000)
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => console.log(m.text()))
const html = await readFile('src/VerticalTextEditor/obj/Editor.html', 'utf8')
try {
  await page.setContent(html)
  await page.evaluate(() => {
    window.files = {
      '一.txt':
        '｜狐塚雪《こづかゆき》と奇跡［＃「奇跡」に傍点］の12［＃「12」は縦中横］月。\n\n' +
        '雪'.repeat(80) +
        '\n<script>bad()</script>',
      '二.md': Array(33).fill('本文').join('\n'),
    }
    const items = Object.keys(window.files).map((name) => ({ name, folder: false }))
    window.invokeCSharpAction = (envelope) => {
      const { op, id, path, file, value } = JSON.parse(envelope)
      let result: unknown = null
      if (op === 'init') result = { root: { items, name: '作品集', drafts: [] } }
      if (op === 'settings') window.savedSettings = value
      if (op === 'read') result = { text: window.files[path], bom: false, newline: '\n' }
      if (op === 'list') result = items
      if (op === 'backup') window.draft = file.text
      if (op === 'save' && window.fail) return queueMicrotask(() => window.respond(id, null, '保存エラー'))
      if (op === 'save') window.files[path] = file.text
      queueMicrotask(() => window.respond(id, result))
    }
    // Simulate a WebView that installs the message API after load.
  })
  const click = (sel: string) => page.locator(sel).click()
  const body = page.locator('.ProseMirror')
  const check = async (sel: string, expected: string) =>
    page.waitForFunction(([s, v]) => document.querySelector(s)!.textContent === v, [sel, expected])
  await click('[title="一.txt"]')
  assert.equal(await body.locator('rt').textContent(), 'こづかゆき')
  assert.equal(await body.locator('.combine').textContent(), '12')
  assert.equal(await body.locator('.dots').textContent(), '奇跡')
  assert.equal(await body.locator('script').count(), 0)
  const rect = () =>
    body
      .locator('p')
      .nth(2)
      .evaluate((p) => {
        if (!(p instanceof HTMLElement)) throw Error("Expected paragraph")
        return [p.offsetWidth, p.offsetHeight]
      })
  assert.deepEqual(await rect(), [78, 800])
  await click('#direction')
  assert.deepEqual(await rect(), [800, 78])
  await click('#direction')
  await click('#settings')
  await page.fill('[name="chars"]', '30')
  await click('#actions .primary')
  await check('#layout', '30 字詰')
  assert.deepEqual(await rect(), [117, 600])
  assert.equal(await page.textContent('#status'), '保存済み')
  await click('#mode')
  await check('#pageNo', '1 / 1')
  await click('#mode')
  await body.focus()
  await page.keyboard.press('Control+End')
  const client = await page.context().newCDPSession(page)
  await client.send('Input.imeSetComposition', { text: 'にほん', selectionStart: 3, selectionEnd: 3 })
  await client.send('Input.insertText', { text: '日本' })
  await check('#status', '未保存')
  await page.keyboard.press('Control+s')
  await check('#status', '保存済み')
  assert((await page.evaluate(() => window.files['一.txt'])).endsWith('日本'))
  await page.keyboard.press('Shift+ArrowUp')
  await page.keyboard.press('Control+f')
  await page.fill('#query', '日本')
  await page.press('#query', 'Enter')
  await click('#ruby')
  await page.fill('[name="reading"]', 'にほん')
  await click('#actions .primary')
  await click('#save')
  await check('#status', '保存済み')
  assert((await page.evaluate(() => window.files['一.txt'])).endsWith('｜日本《にほん》'))
  await click('#tree [title="二.md"]')
  await click('#mode')
  await check('#pageNo', '1 / 3')
  await click('#next')
  await check('#pageNo', '2 / 3')
  await click('#settings')
  await page.fill('[name="lines"]', '20')
  await click('#actions .primary')
  await check('#pageNo', '2 / 2')
  await page.press('#sidebarResize', 'Home')
  assert.equal((await page.locator('#sidebar').boundingBox())!.width, 200)
  await click('#search')
  await page.fill('#allQuery', '日本')
  await page.press('#allQuery', 'Enter')
  await click('#hits button')
  assert.equal(await page.textContent('#filename'), '一.txt')
  assert.equal(await body.locator('rt').count(), 2)
  await click('#endSearch')
  await body.focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('追記')
  await page.waitForFunction(() => window.draft?.endsWith('追記'))
  await click('#tree [title="二.md"]')
  await click('#tree [title="一.txt"]')
  await page.press('#sidebarResize', 'Enter')
  await check('#status', '未保存')
  await page.evaluate(() => { window.fail = true })
  await click('#save')
  await check('#status', '保存失敗・未保存')
  await page.locator('#notice').waitFor({ state: 'visible' })
  assert.match((await page.textContent('#notice'))!, /保存エラー/)
  await click('#notice')
  await click('.tab.active button:last-child')
  await click('#actions button:first-child')
  assert((await body.textContent())!.endsWith('追記'))
  await page.evaluate(() => { window.fail = false })
  await click('#settings')
  await page.check('[name="autosave"]')
  await click('#actions .primary')
  // The dialog's close handler applies the settings after the click.
  await page.waitForFunction(() => window.savedSettings?.autosave === true)
  await body.focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.insertText('自動保存')
  await page.waitForFunction(() => window.files['一.txt'].endsWith('追記自動保存'))
  await check('#status', '保存済み')
  const before = await page.evaluate(() => window.files['一.txt'])
  await client.send('Input.imeSetComposition', { text: 'ゆき', selectionStart: 2, selectionEnd: 2 })
  await page.waitForTimeout(2600)
  assert.equal(await page.evaluate(() => window.files['一.txt']), before)
  await client.send('Input.insertText', { text: '雪' })
  await page.waitForFunction(() => window.files['一.txt'].endsWith('自動保存雪'))
  await page.evaluate(() => {
    window.files['長編.txt'] = Array(2000).fill('雪'.repeat(30)).join('\n')
    window.invokeCSharpAction = (envelope) => {
      const { op, id } = JSON.parse(envelope)
      const result = op === 'pick' ? {
        name:'長編', items:[{name:'長編.txt',folder:false}], drafts:['長編.txt']
      } : { text:window.files['長編.txt'], bom:false, newline:'\n' }
      queueMicrotask(() => window.respond(id, result))
    }
  })
  await click('#pick')
  await click('#actions .primary')
  await check('#status', '未保存')
  await click('#mode')
  await check('#pageNo', '1 / 100')
  await click('#direction')
  await check('#pageNo', '1 / 100')
  await click('#mode')
  assert.equal(await body.locator('p').count(), 2000)
  await page.setViewportSize({ width: 360, height: 720 })
  await click('#menu')
  assert((await page.locator('#save').boundingBox())!.x < 320)
  assert.equal(await page.locator('#notice').isVisible(), false)
  assert.deepEqual(errors.filter((error) => error !== '保存エラー'), [])
  console.log('Browser tests passed')
} catch (e) {
  console.error(await page.locator('body').innerText())
  throw e
} finally {
  await browser.close()
}
