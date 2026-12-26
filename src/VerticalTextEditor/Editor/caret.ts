import type { EditorView } from 'prosemirror-view'
import type { Settings } from './contracts.ts'
interface Line { cross: number; stops: { pos: number; at: number }[] }
import { TextSelection } from 'prosemirror-state'

const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' })

// Coordinates follow the reading order: down the column, then to the left.
// Work in viewport coordinates so the same hit test works after scrolling.
function axes(vertical: boolean, rect: DOMRect) {
  return vertical
    ? { cross: -(rect.left + rect.right) / 2, start: rect.top, end: rect.bottom }
    : { cross: (rect.top + rect.bottom) / 2, start: rect.left, end: rect.right }
}

function linesOf(view: EditorView, index: number, vertical: boolean, leading: number) {
  const p = view.dom.children[index]
  const start = view.posAtDOM(p, 0)
  const bounds = p.getBoundingClientRect()
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const lines: Line[] = []
  let pos = start
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (node.parentElement!.closest('rt')) continue
    for (const { index, segment } of segmenter.segment(node.data)) {
      range.setStart(node, index)
      range.setEnd(node, index + segment.length)
      const box = axes(vertical, range.getBoundingClientRect())
      let line = lines.at(-1)
      if (!line || box.cross - line.cross > leading / 2) {
        line = { cross: box.cross, stops: [{ pos, at: box.start }] }
        lines.push(line)
      }
      pos += segment.length
      line.stops.push({ pos, at: box.end })
    }
  }
  if (lines.length) return lines
  const box = axes(vertical, bounds)
  return [{ cross: box.cross, stops: [{ pos, at: box.start }] }]
}

const nearest = <K extends string, T extends Record<K, number>>(items: T[], value: number, key: K) =>
  items.reduce((a, b) => (Math.abs(a[key] - value) < Math.abs(b[key] - value) ? a : b))

export function caretControls(scroll: HTMLElement, getView: () => EditorView | null, settings: Settings, getScale: () => number) {
  let goal: number | undefined, previous: TextSelection | undefined, down: PointerEvent | undefined
  const leading = () => Math.round(settings.size * settings.spacing) * getScale()
  function reset() {
    goal = previous = undefined
  }

  scroll.addEventListener(
    'pointerdown',
    (event) => {
      reset()
      down = event
    },
    true,
  )

  scroll.addEventListener('click', (event) => {
    const view = getView()
    if (
      !view ||
      view.composing ||
      !down ||
      event.button ||
      event.shiftKey ||
      event.detail > 1 ||
      Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 5
    )
      return
    const vertical = settings.vertical
    const cross = vertical ? -event.clientX : event.clientY
    const along = vertical ? event.clientY : event.clientX
    const paragraphs = view.dom.children
    const last = paragraphs[paragraphs.length - 1].getBoundingClientRect()
    let pos
    if (cross >= (vertical ? -last.left : last.bottom)) {
      pos = view.state.doc.content.size - 1
    } else {
      // Binary search only the clicked paragraph, including its trailing whitespace.
      let low = 0,
        high = paragraphs.length - 1
      while (low < high) {
        const mid = (low + high) >> 1
        const rect = paragraphs[mid].getBoundingClientRect()
        if (cross < (vertical ? -rect.left : rect.bottom)) high = mid
        else low = mid + 1
      }
      const line = nearest(linesOf(view, low, vertical, leading()), cross, 'cross')
      const end = line.stops.at(-1)!
      if (along < end.at && line.stops.length > 1) return
      pos = end.pos
    }
    view.focus()
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).scrollIntoView())
  })

  function keydown(view: EditorView, event: KeyboardEvent) {
    const key = event.key
    if (
      !settings.vertical ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.isComposing ||
      event.keyCode === 229 ||
      view.composing ||
      !key.startsWith('Arrow')
    ) {
      reset()
      return false
    }
    const { doc, selection } = view.state
    const { $head, head, anchor } = selection
    if (selection !== previous) reset()
    const forward = key === 'ArrowDown' || key === 'ArrowLeft'
    const step = forward ? 1 : -1
    const index = $head.index(0)
    let pos = head
    if (!$head.depth) {
      if (event.shiftKey) return false
      pos = forward ? doc.content.size - 1 : 1
      reset()
    } else if (!event.shiftKey && !selection.empty) {
      pos = forward ? selection.to : selection.from
      reset()
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      reset()
      const offset = $head.parentOffset
      const text = $head.parent.textContent
      if (forward && offset === text.length) {
        if (index + 1 < doc.childCount) pos += 2
      } else if (!forward && offset === 0) {
        if (index > 0) pos -= 2
      } else {
        const part = segmenter.segment(text).containing(forward ? offset : offset - 1)!
        pos = $head.start() + part.index + (forward ? part.segment.length : 0)
      }
    } else {
      const lines = linesOf(view, index, true, leading())
      const i = lines.findLastIndex((line) => line.stops[0].pos <= head)
      const stop = lines[i].stops.find((s) => s.pos === head)
      goal ??= stop?.at ?? lines[i].stops[0].at
      let target: Line | undefined = lines[i + step]
      if (!target && index + step >= 0 && index + step < doc.childCount) {
        target = linesOf(view, index + step, true, leading()).at(forward ? 0 : -1)
      }
      if (target) pos = nearest(target.stops, goal, 'at').pos
    }
    event.preventDefault()
    previous = TextSelection.create(doc, event.shiftKey ? anchor : pos, pos)
    view.dispatch(view.state.tr.setSelection(previous).scrollIntoView())
    return true
  }
  return { keydown, reset }
}
