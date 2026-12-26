import { DOMSerializer } from 'prosemirror-model'
import type { Tab } from './document.ts'
import type { Settings } from './contracts.ts'
import { schema } from './model.ts'
import { wrapSymbols } from './symbols.ts'
import { call } from './bridge.ts'
import { $, setDisabled, notify } from './ui.ts'
import { fitScale, pageLayout, paperBox } from './layout.ts'
import { measure, pageRange, positionPage } from './pages.ts'

export function createReader(
  settings: Settings,
  activeTab: () => Tab | undefined,
  isReading: () => boolean,
  scaleFactor: () => number,
) {
  let paper: ReturnType<typeof paperBox> | null = null,
    pageCuts = [0, 0],
    renderId = 0
  const mobileLandscape = window.matchMedia('(orientation: landscape) and (min-width: 600px)')
  let mobile = false
  let spread = false

  function updatePageMode() {
    $('pageMode').hidden = mobile && !mobileLandscape.matches
    if ($('pageMode').hidden) spread = false
    $('single').setAttribute('aria-pressed', String(!spread))
    $('spread').setAttribute('aria-pressed', String(spread))
    $('facing').hidden = !spread
    if (!spread) $('facingText').replaceChildren()
    const current = activeTab()
    if (isReading() && current && paper) showPage(current.page)
  }

  function selectPageMode(value: boolean) {
    if (spread === value) return
    spread = value
    updatePageMode()
    if (!mobile) {
      settings.spread = spread
      call('settings', { value: settings }).catch((error) => notify(error.message))
    }
  }

  $('single').onclick = () => selectPageMode(false)
  $('spread').onclick = () => selectPageMode(true)
  mobileLandscape.addEventListener('change', () => {
    if (mobile) updatePageMode()
  })

  // Fitting the page can remove temporary scrollbars after leaving fullscreen.
  // Observe the stable outer box and subtract the reader's symmetric padding.
  let readerArea: { width: number; height: number } | undefined
  new ResizeObserver(([entry]) => {
    const { inlineSize, blockSize } = entry.borderBoxSize[0]
    readerArea = {
      width: Math.max(0, inlineSize - 2 * entry.contentRect.x),
      height: Math.max(0, blockSize - 2 * entry.contentRect.y),
    }
    fitPage()
  }).observe($('reader'), { box: 'border-box' })

  function fitPage(alignToStart = true) {
    if (!isReading() || !paper || !readerArea?.width || !readerArea.height) return
    const gap = spread ? Math.min(8, readerArea.width / 10) : 0
    const width = spread ? (readerArea.width - gap) / 2 : readerArea.width
    const scale = fitScale(paper, width, readerArea.height) * scaleFactor()
    const reader = $('reader').style
    reader.columnGap = gap + 'px'
    reader.setProperty('--page-width', paper.width * scale + 'px')
    reader.setProperty('--page-height', paper.height * scale + 'px')
    reader.setProperty('--page-scale', String(scale))
    // Keep hairlines visible when the whole typeset page is scaled down.
    reader.setProperty('--dash-thickness', Math.max(1, 1 / scale) + 'px')
    reader.visibility = 'visible'
    if (alignToStart && scaleFactor() > 1) {
      // The first sheet in a spread may be on either side of an empty slot.
      const box = $('reader')
      const page = $('page')
      const left = settings.vertical
        ? page.offsetLeft + page.offsetWidth - box.clientWidth
        : page.offsetLeft
      box.scrollTo(left, 0)
    }
  }

  function showPage(number: number) {
    const current = activeTab()
    if (!current || !paper) return
    const total = pageCuts.length - 1
    current.page = Math.max(0, Math.min(total - 1, number))
    const [first, last] = pageRange(current.page, total, spread)
    positionPage($('pageText'), $('book'), paper, pageCuts, first, settings.vertical)
    const facing = $('facingText')
    $('facing').classList.toggle('unpaired', first === last)
    if (first !== last) {
      // Reuse the same typeset text and measured cuts for both views.
      if (!facing.firstElementChild) {
        const copy = $('book').cloneNode(true) as HTMLElement
        copy.removeAttribute('id')
        facing.append(copy)
      }
      positionPage(facing, facing.firstElementChild as HTMLElement, paper, pageCuts, last, settings.vertical)
    } else {
      $('facing').querySelector('.folio')!.textContent = ''
    }
    const range = first === last ? first + 1 : `${first + 1}–${last + 1}`
    $('pageNo').textContent = range + ' / ' + total
    setDisabled('previous', first === 0)
    setDisabled('next', last === total - 1)
    $('previous').onclick = () => showPage(first - (spread ? 2 : 1))
    $('next').onclick = () => showPage(last + 1)
    fitPage()
  }

  async function paginate() {
    const current = activeTab()
    if (!current) return
    const id = ++renderId
    const cancelled = () => id !== renderId || current !== activeTab() || !isReading()
    const book = $('book')
    const layout = pageLayout(settings)
    paper = null
    $('reader').style.visibility = 'hidden'
    $('reader').style.setProperty('--page-scale', '1')
    $('facingText').replaceChildren()
    book.style.transform = 'none'
    book.style.setProperty('--size', layout.size + 'px')
    book.style.setProperty('--measure', layout.measure + 'px')
    book.style.setProperty('--leading', layout.leading + 'px')
    $('pageNo').textContent = '組版中…'
    setDisabled('previous', true)
    setDisabled('next', true)
    const fragment = DOMSerializer.fromSchema(schema).serializeFragment(current.state.doc.content)
    book.replaceChildren(wrapSymbols(fragment))
    await document.fonts.ready
    if (cancelled()) return
    const cuts = await measure(book, layout.vertical, layout.leading, layout.lines, cancelled)
    if (cuts && !cancelled()) {
      pageCuts = cuts
      paper = paperBox(layout, cuts)
      showPage(current.page)
    }
  }

  function initialize(isMobile: boolean) {
    mobile = isMobile
    if (mobile) delete settings.spread
    spread = settings.spread === true
    updatePageMode()
  }

  function clear() {
    $('book').replaceChildren()
    $('facingText').replaceChildren()
  }

  return { initialize, paginate, fitPage, clear }
}
