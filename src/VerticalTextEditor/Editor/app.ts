import { createDocuments } from './documents.ts'
import { setupSearch } from './search.ts'
import { createWorkspace } from './workspace.ts'
import { leaf } from './paths.ts'
import { createSettings, preferences, validatePaper } from './settings.ts'
import { createReader } from './reader.ts'
import { mountEditor, annotate } from './editing.ts'
import { call, connect } from './bridge.ts'
import { caretControls } from './caret.ts'
import { manuscriptZoom } from './zoom.ts'
import { setupSidebarResize } from './sidebar.ts'
import { fullscreen, revealControls, setFullscreen } from './fullscreen.ts'
import type { EditorView } from 'prosemirror-view'
import { undo, redo } from 'prosemirror-history'
import { $, setDisabled, button, element, icon, label, notify } from './ui.ts'
import type { Tab } from './document.ts'

const compact = window.matchMedia('(max-width:760px)')
const small = () => compact.matches
const settings = createSettings()
let current: Tab | undefined,
  view: EditorView | null = null,
  reading = false,
  busy = false
let countTimer: ReturnType<typeof setTimeout>
const editor = () => !!current && !reading && !busy

const caret = caretControls($('scroll'), () => (editor() ? view : null), settings, () => zoom.editor.scale)
const reader = createReader(settings, () => current, () => reading, () => zoom.reader.scale)
const zoom = manuscriptZoom(() => reader.fitPage(false), caret)

const activeTab = () => current
const documents = createDocuments({ activeTab, activate, status, transact, composing: () => !!view?.composing })
const { save, settle, detach } = documents
const endSearch = setupSearch({
  documents, activeTab, activeView: () => view, transact,
  beginFind() { if (reading) switchMode() },
  showEditor() {
    if (reading) {
      reading = false
      applyLayout()
    }
  },
})
const workspace = createWorkspace({
  documents, activePath: () => current?.path, endSearch, status, transact,
})

function status() {
  $('tabs').replaceChildren()
  for (const t of documents.tabs) {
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
  $('hint').textContent = workspace.loaded
    ? '左の一覧から原稿を選ぶか、新しく作成できます。'
    : '原稿のフォルダーを開いて、執筆を始めましょう。'
  $('begin').textContent = workspace.loaded ? '新しい原稿' : 'フォルダーを開く'
  for (const id of ['newFile', 'newDir', 'search']) setDisabled(id, !workspace.loaded)
  $('recover').hidden = !documents.draftCount
  $('recover').textContent = '復旧データを確認（' + documents.draftCount + '）'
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
  if (reading && current) reader.paginate()
}

compact.addEventListener('change', () => {
  if (reading && !fullscreen && small()) $('sidebar').hidden = true
})

function switchMode() {
  if (!current || !view || busy || view.composing) return
  reading = !reading
  $('findForm').hidden = true
  applyLayout()
  if (!reading) {
    reader.clear()
    view.focus()
  }
}

function activate(tab?: Tab) {
  if (view?.composing && !busy) return
  if (current !== tab) {
    if (reading) {
      reader.clear()
    }
    if (current) current.scroll = [$('scroll').scrollLeft, $('scroll').scrollTop]
    view?.destroy()
    current = tab
    view = null
    $('findForm').hidden = true
    if (!tab) reading = false
    else {
      const changed = () => {
        if (tab.dirty) tab.schedule(call, settings.autosave, save)
        status()
        clearTimeout(countTimer)
        countTimer = setTimeout(count, 100)
      }
      view = mountEditor(tab, {
        keydown: caret.keydown,
        active: () => current === tab,
        editable: editor,
        changed,
      })
    }
    count()
    applyLayout()
    if (tab) $('scroll').scrollTo(...tab.scroll)
  }
  workspace.renderTree()
  if (tab && small()) $('sidebar').hidden = true
  if (tab && !reading && !small())
    requestAnimationFrame(() => {
      if (current === tab && !busy) view?.focus()
    })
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

async function settingsChanged() {
  applyLayout()
  if (current && view && editor() && !view.composing) view.dispatch(current.state.tr.scrollIntoView())
  await call('settings', { value: settings })
}

$('settings').onclick = async () => {
  const values = await preferences(settings)
  if (!values) return
  if (!values.autosave) for (const tab of documents.tabs) tab.cancelAutosave()
  Object.assign(settings, values)
  await settingsChanged()
}
$('menu').onclick = () => ($('sidebar').hidden = !$('sidebar').hidden)
$('stage').addEventListener('pointerdown', () => {
  if (!fullscreen && small()) $('sidebar').hidden = true
})
$('save').onclick = () => save()
$('mode').onclick = switchMode
$('direction').onclick = async () => {
  settings.vertical = !settings.vertical
  await settingsChanged()
}
for (const id of ['ruby', 'dots', 'combine', 'remove'] as const)
  $(id).onclick = () => {
    if (editor() && view) return annotate(view, id === 'remove' ? null : id)
  }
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

connect(async () => {
  $('sidebar').hidden = small()
  applyLayout()
  const result = await call('init')
  document.body.classList.toggle('webkitgtk', !!result.linux)
  if (result.settings) Object.assign(settings, JSON.parse(result.settings))
  setupSidebarResize(settings)
  reader.initialize(!!result.mobile)
  validatePaper(settings)
  if (result.error) notify(result.error)
  applyLayout()
  const recent = result.root
  if (recent) await transact(() => workspace.loadRoot(recent))
}, notify)
