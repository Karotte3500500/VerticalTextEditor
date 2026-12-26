import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

import { fileURLToPath } from 'node:url'
const base = fileURLToPath(new URL('../', import.meta.url))
const dir = base + 'src/VerticalTextEditor/Editor/'
const dest = process.argv[2] || 'src/VerticalTextEditor/obj/Editor.html'
const read = (file: string) => readFile(dir + file, 'utf8')
const result = await build({
  entryPoints: [dir + 'app.ts'],
  bundle: true,
  minify: true,
  write: false,
  target: ['chrome100', 'safari16'],
  legalComments: 'inline',
})
const packages = [
  'orderedmap',
  'rope-sequence',
  'w3c-keyname',
  ...['commands', 'history', 'keymap', 'model', 'state', 'transform', 'view'].map(
    (name) => 'prosemirror-' + name,
  ),
]
const notices = await Promise.all(
  packages.map(
    async (name) => name + '\n' + (await readFile(base + 'node_modules/' + name + '/LICENSE', 'utf8')),
  ),
)
notices.push((await read('OFL.txt')).replaceAll('--', '=='))
const styles = (await read('style.css'))
  .replace('FONT_DATA', await readFile(dir + 'vertical.woff', 'base64'))
  .replace('SYMBOL_DATA', await readFile(dir + 'symbols.woff', 'base64'))
  .replace('UPRIGHT_DATA', await readFile(dir + 'symbols-vertical.woff', 'base64'))
const html = (await read('index.html')).replace(
  '<!--code-->',
  () => '<!--\n' + notices.join('\n') + '\n-->\n<script>' + result.outputFiles[0].text + '</script>',
)
const css = await readFile(base + 'node_modules/prosemirror-view/style/prosemirror.css', 'utf8')
await mkdir(dirname(dest), { recursive: true })
await writeFile(dest, html.replace('/*styles*/', css + '\n' + styles))
