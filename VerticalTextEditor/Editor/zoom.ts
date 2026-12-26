interface Point { x: number; y: number }
import { $, setDisabled } from './ui.ts'

const minimum = 0.5
const maximum = 5

function pinchPoint([a, b]: TouchList) {
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
  }
}

export function manuscriptZoom(fitPage: () => void, caret: { reset(): void }) {
  const edit = $('edit')
  const frame = $('editFrame')
  const editor = { box: $('scroll'), content: edit, scale: 1 }
  const reader = { box: $('reader'), content: $('page'), scale: 1 }
  const active = () => (reader.box.hidden ? editor : reader)

  // A transform preserves the original line breaks. Size the scrollable frame
  // separately, since transforms alone never shrink the scrollable overflow.
  function sizeFrame() {
    if (editor.box.hidden) return
    const rect = edit.getBoundingClientRect()
    frame.style.width = rect.width + 'px'
    frame.style.height = rect.height + 'px'
  }
  new ResizeObserver(sizeFrame).observe(edit)

  function refresh() {
    const { scale } = active()
    $('zoom').hidden = editor.box.hidden && reader.box.hidden
    $('zoomReset').textContent = Math.round(scale * 100) + '%'
    setDisabled('zoomOut', scale === minimum)
    setDisabled('zoomIn', scale === maximum)
  }

  function change(value: number, point?: Point) {
    const target = active()
    const { box, content, scale } = target
    const next = Math.min(maximum, Math.max(minimum, Math.round(value * 100) / 100))
    if (box.hidden || next === scale) return
    const bounds = box.getBoundingClientRect()
    const before = content.getBoundingClientRect()
    let x = point?.x ?? bounds.left + bounds.width / 2
    const y = point?.y ?? bounds.top + bounds.height / 2
    // Keep the occupied sheet in view when the other half of a spread is blank.
    if (target === reader && $('facing').classList.contains('unpaired') && (x < before.left || x > before.right))
      x = before.left + before.width / 2
    target.scale = next
    if (target === editor) {
      caret.reset()
      edit.style.setProperty('--edit-scale', String(next))
      sizeFrame()
    } else {
      fitPage()
    }
    // Keep the same manuscript point under the fingers, including in RTL scroll containers.
    const after = content.getBoundingClientRect()
    const edge = target === editor && document.body.classList.contains('vertical') ? 'right' : 'left'
    box.scrollLeft += after[edge] + (x - before[edge]) * (next / scale) - x
    box.scrollTop += after.top + (y - before.top) * (next / scale) - y
    refresh()
  }

  $('zoom').addEventListener('mousedown', (event) => event.preventDefault())
  $('zoomOut').onclick = () => change(active().scale - 0.1)
  $('zoomIn').onclick = () => change(active().scale + 0.1)
  $('zoomReset').onclick = () => change(1)

  const shortcuts: Record<string, string> = { '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', '0': 'zoomReset' }
  document.addEventListener(
    'keydown',
    (event) => {
      if ((!event.ctrlKey && !event.metaKey) || event.isComposing || event.altKey) return
      const action = shortcuts[event.key]
      if (!action) return
      event.preventDefault()
      if (!$('dialog').open) $(action).click()
    },
    true,
  )

  document.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    if (!active().box.contains(event.target as Node) || !event.deltaY) return
    const delta = event.deltaMode === 0 ? event.deltaY : event.deltaY * 32
    change(active().scale * Math.exp(-delta / 500), { x: event.clientX, y: event.clientY })
  }, { passive: false })

  // GdkTouchpadGesturePhase: 0 begins a gesture, 1 updates its cumulative
  // scale. Keep the original target and anchor until the gesture ends.
  let touchpad: { box: HTMLElement; scale: number; point: Point } | null = null
  window.touchpadPinch = (phase, factor, x, y, width) => {
    const { box, scale } = active()
    if (phase === 1 && touchpad?.box === box && !box.hidden && !$('dialog').open)
      return change(touchpad.scale * factor, touchpad.point)

    touchpad = null
    if (phase !== 0 || box.hidden || $('dialog').open || width <= 0) return
    const ratio = window.innerWidth / width
    const point = { x: x * ratio, y: y * ratio }
    if (box.contains(document.elementFromPoint(point.x, point.y))) touchpad = { box, scale, point }
  }

  let pinch: { box: HTMLElement; scale: number; distance: number } | null = null
  const stage = $('stage')
  stage.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 2) return
    const { box, scale } = active()
    if (!Array.from(event.touches).every((touch) => box.contains(touch.target as Node))) return
    if (event.cancelable) event.preventDefault()
    const { distance } = pinchPoint(event.touches)
    if (distance) pinch = { box, distance, scale }
  }, { passive: false })
  stage.addEventListener('touchmove', (event) => {
    if (!pinch || event.touches.length !== 2 || pinch.box.hidden) return
    if (event.cancelable) event.preventDefault()
    const point = pinchPoint(event.touches)
    change(pinch.scale * point.distance / pinch.distance, point)
  }, { passive: false })
  function endPinch() {
    pinch = null
  }
  stage.addEventListener('touchend', endPinch)
  stage.addEventListener('touchcancel', endPinch)

  return { editor, reader, refresh, sizeFrame }
}
