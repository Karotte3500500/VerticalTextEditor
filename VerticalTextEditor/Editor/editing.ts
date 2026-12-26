import { EditorView } from 'prosemirror-view'
import { Slice } from 'prosemirror-model'
import type { Tab } from './document.ts'
import { annotationRange, decorate, parse, type AnnotationKind } from './model.ts'
import { symbolDecorations } from './symbols.ts'
import { $, dialog } from './ui.ts'
import { call } from './bridge.ts'

interface Editing {
  keydown(view: EditorView, event: KeyboardEvent): boolean
  active(): boolean
  editable(): boolean
  changed(): void
}

export function mountEditor(tab: Tab, { keydown, active, editable, changed }: Editing) {
  // The view owns the preedit text. Keep UI work and file writes outside
  // the composition, including when candidate selection takes several seconds.
  let composing = false
  let beforeComposition = tab.state.doc
  return new EditorView($('edit'), {
    state: tab.state,
    decorations: symbolDecorations,
    handleKeyDown: keydown,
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
          if (active() && !composing && !tab.state.doc.eq(beforeComposition)) changed()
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
        if (text && editable()) {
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

export async function annotate(view: EditorView, kind: AnnotationKind | null) {
  if (view.composing) return
  const range = annotationRange(view.state)
  let reading = ''
  let base
  if (kind === 'ruby') {
    const result = await dialog(
      'ルビを編集',
      [
        ['base', '親文字', view.state.doc.textBetween(range.from, range.to), { required: true }],
        ['reading', '読み', range.reading || '', { required: true }],
      ],
      [['ok', '適用', 'primary']],
    )
    if (!result) return
    reading = result.reading
    base = result.base
  }
  view.dispatch(decorate(view.state, range, kind, reading, base))
  view.focus()
}
