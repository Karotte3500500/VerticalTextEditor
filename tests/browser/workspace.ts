// Run the same public UI scenario against the pinned and current editor bundles.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

declare global {
  interface Window {
    writes: string[]
    pendingList?: () => void
    pendingSave?: () => void
    deferList: boolean
    deferSave: boolean
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME })
try {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setContent(await readFile(process.argv[2] || 'src/VerticalTextEditor/obj/Editor.html', 'utf8'))
  await page.evaluate(async () => {
    const files = new Map([['A.txt', '雪'], ['B.txt', '月']])
    const items = () => Array.from(files.keys(), name => ({name, folder:false}))
    window.writes = []
    window.invokeCSharpAction = raw => {
      const {op, id, path, to, file} = JSON.parse(raw)
      const send = (value: unknown = null) => queueMicrotask(() => window.respond(id, value))
      switch (op) {
        case 'init': return send({ root:{name:'作品',items:items(),drafts:[]} })
        case 'read': return send({text:files.get(path),bom:false,newline:'\n'})
        case 'list':
          if (window.deferList) {
            window.deferList = false
            window.pendingList = () => send(items())
            return
          }
          return send(items())
        case 'backup': return send()
        case 'save':
          files.set(path, file.text)
          window.writes.push('save ' + path + ' ' + file.text)
          if (window.deferSave) {
            window.deferSave = false
            window.pendingSave = () => send()
            return
          }
          return send()
        case 'move':
          files.set(to, files.get(path)!)
          files.delete(path)
          window.writes.push('move ' + path + ' ' + to)
          return send()
        case 'create':
          files.set(path, '')
          window.writes.push('create ' + path)
          return send()
        case 'delete':
          files.delete(path)
          window.writes.push('delete ' + path)
          return send()
        default: throw Error(op)
      }
    }
    await window.startEditor()
    await window.startEditor()
  })
  const click = (selector: string) => page.locator(selector).click()
  const action = (value: string) => click('#actions [value="' + value + '"]')
  const insert = async (text: string) => {
    await page.locator('.ProseMirror').focus()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(text)
  }
  const writes = () => page.evaluate(() => window.writes)
  await click('#tree [title="A.txt"]')
  await insert('山')
  await page.evaluate(() => { window.deferSave = true })
  await click('#save')
  await page.waitForFunction(() => !!window.pendingSave)
  // Keep the two insertions in separate ProseMirror history groups.
  await page.waitForTimeout(600)
  await insert('川')
  await page.evaluate(() => window.pendingSave!())
  await page.waitForFunction(() => document.getElementById('status')!.textContent === '未保存')
  assert.deepEqual(await writes(), ['save A.txt 雪山'])

  await click('#tree [title="B.txt"]')
  await insert('星')
  await click('#undo')
  assert.equal(await page.textContent('.ProseMirror'), '月')
  await click('#tree [title="A.txt"]')
  assert.equal(await page.textContent('.ProseMirror'), '雪山川')
  await click('#undo')
  assert.equal(await page.textContent('.ProseMirror'), '雪山')
  await click('#redo')
  assert.equal(await page.textContent('.ProseMirror'), '雪山川')
  await click('#tree [title="B.txt"]')
  await click('#redo')
  assert.equal(await page.textContent('.ProseMirror'), '月星')

  // Return an old folder listing only after the next search has finished.
  await click('#search')
  await page.evaluate(() => { window.deferList = true })
  await page.fill('#allQuery','月')
  await page.press('#allQuery','Enter')
  await page.waitForFunction(() => !!window.pendingList)
  await page.fill('#allQuery','山川')
  await page.press('#allQuery','Enter')
  await page.waitForSelector('#hits button')
  await page.evaluate(() => window.pendingList!())
  assert.equal(await page.textContent('#hits'), 'A.txt雪山川')
  await click('#hits button')
  await page.waitForFunction(() => document.getElementById('filename')!.textContent === 'A.txt' && !document.querySelector('main')!.inert)
  await page.locator('.ProseMirror').focus()
  assert.equal(await page.evaluate(() => String(getSelection())), '山川')
  await click('#endSearch')

  const rename = async () => {
    await click('[title="A.txt の操作"]')
    await action('rename')
    await page.fill('[name=name]', 'C.txt')
    await action('ok')
    await page.waitForSelector('#actions [value=save]')
  }
  await rename()
  await click('#actions button:first-child')
  assert.deepEqual(await writes(), ['save A.txt 雪山'])
  await rename()
  await action('save')
  await page.waitForSelector('#tree [title="C.txt"]')
  assert.equal(await page.textContent('#filename'), 'C.txt')
  await click('#newFile')
  await page.fill('[name=name]', 'D.md')
  await action('create')
  await click('[title="D.md の操作"]')
  await action('delete')
  await action('yes')
  await page.waitForSelector('#tree [title="D.md"]', {state:'detached'})
  assert.deepEqual(await writes(), [
    'save A.txt 雪山', 'save A.txt 雪山川', 'move A.txt C.txt', 'create D.md', 'delete D.md',
  ])
  assert.deepEqual(errors, [])
  console.log('Workspace tests passed')
} finally {
  await browser.close()
}
