import type { Node } from 'prosemirror-model'
import type { EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'

const symbols = /[―—]+|…+/gu
const symbolClass = (text: string) => (text[0] === '…' ? 'symbols' : 'symbols dash')
const cache = new WeakMap<Node, DecorationSet>()

// Inline decorations keep the source text, selection and individual caret stops intact.
export function symbolDecorations({ doc }: EditorState) {
  if (cache.has(doc)) return cache.get(doc)!
  const ranges: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isText || node.marks.some((mark) => mark.attrs.kind === 'combine')) return
    for (const match of node.text!.matchAll(symbols)) {
      const start = pos + match.index
      ranges.push(Decoration.inline(start, start + match[0].length, { class: symbolClass(match[0]) }))
    }
  })
  const decorations = DecorationSet.create(doc, ranges)
  cache.set(doc, decorations)
  return decorations
}

// DOMSerializer omits view decorations. Wrap the same runs before measuring pages.
export function wrapSymbols(fragment: DocumentFragment | HTMLElement) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode() as Text | null
  while (node) {
    const next = walker.nextNode() as Text | null
    let end = 0
    if (!node.parentElement!.closest('.combine, rt')) {
      for (const match of node.data.matchAll(symbols)) {
        const span = document.createElement('span')
        span.className = symbolClass(match[0])
        span.textContent = match[0]
        if (match.index > end) node.before(node.data.slice(end, match.index))
        node.before(span)
        end = match.index + match[0].length
      }
      if (end === node.length) node.remove()
      else if (end) node.deleteData(0, end)
    }
    node = next
  }
  return fragment
}
