// Only the public WebView contract and the rendered UI are shared with the two versions.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'

const [baseline, candidate, output, mode] = process.argv.slice(2)
assert(baseline && candidate && output && process.env.CHROME, 'Specify old HTML, new HTML, output directory and CHROME')
const versions = await Promise.all([baseline, candidate].map(file => readFile(file, 'utf8')))
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--disable-partial-raster'],
})
const sample = [
  'タワー「雪」――……。｜東京《とうきょう》と奇跡［＃「奇跡」に傍点］12［＃「12」は縦中横］',
  '', '雪'.repeat(39) + '、雪。「空」', '［＃未対応］<script>bad()</script>',
  ...Array.from({length: 43}, (_, i) => i === 11 ? '｜明日《あしたというながいよみ》' : '雪の夜。' + i), '',
].join('\n')

declare global {
 interface Window {
  trace: { request: { op: string }; value: unknown }[]
  savedText?: string
 }
}
async function start(page: Page, html: string, text: string, theme = 'beige') {
  await page.setContent(html)
  await page.evaluate(async ({text, theme}) => {
    const host = window
    const files: Record<string,string> = { 'A.txt': text, 'B.md': '探す雪\n' }
    const items = Object.keys(files).map(name => ({name,folder:false}))
    host.trace = []
    host.invokeCSharpAction = raw => {
      const {id, ...request} = JSON.parse(raw)
      const {op, path, file} = request
      let value: unknown = null
      switch (op) {
        case 'init':
          value = {settings: JSON.stringify({theme}), root:{name:'作品',items,drafts:[]}}
          break
        case 'list': value = items; break
        case 'read': value = {text:files[path],bom:true,newline:'\r\n'}; break
        case 'save': files[path] = host.savedText = file.text; break
        case 'backup': case 'settings': case 'fullscreen': break
        default: throw Error(op)
      }
      host.trace.push({request, value})
      queueMicrotask(() => host.respond(id,value))
    }
    await host.startEditor()
    await document.fonts.ready
  }, {text, theme})
}

const viewport = {width:1200, height:1050}
async function scenario(html: string, dir: string, theme: string) {
  const page = await browser.newPage({viewport})
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  const data: Record<string,unknown> = {}
  const click = (selector:string) => page.locator(selector).click()
  const press = (key:string) => page.keyboard.press(key)
  async function record(name:string, photo = false) {
    await page.mouse.move(2, 2)
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
    })
    data[name] = await page.evaluate(() => {
      const selection = getSelection()!
      const boxes = [...document.querySelectorAll('#sidebar,#page,#facing,.pageText,#book,.ProseMirror,p')].map(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return [el.getBoundingClientRect().toJSON(), getComputedStyle(el).clipPath,
          ...Array.from(range.getClientRects(), r => r.toJSON())]
      })
      return {
        boxes, text:document.body.innerText,
        selected:[String(selection),selection.anchorOffset,selection.focusOffset,
          selection.rangeCount && selection.getRangeAt(0).getBoundingClientRect().toJSON()],
        scroll:[document.getElementById('scroll')!.scrollLeft,document.getElementById('scroll')!.scrollTop],
      }
    })
    if (photo) await page.screenshot({path:join(dir,theme+'-'+name+'.png'),animations:'disabled',caret:'hide'})
  }
  // Separate the edits by observed backup completion. Rendering alone may
  // take more or less than the 300 ms backup interval on a busy machine.
  const backedUp = (count: number) => page.waitForFunction(expected =>
    window.trace.filter(({request}) => request.op === 'backup').length === expected, count)
  await start(page,html,sample,theme)
  await click('#tree [title="A.txt"]')
  await record('vertical', true)
  if (theme === 'beige') {
    await press('Control+Home')
    await press('Shift+ArrowDown')
    await record('select')
    await click('#dots')
    await page.waitForSelector('.ProseMirror p:first-child .dots:nth-child(1)')
    await backedUp(1)
    await record('marked')
    await click('#undo')
    await backedUp(2)
    await record('undo')
    await click('#redo')
    await backedUp(3)
    await record('redo')
    await press('Control+End')
    await page.keyboard.insertText('追記')
    await backedUp(4)
    await click('#tree [title="B.md"]')
    await record('other')
    await click('#tree [title="A.txt"]')
    await press('Control+f')
    await page.fill('#query','雪')
    await page.press('#query','Enter')
    await record('search')
    await click('#endFind')
    await click('#save')
    await page.waitForFunction(() => window.savedText?.endsWith('追記'))
    await click('#search')
    await page.fill('#allQuery','探す')
    await page.press('#allQuery','Enter')
    await page.waitForSelector('#hits button')
    await record('global')
    await click('#endSearch')
  }
  await click('#direction')
  await record('horizontal',true)
  await click('#mode')
  const ready = () => page.waitForFunction(() => document.getElementById('pageNo')!.textContent!.includes(' / '))
  await ready()
  await record('single',true)
  await click('#next')
  await click('#spread')
  await record('spread',true)
  await click('#direction')
  await ready()
  await record('verticalSpread',true)
  if (theme === 'beige') {
    await click('#fullscreen')
    await page.setViewportSize({width:930,height:640})
    await page.mouse.move(420,300)
    await click('#zoomIn')
    await record('zoom',true)
    await press('Escape')
    await record('restored')
  }
  data.trace = await page.evaluate(() => window.trace)
  assert.deepEqual(errors,[])
  await page.close()
  await writeFile(join(dir,theme+'.json'),JSON.stringify(data,null,2))
}

async function measure(html: string) {
  const page = await browser.newPage({viewport})
  const text = Array(2000).fill('雪'.repeat(30)).join('\n')
  const times: Record<string,number> = {}
  let last = performance.now()
  async function lap(name:string) {
    await page.evaluate(() => new Promise(requestAnimationFrame))
    const now = performance.now()
    times[name] = now-last
    last = now
  }
  await start(page,html,text)
  await lap('start')
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('#tree button')!.click())
  await page.waitForFunction(() => document.querySelectorAll('.ProseMirror p').length === 2000)
  await lap('open')
  await page.keyboard.insertText('追記')
  await page.waitForFunction(() => document.getElementById('status')!.textContent === '未保存')
  await lap('edit')
  await page.keyboard.press('Control+End')
  await lap('scroll')
  await page.keyboard.press('Control+f')
  await page.fill('#query','追記')
  await page.press('#query','Enter')
  await page.waitForFunction(() => document.getElementById('found')!.textContent === '1/1')
  await lap('search')
  await page.keyboard.press('Control+s')
  await page.waitForFunction(() => window.savedText?.includes('追記'))
  await lap('save')
  await page.evaluate(() => document.getElementById('mode')!.click())
  await page.waitForFunction(() => document.getElementById('pageNo')!.textContent === '1 / 125')
  await lap('paginate')
  await page.evaluate(() => document.getElementById('next')!.click())
  assert.equal(await page.textContent('#pageNo'),'2 / 125')
  await lap('next')
  await page.close()
  return times
}

async function benchmark() {
  const runs: Record<string, number>[][] = [[],[]]
  for (let i = 0; i <= 7; ++i) {
    for (const v of i % 2 ? [0,1] : [1,0]) {
      const times = await measure(versions[v])
      if (i) runs[v].push(times)
    }
  }
  await writeFile(join(output,'times.json'),JSON.stringify(runs,null,2))
  const failed = []
  for (const key of Object.keys(runs[0][0])) {
    const [old, now] = runs.map(group => group.map(x => x[key]).sort((a,b) => a-b)[3])
    console.log(key, old.toFixed(1), now.toFixed(1), 'ms')
    if (now-old > Math.max(34, old*0.2)) failed.push(key)
  }
  assert.deepEqual(failed,[])
}

try {
  const dirs = ['baseline','candidate'].map(name => join(output,name))
  for (const dir of dirs) await mkdir(dir,{recursive:true})
  if (mode !== 'perf') {
    const {readdir} = await import('node:fs/promises')
    for (const [index,dir] of dirs.entries()) {
      assert.equal((await readdir(dir)).length,0,'Use a fresh output directory')
      for (const theme of ['beige','dark','light']) await scenario(versions[index],dir,theme)
    }
    const files = await readdir(dirs[0])
    assert.deepEqual(files.sort(),(await readdir(dirs[1])).sort())
    const changed = []
    for (const file of files) {
      const [a,b] = await Promise.all(dirs.map(dir => readFile(join(dir,file))))
      if (!a.equals(b)) changed.push(file)
    }
    assert.deepEqual(changed,[])
    console.log(files.length,'identical files')
  }
  if (mode !== 'visual') await benchmark()
} finally {
  await browser.close()
}
