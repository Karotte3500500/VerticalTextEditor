import { call } from './bridge.ts'
import type { Settings } from './contracts.ts'
import { $, notify } from './ui.ts'

const initial = 255
const minimum = 200
const maximum = 560
const manuscriptMinimum = 480

export function setupSidebarResize(settings: Settings) {
  const sidebar = $('sidebar')
  const handle = $('sidebarResize')
  let drag: { id: number; x: number; width: number } | null = null
  let width: number
  if (!Number.isFinite(settings.sidebarWidth)) settings.sidebarWidth = initial
  handle.setAttribute('aria-valuemin', String(minimum))

  // A smaller window temporarily limits the displayed width, not the saved preference.
  function display(value: number) {
    const limit = Math.max(minimum, Math.min(maximum, window.innerWidth - manuscriptMinimum))
    width = Math.max(minimum, Math.min(limit, Math.round(value)))
    sidebar.style.setProperty('--sidebar-width', width + 'px')
    handle.setAttribute('aria-valuemax', String(limit))
    handle.setAttribute('aria-valuenow', String(width))
    handle.setAttribute('aria-valuetext', width + ' ピクセル')
  }

  function save() {
    if (width === settings.sidebarWidth) return
    settings.sidebarWidth = width
    call('settings', { value: settings }).catch(notify)
  }

  function restore() {
    drag = null
    display(settings.sidebarWidth!)
  }
  restore()
  window.addEventListener('resize', restore)

  handle.onpointerdown = (event) => {
    if (drag || event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, x: event.clientX, width }
  }
  handle.onpointermove = (event) => {
    if (event.pointerId === drag?.id) display(drag.width + event.clientX - drag.x)
  }
  handle.onpointerup = (event) => {
    if (event.pointerId !== drag?.id) return
    if (width !== drag.width) save()
    drag = null
  }
  handle.onlostpointercapture = (event) => {
    if (event.pointerId === drag?.id) restore()
  }
  handle.ondblclick = () => {
    display(initial)
    save()
  }
  handle.onkeydown = (event) => {
    if (drag || event.isComposing) return
    const next: Record<string, number> = { ArrowLeft: width - 10, ArrowRight: width + 10, Home: minimum, End: maximum, Enter: initial }
    if (!Object.hasOwn(next, event.key)) return
    event.preventDefault()
    const previous = width
    display(next[event.key])
    if (width !== previous) save()
  }
}
