import type { paperBox } from './layout.ts'
// Measure the laid-out body text. Ruby readings are not separate text lines.
export function pageBounds(centers: number[], leading: number, lines: number, extent: number) {
  const cuts = [0]
  let last = -Infinity,
    count = 0
  for (const center of centers) {
    if (center - last < leading * 0.55) continue
    if (count && count % lines === 0) cuts.push((last + center) / 2)
    ++count
    last = center
  }
  cuts.push(extent)
  return cuts
}

export async function measure(book: HTMLElement, vertical: boolean, leading: number, lines: number, cancelled: () => boolean) {
  let bounds = book.getBoundingClientRect()
  const centers: number[] = []
  const readings: { start: number; end: number }[] = []
  function add(rect: DOMRect) {
    centers.push(
      vertical ? bounds.right - (rect.left + rect.right) / 2 : (rect.top + rect.bottom) / 2 - bounds.top,
    )
  }
  const range = document.createRange()
  const walker = document.createTreeWalker(book, NodeFilter.SHOW_TEXT)
  for (const p of book.children) if (!p.textContent) add(p.getBoundingClientRect())
  let processed = 0
  while (walker.nextNode()) {
    const node = walker.currentNode
    const rt = node.parentElement!.closest('rt')
    if (rt) {
      for (const rect of rt.getClientRects()) {
        const start = vertical ? bounds.right - rect.right : rect.top - bounds.top
        const end = vertical ? bounds.right - rect.left : rect.bottom - bounds.top
        readings.push({ start, end })
      }
    } else {
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) add(rect)
    }
    if (++processed % 500 === 0) {
      await new Promise(requestAnimationFrame)
      if (cancelled()) return
      // Resizing can move the page between batches without changing its layout.
      bounds = book.getBoundingClientRect()
    }
  }
  centers.sort((a, b) => a - b)
  const cuts = pageBounds(centers, leading, lines, vertical ? bounds.width : bounds.height)
  // Ruby sits above (or to the right of) its base and can extend beyond
  // the midpoint between body lines. Keep the whole reading on the next page.
  readings.sort((a, b) => a.start - b.start)
  let i = 0
  for (const { start, end } of readings) {
    while (i < cuts.length - 1 && cuts[i] < start) i++
    if (i < cuts.length - 1 && cuts[i] < end) cuts[i] = start
  }
  return cuts
}

// The first page stands alone. Keep the focused index separate from the pair.
export function pageRange(index: number, total: number, spread: boolean) {
  if (!spread || index === 0) return [index, index]
  const first = index % 2 ? index : index - 1
  return [first, Math.min(first + 1, total - 1)]
}

export function positionPage(viewport: HTMLElement, book: HTMLElement, paper: ReturnType<typeof paperBox>, pageCuts: number[], index: number, vertical: boolean) {
  const gutterOnRight = vertical === (index % 2 === 0)
  const sheet = viewport.parentElement!
  sheet.classList.toggle('leftPage', gutterOnRight)
  sheet.querySelector('.folio')!.textContent = String(index + 1)
  const left = gutterOnRight ? paper.side : paper.width - paper.side - paper.textWidth
  const text = viewport.style
  text.width = paper.width + 'px'
  text.height = paper.height + 'px'
  const start = pageCuts[index]
  const span = pageCuts[index + 1] - start
  // Clip across lines only, leaving room for hanging punctuation along the line.
  const right = paper.width - left - paper.textWidth
  text.clipPath = vertical
    ? `inset(0 ${right}px 0 ${paper.width - right - span}px)`
    : `inset(${paper.top}px 0 ${paper.height - paper.top - span}px 0)`
  book.style.top = paper.top + 'px'
  book.style.left = vertical ? 'auto' : left + 'px'
  book.style.right = vertical ? right + 'px' : 'auto'
  book.style.transform = vertical ? `translateX(${start}px)` : `translateY(${-start}px)`
}
