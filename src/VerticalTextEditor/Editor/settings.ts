import type { Settings } from './contracts.ts'
import { formats, readerDefaults, validRatio } from './layout.ts'
import { dialog, element } from './ui.ts'

const defaults = {
  ...readerDefaults,
  theme: 'beige',
  vertical: true,
  chars: 40,
  lines: 16,
  size: 20,
  spacing: 1.95,
  font: '',
  autosave: false,
}

export function createSettings(): Settings {
  return { ...defaults }
}

export function validatePaper(settings: Settings) {
  if (!formats.some(([key]) => key === settings.pageFormat) && settings.pageFormat !== 'custom')
    settings.pageFormat = readerDefaults.pageFormat
  if (!validRatio(settings.ratioWidth, settings.ratioHeight))
    Object.assign(settings, readerDefaults)
}

function configurePaper(inputs: Record<string, HTMLInputElement | HTMLSelectElement>) {
  const { pageFormat, ratioWidth, ratioHeight, size } = inputs
  if (!(ratioWidth instanceof HTMLInputElement && ratioHeight instanceof HTMLInputElement))
    throw Error('Missing ratio inputs')
  pageFormat.closest('label')!.before(element('h3', '閲覧モード'))
  size.closest('label')!.before(element('h3', '編集モード'))
  const ratio = element('div', '', 'ratio')
  const width = ratioWidth.closest('label')!
  const height = ratioHeight.closest('label')!
  width.before(ratio)
  ratio.append(width, '：', height)

  const update = () => {
    const custom = pageFormat.value === 'custom'
    ratio.hidden = ratioWidth.disabled = ratioHeight.disabled = !custom
    ratioWidth.setCustomValidity('')
    ratioHeight.setCustomValidity('')
    if (custom && !validRatio(ratioWidth.valueAsNumber, ratioHeight.valueAsNumber)) {
      const invalid = ratioWidth.valueAsNumber > 0 ? ratioHeight : ratioWidth
      invalid.setCustomValidity('横幅と高さには比率を計算できる正の数を入力してください。')
    }
  }
  pageFormat.onchange = ratioWidth.oninput = ratioHeight.oninput = update
  update()
}

export async function preferences(settings: Settings) {
  const ratio = { type: 'number', step: 'any', required: true }
  const number = (min: number, max: number, step = 1) => ({ type: 'number', min, max, step, required: true })
  const result = await dialog(
    '組版と保存',
    [
      [
        'theme',
        'テーマ',
        settings.theme,
        {
          items: [
            ['light', 'ライト'],
            ['dark', 'ダーク'],
            ['beige', 'ベージュ'],
          ],
        },
      ],
      ['chars', '一行の字数', settings.chars, number(5, 200)],
      ['lines', '一頁の行数', settings.lines, number(1, 100)],
      ['font', 'フォント', settings.font, { placeholder: '明朝（自動）' }],
      [
        'pageFormat',
        'ページの判型',
        settings.pageFormat,
        {
          items: [
            ...formats.map(([key, label, width, height]) => [key, label + '  ' + width + '：' + height]),
            ['custom', 'カスタム'],
          ],
        },
      ],
      ['ratioWidth', '横幅', settings.ratioWidth, ratio],
      ['ratioHeight', '高さ', settings.ratioHeight, ratio],
      ['size', '文字サイズ (px)', settings.size, number(10, 64)],
      ['spacing', '行の高さ（倍）', settings.spacing, number(1.5, 4, 0.05)],
      ['autosave', '自動保存（入力停止後 2.2 秒）', settings.autosave, { type: 'checkbox' }],
    ],
    [['apply', '適用', 'primary']],
    configurePaper,
  )
  if (!result) return
  const { action: _, ...values } = result
  return values
}
