import { call } from './bridge.ts'
import { $, icon, notify } from './ui.ts'

const pages = $('pages')
const toggle = $('fullscreen')
let hideTimer: ReturnType<typeof setTimeout>
let manualControls = false
export let fullscreen = false

export function revealControls() {
  if (!fullscreen) return
  pages.classList.add('revealed')
  if (manualControls) return
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => pages.classList.remove('revealed'), 3000)
}

function display(enabled: boolean) {
  fullscreen = enabled
  manualControls = false
  clearTimeout(hideTimer)
  pages.classList.remove('revealed')
  document.body.classList.toggle('fullscreen', enabled)
  const controls = enabled ? pages : document.querySelector('footer')!
  controls.append($('zoom'))
  toggle.title = enabled ? '全画面を解除' : '全画面表示'
  toggle.setAttribute('aria-label', toggle.title)
  toggle.replaceChildren(icon(enabled ? 'shrink' : 'expand'))
}

export function setFullscreen(enabled: boolean) {
  if (fullscreen === enabled || (enabled && pages.hidden)) return
  display(enabled)
  call('fullscreen', { value: enabled }).catch((error) => {
    if (enabled) display(false)
    notify(error)
  })
}

// Android's Back action has already restored the system bars.
window.exitReaderFullscreen = () => display(false)
toggle.onclick = () => setFullscreen(!fullscreen)
document.addEventListener('pointermove', (event) => {
  if (!manualControls && event.pointerType === 'mouse') revealControls()
})
pages.addEventListener('pointerdown', revealControls)
pages.addEventListener('focusin', revealControls)

$('reader').addEventListener('click', (event) => {
  if (!fullscreen || !window.getSelection()!.isCollapsed) return
  const box = $('reader').getBoundingClientRect()
  const x = (event.clientX - box.left) / box.width
  if (x >= 1 / 3 && x <= 2 / 3) {
    // An explicit choice takes precedence over mouse movement and the idle timer.
    manualControls = true
    clearTimeout(hideTimer)
    pages.classList.toggle('revealed')
    return
  }
  const next = (x < 1 / 3) === document.body.classList.contains('vertical')
  $(next ? 'next' : 'previous').click()
})
