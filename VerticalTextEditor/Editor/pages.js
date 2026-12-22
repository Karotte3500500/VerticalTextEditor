// Measure the laid-out body text. Ruby readings are not separate text lines.
export function pageBounds(centers, leading, lines, extent) {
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

export async function measure(book, vertical, leading, lines, cancelled) {
  const bounds = book.getBoundingClientRect()
  const centers = []
  function add(rect) {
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
    if (node.parentElement.closest('rt')) continue
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) add(rect)
    if (++processed % 500 === 0) {
      await new Promise(requestAnimationFrame)
      if (cancelled()) return
    }
  }
  centers.sort((a, b) => a - b)
  return pageBounds(centers, leading, lines, vertical ? bounds.width : bounds.height)
}
