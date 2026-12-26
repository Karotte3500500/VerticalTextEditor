import type { Root, Entry, Settings } from './contracts.ts'
import type { Hit, AnnotationKind } from './model.ts'
import { symbolDecorations, wrapSymbols } from './symbols.ts'
import { caretControls } from './caret.ts'
import { manuscriptZoom } from './zoom.ts'
import { setupSidebarResize } from './sidebar.ts'
import { fullscreen, revealControls, setFullscreen } from './fullscreen.ts'
import { EditorView } from 'prosemirror-view'
import { DOMSerializer, Slice } from 'prosemirror-model'
import { TextSelection } from 'prosemirror-state'
import { undo, redo } from 'prosemirror-history'
import { annotationRange, decorate, matches, parse, schema } from './model.ts'
import { $, setDisabled, button, call, dialog, element, icon, label, notify } from './ui.ts'
import { Tab } from './document.ts'
import { measure, pageRange, positionPage } from './pages.ts'
import { fitScale, formats, pageLayout, paperBox, readerDefaults, validRatio } from './layout.ts'

const compact = window.matchMedia('(max-width:760px)')
const small = () => compact.matches
const leaf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const join = (path: string, name: string) => (path ? path + '/' + name : name)
const under = (file: string, path: string) => file === path || file.startsWith(path + '/')
const defaults = {
  ...readerDefaults,
  theme: 'beige',
  vertical: true,
  chars: 40,
  lines: 16,
  size: 20,
  spacing: 1.95,
  font: '',
  autosave: false,
}
const settings: Settings = { ...defaults }
let root: Root | undefined,
  current: Tab | undefined,
  view: EditorView | null = null,
  reading = false,
  busy = false
let tabs: Tab[] = [],
  drafts: string[] = [],
  searchId = 0,
  selectedDir = ''
let expanded = new Set<string>(),
  folders = new Map<string, Entry[]>()
let paper: ReturnType<typeof paperBox> | null = null,
  pageCuts = [0, 0],
  renderId = 0,
  countTimer: ReturnType<typeof setTimeout>
const byPath = (path: string) => tabs.find((t) => t.path === path)
const save = (tab = current) => {
  if (tab && (tab !== current || !view?.composing)) return tab.save(call, status)
}
const editor = () => current && !reading && !busy

const caret = caretControls($('scroll'), () => (editor() ? view : null), settings, () => zoom.editor.scale)
const zoom = manuscriptZoom(() => fitPage(false), caret)

function status() {
  $('tabs').replaceChildren()
  for (const t of tabs) {
    const tab = element('div', '', 'tab' + (current === t ? ' active' : ''))
    const select = button('', () => activate(t))
    select.append(element('span', (t.dirty ? '● ' : '') + leaf(t.path), 'name'))
    select.title = t.path
    const close = button('', () =>
      transact(async () => {
        if (await settle([t])) detach([t])
      }),
    )
    close.title = '閉じる ' + t.path
    close.append(icon('close'))
    tab.append(select, close)
    $('tabs').append(tab)
  }
  $('tabs').querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  $('status').textContent = !current
    ? '原稿未選択'
    : current.pending
      ? '保存中…'
      : current.failed
        ? '保存失敗・未保存'
        : current.dirty
          ? '未保存'
          : '保存済み'
  $('status').classList.toggle('dirty', !!current?.dirty)
  $('filename').textContent = current?.path || ''
  setDisabled('save', !current?.dirty || busy)
  setDisabled('mode', !current)
  $('tools').hidden = !current || reading
  $('empty').hidden = !!current
  $('hint').textContent = root
    ? '左の一覧から原稿を選ぶか、新しく作成できます。'
    : '原稿のフォルダーを開いて、執筆を始めましょう。'
  $('begin').textContent = root ? '新しい原稿' : 'フォルダーを開く'
  for (const id of ['newFile', 'newDir', 'search']) setDisabled(id, !root)
  $('recover').hidden = !drafts.length
  $('recover').textContent = '復旧データを確認（' + drafts.length + '）'
  if (current) {
    setDisabled('undo', !undo(current.state))
    setDisabled('redo', !redo(current.state))
  }
}

function count() {
  clearTimeout(countTimer)
  $('count').textContent = current
    ? [...current.state.doc.textContent].length.toLocaleString('ja-JP') + ' 字'
    : ''
}

function applyLayout() {
  if (!reading) setFullscreen(false)
  caret.reset()
  const { size, spacing, chars, lines, vertical, font } = settings
  document.documentElement.dataset.theme = settings.theme
  document.body.classList.toggle('vertical', vertical)
  const css = document.body.style
  css.setProperty('--measure', chars * size + 'px')
  css.setProperty('--size', size + 'px')
  css.setProperty('--leading', Math.round(size * spacing) + 'px')
  css.setProperty(
    '--family',
    (font ? JSON.stringify(font) + ',' : '') + '"Yu Mincho","Noto Serif CJK JP","Hiragino Mincho ProN",serif',
  )
  $('layout').textContent = chars + ' 字詰' + (reading ? ' × ' + lines + ' 行' : '')
  label('direction', vertical ? '縦書き' : '横書き')
  label('mode', reading ? '編集' : '閲覧')
  $('scroll').hidden = !current || reading
  $('reader').hidden = $('pages').hidden = !current || !reading
  status()
  zoom.refresh()
  zoom.sizeFrame()
  if (reading && current) paginate()
}

compact.addEventListener('change', () => {
  if (reading && !fullscreen && small()) $('sidebar').hidden = true
})

const mobileLandscape = window.matchMedia('(orientation: landscape) and (min-width: 600px)')
let mobile = false
let spread = false

function updatePageMode() {
  $('pageMode').hidden = mobile && !mobileLandscape.matches
  if ($('pageMode').hidden) spread = false
  $('single').setAttribute('aria-pressed', String(!spread))
  $('spread').setAttribute('aria-pressed', String(spread))
  $('facing').hidden = !spread
  if (!spread) $('facingText').replaceChildren()
  if (reading && current && paper) showPage(current.page)
}

function selectPageMode(value: boolean) {
  if (spread === value) return
  spread = value
  updatePageMode()
  if (!mobile) {
    settings.spread = spread
    call('settings', { value: settings }).catch((error) => notify(error.message))
  }
}

$('single').onclick = () => selectPageMode(false)
$('spread').onclick = () => selectPageMode(true)
mobileLandscape.addEventListener('change', () => {
  if (mobile) updatePageMode()
})

// Resize only the finished pages, including when the sidebar opens or closes.
let readerArea: DOMRectReadOnly | undefined
new ResizeObserver(([entry]) => {
  readerArea = entry.contentRect
  fitPage()
}).observe($('reader'))

function fitPage(alignToStart = true) {
  if (!reading || !paper || !readerArea?.width || !readerArea.height) return
  const gap = spread ? Math.min(8, readerArea.width / 10) : 0
  const width = spread ? (readerArea.width - gap) / 2 : readerArea.width
  const scale = fitScale(paper, width, readerArea.height) * zoom.reader.scale
  const reader = $('reader').style
  reader.columnGap = gap + 'px'
  reader.setProperty('--page-width', paper.width * scale + 'px')
  reader.setProperty('--page-height', paper.height * scale + 'px')
  reader.setProperty('--page-scale', String(scale))
  // Keep hairlines visible when the whole typeset page is scaled down.
  reader.setProperty('--dash-thickness', Math.max(1, 1 / scale) + 'px')
  reader.visibility = 'visible'
  if (alignToStart && zoom.reader.scale > 1) {
    // The first sheet in a spread may be on either side of an empty slot.
    const box = $('reader')
    const page = $('page')
    const left = settings.vertical
      ? page.offsetLeft + page.offsetWidth - box.clientWidth
      : page.offsetLeft
    box.scrollTo(left, 0)
  }
}

function showPage(number: number) {
  if (!current || !paper) return
  const total = pageCuts.length - 1
  current.page = Math.max(0, Math.min(total - 1, number))
  const [first, last] = pageRange(current.page, total, spread)
  positionPage($('pageText'), $('book'), paper, pageCuts, first, settings.vertical)
  const facing = $('facingText')
  $('facing').classList.toggle('unpaired', first === last)
  if (first !== last) {
    // Reuse the same typeset text and measured cuts for both views.
    if (!facing.firstElementChild) {
      const copy = $('book').cloneNode(true) as HTMLElement
      copy.removeAttribute('id')
      facing.append(copy)
    }
    positionPage(facing, facing.firstElementChild as HTMLElement, paper, pageCuts, last, settings.vertical)
  } else {
    $('facing').querySelector('.folio')!.textContent = ''
  }
  const range = first === last ? first + 1 : `${first + 1}–${last + 1}`
  $('pageNo').textContent = range + ' / ' + total
  setDisabled('previous', first === 0)
  setDisabled('next', last === total - 1)
  $('previous').onclick = () => showPage(first - (spread ? 2 : 1))
  $('next').onclick = () => showPage(last + 1)
  fitPage()
}

async function paginate() {
  if (!current) return
  const id = ++renderId
  const cancelled = () => id !== renderId || !current || !reading
  const book = $('book')
  const layout = pageLayout(settings)
  paper = null
  $('reader').style.visibility = 'hidden'
  $('reader').style.setProperty('--page-scale', '1')
  $('facingText').replaceChildren()
  book.style.transform = 'none'
  book.style.setProperty('--size', layout.size + 'px')
  book.style.setProperty('--measure', layout.measure + 'px')
  book.style.setProperty('--leading', layout.leading + 'px')
  $('pageNo').textContent = '組版中…'
  setDisabled('previous', true)
  setDisabled('next', true)
  const fragment = DOMSerializer.fromSchema(schema).serializeFragment(current.state.doc.content)
  book.replaceChildren(wrapSymbols(fragment))
  await document.fonts.ready
  if (cancelled()) return
  const cuts = await measure(book, layout.vertical, layout.leading, layout.lines, cancelled)
  if (cuts && !cancelled()) {
    pageCuts = cuts
    paper = paperBox(layout, cuts)
    showPage(current.page)
  }
}

function switchMode() {
  if (!current || !view || busy || view.composing) return
  reading = !reading
  $('findForm').hidden = true
  applyLayout()
  if (!reading) {
    $('book').replaceChildren()
    $('facingText').replaceChildren()
    view.focus()
  }
}

function activate(tab?: Tab) {
  if (view?.composing && !busy) return
  if (current !== tab) {
    if (reading) {
      $('book').replaceChildren()
      $('facingText').replaceChildren()
    }
    if (current) current.scroll = [$('scroll').scrollLeft, $('scroll').scrollTop]
    view?.destroy()
    current = tab
    view = null
    $('findForm').hidden = true
    if (!tab) reading = false
    else {
      // The view owns the preedit text. Keep UI work and file writes outside
      // the composition, including when candidate selection takes several seconds.
      let composing = false
      let beforeComposition = tab.state.doc
      const changed = () => {
        if (tab.dirty) tab.schedule(call, settings.autosave, save)
        status()
        clearTimeout(countTimer)
        countTimer = setTimeout(count, 100)
      }
      view = new EditorView($('edit'), {
        state: tab.state,
        decorations: symbolDecorations,
        handleKeyDown: caret.keydown,
        attributes: { spellcheck: 'false', lang: 'ja', autocapitalize: 'off', 'aria-label': '本文' },
        handleDOMEvents: {
          compositionstart: () => {
            composing = true
            beforeComposition = tab.state.doc
            if (tab.backupTimer) tab.backup(call)
            tab.stop()
            return false
          },
          compositionend: () => {
            composing = false
            queueMicrotask(() => {
              if (current === tab && !composing && !tab.state.doc.eq(beforeComposition)) changed()
            })
            return false
          },
          drop: (_, e) => {
            e.preventDefault()
            return true
          },
          paste: (v, e) => {
            e.preventDefault()
            const text = e.clipboardData?.getData('text/plain')
            if (text && editor()) {
              const content = parse(text.replace(/\r\n?/g, '\n')).content
              v.dispatch(v.state.tr.replaceSelection(new Slice(content, 1, 1)).scrollIntoView())
            }
            return true
          },
        },
        dispatchTransaction(this: EditorView, tr) {
          tab.state = tab.state.apply(tr)
          this.updateState(tab.state)
          if (tr.docChanged && !composing) changed()
        },
      })
    }
    count()
    applyLayout()
    if (tab) $('scroll').scrollTo(...tab.scroll)
  }
  renderTree()
  if (tab && small()) $('sidebar').hidden = true
  if (tab && !reading && !small())
    requestAnimationFrame(() => {
      if (current === tab && !busy) view?.focus()
    })
}

async function openFile(path: string, hit?: Hit) {
  let tab = byPath(path)
  if (!tab) {
    if (drafts.includes(path)) return recover(path)
    const file = await call('read', { path })
    tab = byPath(path)
    if (!tab) {
      tab = new Tab(path, file)
      tabs.push(tab)
    }
  }
  if (hit) reading = false
  activate(tab)
  if (hit) {
    applyLayout()
    jump(hit)
  }
}

function detach(closing: Tab[]) {
  tabs = tabs.filter((t) => !closing.includes(t))
  if (current && closing.includes(current)) activate(tabs.at(-1))
  status()
}

// Block edits while a destructive action waits for a decision or pending writes.
async function transact(action: () => Promise<void>) {
  if (busy || $('dialog').open || view?.composing) return
  busy = true
  document.querySelector('main')!.inert = true
  document.querySelector('header')!.inert = true
  try {
    await action()
  } finally {
    busy = false
    document.querySelector('main')!.inert = false
    document.querySelector('header')!.inert = false
    status()
  }
}

async function settle(targets: Tab[]) {
  for (const t of targets) {
    t.stop()
    if (t.pending) await t.pending
    if (!t.dirty) continue
    await t.backup(call)
    const answer = await dialog(
      '変更を保存しますか？',
      [t.path],
      [
        ['save', '保存', 'primary'],
        ['discard', '破棄', 'danger'],
      ],
    )
    if (!answer) return false
    if (answer.action === 'save') await save(t)
    else {
      await call('discard', { path: t.path })
      detach([t])
    }
  }
  return true
}

window.requestClose = () =>
  transact(async () => {
    if (await settle([...tabs])) call('quit')
  })
window.suspendEditor = () =>
  Promise.all(tabs.filter((t) => t !== current || !view?.composing).map((t) => t.backup(call)))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) window.suspendEditor()
})

async function recover(path: string) {
  const choice = await dialog(
    '未保存の原稿があります',
    [path, '復旧しても、保存するまで元のファイルは変更されません。'],
    [
      ['open', '復旧', 'primary'],
      ['discard', '破棄', 'danger'],
    ],
  )
  if (!choice) return
  if (choice.action === 'discard') {
    if (!(await dialog('復旧データを削除しますか？', [path], [['yes', '削除', 'danger']]))) return
    await call('discard', { path })
  } else {
    const file = await call('recover', { path })
    const tab = new Tab(path, file, true)
    tabs.push(tab)
    activate(tab)
  }
  drafts = drafts.filter((x) => x !== path)
  status()
}

async function loadRoot(value: Root | null) {
  if (!value) return
  ++searchId
  detach([...tabs])
  root = value
  drafts = root.drafts
  expanded.clear()
  selectedDir = ''
  folders = new Map([['', root.items]])
  $('root').textContent = root.name || '原稿フォルダー'
  $('sidebar').hidden = false
  endSearch()
  renderTree()
  status()
  if (root.warning) notify(root.warning)
  for (const path of [...drafts]) await recover(path)
}

function pick() {
  return transact(async () => {
    if (!(await settle([...tabs]))) return
    await loadRoot(await call('pick'))
  })
}

function renderTree() {
  if (!root) return
  const tree = $('tree')
  tree.replaceChildren()
  const branch = (dir: string, depth: number) => {
    for (const { name, folder } of folders.get(dir) || []) {
      const path = join(dir, name)
      const active = folder ? selectedDir === path : current?.path === path
      const row = element('div', '', active ? 'entry active' : 'entry')
      row.style.paddingLeft = Math.min(70, depth * 14) + 'px'
      const select = button('', async () => {
        selectedDir = folder ? path : dir
        if (!folder) return transact(() => openFile(path))
        if (expanded.has(path)) expanded.delete(path)
        else {
          folders.set(path, await call('list', { path }))
          expanded.add(path)
        }
        renderTree()
      })
      if (folder) select.append(icon(expanded.has(path) ? 'down' : 'right'))
      select.append(icon(folder ? 'folder' : 'file'), element('span', name, 'name'))
      select.title = path
      const menu = button('•••', () => transact(() => manage(path, folder)))
      menu.title = name + ' の操作'
      row.append(select, menu)
      tree.append(row)
      if (expanded.has(path)) branch(path, depth + 1)
    }
  }
  branch('', 0)
}

async function refresh(dir = '') {
  folders.clear()
  expanded.clear()
  selectedDir = dir
  let path = ''
  folders.set('', await call('list', { path }))
  if (dir)
    for (const part of dir.split('/')) {
      path = join(path, part)
      folders.set(path, await call('list', { path }))
      expanded.add(path)
    }
  endSearch()
  renderTree()
}

async function chooseFolder(initial: string, exclude?: string) {
  let path = initial
  while (true) {
    const children = (await call('list', { path })).filter((e) => e.folder && join(path, e.name) !== exclude)
    const options = [['', 'このフォルダー']]
    if (path) options.push(['..', '↑ 親フォルダー'])
    for (const e of children) options.push([e.name, '↳ ' + e.name])
    const result = await dialog(
      '保存先を選択',
      ['/' + path, ['dir', 'フォルダー', '', { items: options }]],
      [['ok', '選択', 'primary']],
    )
    if (!result) return null
    if (!result.dir) return path
    path = result.dir === '..' ? parent(path) : join(path, result.dir)
  }
}

async function create(folder: boolean, dir = selectedDir): Promise<void> {
  const choice = await dialog(
    folder ? '新規フォルダー' : '新規原稿',
    ['作成先　/' + dir, ['name', '名前', folder ? '新しいフォルダー' : '無題.txt', { required: true }]],
    [
      ['create', '作成', 'primary'],
      ['choose', '作成先を変更'],
    ],
  )
  if (!choice) return
  if (choice.action === 'choose') {
    const target = await chooseFolder(dir)
    if (target !== null) await create(folder, target)
    return
  }
  if (/[\\/]/.test(choice.name)) throw Error('名前に区切り文字は使用できません。')
  const path = join(dir, choice.name)
  await call('create', { path, folder })
  await refresh(dir)
  if (!folder) await openFile(path)
}

async function manage(path: string, folder: boolean) {
  const options = [
    ['rename', '改名'],
    ['move', '移動'],
    ['delete', '削除', 'danger'],
  ]
  if (folder) options.unshift(['file', '原稿を作成'], ['dir', 'フォルダーを作成'])
  const choice = await dialog(path, [], options)
  if (!choice) return
  const action = choice.action
  if (action === 'file' || action === 'dir') return create(action === 'dir', path)
  if (drafts.some((x) => under(x, path))) throw Error('先に復旧データを確認してください。')
  const affected = tabs.filter((t) => under(t.path, path))
  if (action === 'delete') {
    if (
      !(await dialog(
        '削除しますか？',
        [path, folder ? '中の原稿もすべて削除されます。' : '元に戻せません。'],
        [['yes', '削除', 'danger']],
      ))
    )
      return
    if (!(await settle(affected))) return
    await call('delete', { path })
    detach(affected)
    await refresh(parent(path))
    return
  }
  let to
  if (action === 'rename') {
    const result = await dialog(
      '名前の変更',
      [['name', '新しい名前', leaf(path), { required: true }]],
      [['ok', '変更', 'primary']],
    )
    if (!result) return
    if (/[\\/]/.test(result.name)) throw Error('名前に区切り文字は使用できません。')
    to = join(parent(path), result.name)
  } else {
    const dir = await chooseFolder(parent(path), path)
    if (dir === null) return
    to = join(dir, leaf(path))
  }
  if (path === to || !(await settle(affected))) return
  await call('move', { path, to })
  for (const t of affected) t.path = to + t.path.slice(path.length)
  await refresh(parent(to))
}

function jump(hit?: Hit) {
  if (!current || !view || !hit) return
  const selection = TextSelection.create(current.state.doc, hit.from, hit.to)
  view.dispatch(current.state.tr.setSelection(selection).scrollIntoView())
  view.focus()
  requestAnimationFrame(() => {
    if (!view) return
    const r = view.coordsAtPos(view.state.selection.from)
    const area = $('scroll').getBoundingClientRect()
    $('scroll').scrollBy(r.left - area.left - area.width / 2, r.top - area.top - area.height / 2)
  })
}

function find(step: number) {
  if (!current) return
  const hits = matches(current.state.doc, $('query').value)
  const from = current.state.selection.from
  let i = step > 0 ? hits.findIndex((x) => x.from > from) : hits.filter((x) => x.from < from).length - 1
  if (i < 0) i = step > 0 ? 0 : hits.length - 1
  $('found').textContent = hits.length ? i + 1 + '/' + hits.length : '0 件'
  jump(hits[i])
}

function endSearch() {
  ++searchId
  $('tree').hidden = false
  $('results').hidden = true
  $('hits').replaceChildren()
}

async function searchAll(query: string) {
  const id = ++searchId
  let count = 0,
    skipped = 0
  $('progress').textContent = '検索中…'
  $('hits').replaceChildren()
  async function visit(dir: string): Promise<void> {
    const items = await call('list', { path: dir })
    for (const entry of items) {
      if (id !== searchId) return
      const path = join(dir, entry.name)
      if (entry.folder) {
        await visit(path)
        continue
      }
      let doc
      try {
        doc = byPath(path)?.state.doc || parse((await call('read', { path })).text)
      } catch {
        ++skipped
        continue
      }
      if (id !== searchId) return
      const found = matches(doc, query)
      for (let index = 0; index < found.length; index++) {
        const hit = found[index]
        const result = button('', () =>
          transact(async () => {
            await openFile(path)
            if (current?.path !== path) return
            if (reading) {
              reading = false
              applyLayout()
            }
            jump(matches(current.state.doc, query)[index])
          }),
        )
        result.append(element('b', path), hit.excerpt)
        $('hits').append(result)
        if (++count % 100 === 0) {
          await new Promise(requestAnimationFrame)
          if (id !== searchId) return
        }
      }
    }
  }
  await visit('')
  if (id === searchId)
    $('progress').textContent = count + ' 件' + (skipped ? '（読込不可 ' + skipped + ' 件）' : '')
}

async function annotate(kind: AnnotationKind | null) {
  if (!current || !view || !editor() || view.composing) return
  const range = annotationRange(current.state)
  let reading = ''
  let base
  if (kind === 'ruby') {
    const result = await dialog(
      'ルビを編集',
      [
        ['base', '親文字', current.state.doc.textBetween(range.from, range.to), { required: true }],
        ['reading', '読み', range.reading || '', { required: true }],
      ],
      [['ok', '適用', 'primary']],
    )
    if (!result) return
    reading = result.reading
    base = result.base
  }
  view.dispatch(decorate(current.state, range, kind, reading, base))
  view.focus()
}

function configurePaper(inputs: Record<string, HTMLInputElement | HTMLSelectElement>) {
  const { pageFormat, ratioWidth, ratioHeight, size } = inputs
  if (!(ratioWidth instanceof HTMLInputElement && ratioHeight instanceof HTMLInputElement))
    throw Error('Missing ratio inputs')
  pageFormat.closest('label')!.before(element('h3', '閲覧モード'))
  size.closest('label')!.before(element('h3', '編集モード'))
  const ratio = element('div', '', 'ratio')
  const width = ratioWidth.closest('label')!
  const height = ratioHeight.closest('label')!
  width.before(ratio)
  ratio.append(width, '：', height)

  const update = () => {
    const custom = pageFormat.value === 'custom'
    ratio.hidden = ratioWidth.disabled = ratioHeight.disabled = !custom
    ratioWidth.setCustomValidity('')
    ratioHeight.setCustomValidity('')
    if (custom && !validRatio(ratioWidth.valueAsNumber, ratioHeight.valueAsNumber)) {
      const invalid = ratioWidth.valueAsNumber > 0 ? ratioHeight : ratioWidth
      invalid.setCustomValidity('横幅と高さには比率を計算できる正の数を入力してください。')
    }
  }
  pageFormat.onchange = ratioWidth.oninput = ratioHeight.oninput = update
  update()
}

async function preferences() {
  const ratio = { type: 'number', step: 'any', required: true }
  const number = (min: number, max: number, step = 1) => ({ type: 'number', min, max, step, required: true })
  const result = await dialog(
    '組版と保存',
    [
      [
        'theme',
        'テーマ',
        settings.theme,
        {
          items: [
            ['light', 'ライト'],
            ['dark', 'ダーク'],
            ['beige', 'ベージュ'],
          ],
        },
      ],
      ['chars', '一行の字数', settings.chars, number(5, 200)],
      ['lines', '一頁の行数', settings.lines, number(1, 100)],
      ['font', 'フォント', settings.font, { placeholder: '明朝（自動）' }],
      [
        'pageFormat',
        'ページの判型',
        settings.pageFormat,
        {
          items: [
            ...formats.map(([key, label, width, height]) => [key, label + '  ' + width + '：' + height]),
            ['custom', 'カスタム'],
          ],
        },
      ],
      ['ratioWidth', '横幅', settings.ratioWidth, ratio],
      ['ratioHeight', '高さ', settings.ratioHeight, ratio],
      ['size', '文字サイズ (px)', settings.size, number(10, 64)],
      ['spacing', '行の高さ（倍）', settings.spacing, number(1.5, 4, 0.05)],
      ['autosave', '自動保存（入力停止後 2.2 秒）', settings.autosave, { type: 'checkbox' }],
    ],
    [['apply', '適用', 'primary']],
    configurePaper,
  )
  if (!result) return
  const { action: _, ...values } = result
  if (!result.autosave) for (const tab of tabs) clearTimeout(tab.saveTimer)
  Object.assign(settings, values)
  applyLayout()
  if (current && view && editor() && !view.composing) view.dispatch(current.state.tr.scrollIntoView())
  await call('settings', { value: settings })
}

$('settings').onclick = preferences
$('pick').onclick = pick
$('begin').onclick = () => (root ? transact(() => create(false)) : pick())
$('recover').onclick = () =>
  transact(async () => {
    for (const path of [...drafts]) await recover(path)
  })
$('newDir').onclick = () => transact(() => create(true))
$('newFile').onclick = () => transact(() => create(false))
$('menu').onclick = () => ($('sidebar').hidden = !$('sidebar').hidden)
$('stage').addEventListener('pointerdown', () => {
  if (!fullscreen && small()) $('sidebar').hidden = true
})
$('save').onclick = () => save()
$('mode').onclick = switchMode
$('direction').onclick = async () => {
  settings.vertical = !settings.vertical
  applyLayout()
  if (current && view && editor() && !view.composing) view.dispatch(current.state.tr.scrollIntoView())
  await call('settings', { value: settings })
}
for (const id of ['ruby', 'dots', 'combine', 'remove'] as const)
  $(id).onclick = () => annotate(id === 'remove' ? null : id)
for (const [id, cmd] of [
  ['undo', undo],
  ['redo', redo],
] as const)
  $(id).onclick = () => {
    if (current && view && editor()) {
      cmd(current.state, view.dispatch)
      view.focus()
    }
  }
$('tools').onmousedown = (e) => e.preventDefault()
$('find').onclick = () => {
  if (!current) return
  if (reading) switchMode()
  $('findForm').hidden = false
  $('query').focus()
  $('query').select()
}
$('findForm').onsubmit = (e) => {
  e.preventDefault()
  find(1)
}
$('prevHit').onclick = () => find(-1)
$('endFind').onclick = () => {
  $('findForm').hidden = true
  view?.focus()
}
$('search').onclick = () => {
  $('sidebar').hidden = false
  $('results').hidden = $('tree').hidden
  $('tree').hidden = !$('tree').hidden
  if ($('results').hidden) endSearch()
  else $('allQuery').focus()
}
$('allForm').onsubmit = (e) => {
  e.preventDefault()
  searchAll($('allQuery').value)
}
$('endSearch').onclick = endSearch

document.addEventListener(
  'keydown',
  (e) => {
    if (!(e.target instanceof Element) || e.isComposing || busy || $('dialog').open) return
    const key = e.key.toLowerCase()
    if (reading && (key === 'f11' || (fullscreen && key === 'escape'))) {
      e.preventDefault()
      if (!e.repeat) setFullscreen(!fullscreen)
      return
    }
    if (fullscreen && key === 'tab') revealControls()
    if (e.ctrlKey || e.metaKey) {
      if (key === 'f' || key === 'w') setFullscreen(false)
      if (editor() && !e.target.closest('input,.ProseMirror') && ['z', 'y'].includes(key)) {
        e.preventDefault()
        $(key === 'y' || e.shiftKey ? 'redo' : 'undo').click()
      }
      if (key === 's') {
        e.preventDefault()
        save()
      }
      if (key === 'f') {
        e.preventDefault()
        $(e.shiftKey ? 'search' : 'find').click()
      }
      if (key === 'w' && current) {
        e.preventDefault()
        $('tabs').querySelector<HTMLButtonElement>('.active button:last-child')?.click()
      }
      if (key === 'r') e.preventDefault()
    }
    if (key === 'f5') e.preventDefault()
    if (key === 'escape' && !$('findForm').hidden) $('endFind').click()
    if (reading && !e.target.matches('input, #sidebarResize')) {
      if (key === 'pagedown' || key === (settings.vertical ? 'arrowleft' : 'arrowright')) $('next').click()
      if (key === 'pageup' || key === (settings.vertical ? 'arrowright' : 'arrowleft')) $('previous').click()
    }
  },
  true,
)
$('scroll').addEventListener(
  'wheel',
  (e) => {
    const box = $('scroll')
    if (
      settings.vertical &&
      !e.ctrlKey &&
      !e.shiftKey &&
      !e.deltaX &&
      box.scrollHeight <= box.clientHeight + 1 &&
      box.scrollWidth > box.clientWidth
    ) {
      e.preventDefault()
      box.scrollLeft -= e.deltaY * (e.deltaMode === 1 ? settings.size : 1)
    }
  },
  { passive: false },
)

let initialized = false
window.startEditor = async () => {
  if (initialized || typeof window.invokeCSharpAction !== 'function') return
  initialized = true
  $('sidebar').hidden = small()
  applyLayout()
  const result = await call('init')
  document.body.classList.toggle('webkitgtk', !!result.linux)
  if (result.settings) Object.assign(settings, JSON.parse(result.settings))
  setupSidebarResize(settings)
  mobile = !!result.mobile
  if (mobile) delete settings.spread
  spread = settings.spread === true
  updatePageMode()
  if (!formats.some(([key]) => key === settings.pageFormat) && settings.pageFormat !== 'custom')
    settings.pageFormat = readerDefaults.pageFormat
  if (!validRatio(settings.ratioWidth, settings.ratioHeight))
    Object.assign(settings, readerDefaults)
  if (result.error) notify(result.error)
  applyLayout()
  const recent = result.root
  if (recent) await transact(() => loadRoot(recent))
}

// Some backends install the bridge after the navigation event or before
// this script is evaluated. Whichever side becomes ready last can start it.
const startedAt = performance.now()
function waitForBridge() {
  if (initialized) return
  if (typeof window.invokeCSharpAction === 'function') {
    window.startEditor()
  } else if (performance.now() - startedAt < 15000) {
    setTimeout(waitForBridge, 100)
  } else {
    notify('WebView と通信できません。アプリを再起動してください。')
  }
}
window.addEventListener('load', waitForBridge, { once: true })
