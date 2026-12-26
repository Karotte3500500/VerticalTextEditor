import type { EditorView } from 'prosemirror-view'
import { TextSelection } from 'prosemirror-state'
import type { Documents, Transact } from './documents.ts'
import type { Tab } from './document.ts'
import { join } from './paths.ts'
import { matches, parse, type Hit } from './model.ts'
import { call } from './bridge.ts'
import { $, button, element } from './ui.ts'

interface SearchHost {
  documents: Documents
  activeTab(): Tab | undefined
  activeView(): EditorView | null
  beginFind(): void
  showEditor(): void
  transact: Transact
}

export function setupSearch({ documents, activeTab, activeView, beginFind, showEditor, transact }: SearchHost) {
  const { byPath, openFile } = documents
  let searchId = 0

  function jump(hit?: Hit) {
    const current = activeTab()
    const view = activeView()
    if (!current || !view || !hit) return
    const selection = TextSelection.create(current.state.doc, hit.from, hit.to)
    view.dispatch(current.state.tr.setSelection(selection).scrollIntoView())
    view.focus()
    requestAnimationFrame(() => {
      const view = activeView()
      if (!view) return
      const r = view.coordsAtPos(view.state.selection.from)
      const area = $('scroll').getBoundingClientRect()
      $('scroll').scrollBy(r.left - area.left - area.width / 2, r.top - area.top - area.height / 2)
    })
  }

  function find(step: number) {
    const current = activeTab()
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
              const current = activeTab()
              if (current?.path !== path) return
              showEditor()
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

  $('find').onclick = () => {
    if (!activeTab()) return
    beginFind()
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
    activeView()?.focus()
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

  return endSearch
}
