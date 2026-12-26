interface Format { vertical?: boolean; pageFormat?: string; ratioWidth?: number; ratioHeight?: number }
export const formats: [string, string, number, number][] = [
  ['a6', '文庫判（A6）', 105, 148],
  ['shinsho', '新書判', 103, 182],
  ['shiroku', '四六判', 127, 188],
  ['b6', 'B6判', 128, 182],
  ['a5', 'A5判', 148, 210],
]

export const readerDefaults = { pageFormat: 'a6', ratioWidth: 105, ratioHeight: 148 }

export function validRatio(width?: number, height?: number) {
  return (
    width !== undefined && height !== undefined && Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0 &&
    Number.isFinite(width / height) && Number.isFinite(height / width)
  )
}

export function pageRatio({ pageFormat, ratioWidth, ratioHeight }: Format) {
  if (pageFormat === 'custom' && validRatio(ratioWidth, ratioHeight)) return ratioWidth! / ratioHeight!
  const [, , width, height] = formats.find(([key]) => key === pageFormat) ?? formats[0]
  return width / height
}

// Typeset in whole CSS pixels per full-width character. Only the finished
// page is scaled, so viewport dimensions never influence line breaks.
const size = 32
const minLeading = size * 1.875
const maxLeading = size * 2.375
const outer = 0.08
const inner = 0.10
const usable = 1 - outer - inner

export function pageLayout(settings: Format & { chars: number; lines: number; vertical: boolean }) {
  const { chars, lines, vertical } = settings
  const ratio = pageRatio(settings)
  const measure = chars * size
  const crossPerInline = vertical ? ratio : 1 / ratio
  const leading = Math.max(minLeading, Math.min(maxLeading, Math.floor(measure * crossPerInline / lines)))
  return { size, measure, leading, vertical, lines, ratio }
}

// Allow room for unusually tall lines (e.g. ruby in a fallback font).
// All pages use the same box, including a partially filled final page.
export function paperBox(layout: ReturnType<typeof pageLayout>, cuts: number[]) {
  const { measure, leading, vertical, lines, ratio } = layout
  let extent = lines * leading
  for (let i = 1; i < cuts.length; i++) extent = Math.max(extent, cuts[i] - cuts[i - 1])
  const textWidth = vertical ? extent : measure
  const textHeight = vertical ? measure : extent
  const height = Math.max(textHeight, textWidth / ratio) / usable
  const width = height * ratio
  const top = height * outer + (height * usable - textHeight) / 2
  const side = width * outer + (width * usable - textWidth) / 2
  return { width, height, top, side, extent, textWidth }
}

export function fitScale(paper: ReturnType<typeof paperBox>, width: number, height: number) {
  return Math.min(width / paper.width, height / paper.height)
}
