export const $ = (id) => document.getElementById(id)
export function element(tag, text, cls) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text) node.textContent = text
  return node
}

const icons = {
  panel: 'M3 4h18v16H3z M9 4v16',
  folder: 'M2 6h8l2 2h10v12H2z',
  dirPlus: 'M2 6h8l2 2h10v12H2z M9 14h6m-3-3v6',
  file: 'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8m-8 4h6',
  filePlus: 'M5 3h9l5 5v13H5z M14 3v6h5 M9 15h6m-3-3v6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  type: 'M3 7V4h12v3 M9 4v16m-3 0h6 M19 6v14m-3-3 3 3 3-3',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  expand: 'M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5',
  shrink: 'M4 9h5V4 M20 9h-5V4 M9 20v-5H4 M15 20v-5h5',
  settings:
    'M3 7h3m5 0h10M3 17h10m5 0h3 M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  save: 'M4 3h13l4 4v14H4z M8 3v6h8V3 M8 21v-8h9v8',
  close: 'M6 6l12 12M18 6 6 18',
  undo: 'M4 10h10a6 6 0 0 1 0 12 M9 5l-5 5 5 5',
  redo: 'M20 10H10a6 6 0 0 0 0 12 M15 5l5 5-5 5',
  down: 'M5 9l7 7 7-7',
  right: 'M9 5l7 7-7 7',
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', icons[name])
  svg.append(path)
  return svg
}
for (const el of document.querySelectorAll('[data-icon]')) {
  el.prepend(icon(el.dataset.icon))
  if (el.title && !el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.title)
}
export function label(id, text) {
  const el = $(id)
  el.replaceChildren(icon(el.dataset.icon), text)
}

export function notify(error) {
  $('notice').textContent = (error?.message || error) + '　×'
  $('notice').hidden = false
}
$('notice').onclick = () => ($('notice').hidden = true)
window.addEventListener('unhandledrejection', (e) => notify(e.reason))
window.addEventListener('error', (e) => notify(e.message))

export function button(text, action, cls) {
  const el = element('button', text, cls)
  el.type = 'button'
  el.onclick = action
  return el
}

export function dialog(title, fields, choices, configure) {
  const form = $('dialogForm'),
    modal = $('dialog')
  if (modal.open) return Promise.resolve(null)
  $('title').textContent = title
  $('fields').replaceChildren()
  $('actions').replaceChildren()
  const inputs = {}
  for (const field of fields) {
    if (typeof field === 'string') {
      $('fields').append(element('div', field))
      continue
    }
    const [key, name, value, opts = {}] = field
    const row = element('label', name)
    const input = (inputs[key] = element(opts.items ? 'select' : 'input'))
    if (opts.items) {
      for (const [id, title] of opts.items) input.add(new Option(title, id))
    } else {
      Object.assign(input, opts)
      if (opts.type === 'checkbox') input.checked = value
    }
    input.value = value
    input.name = key
    row.append(input)
    $('fields').append(row)
  }
  configure?.(inputs)
  const cancel = button('キャンセル', () => modal.close(''))
  $('actions').append(cancel)
  for (const [key, name, cls] of choices) {
    const submit = element('button', name, cls)
    submit.value = key
    $('actions').append(submit)
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    modal.close(e.submitter?.value || choices[0][0])
  }
  modal.returnValue = ''
  modal.showModal()
  const first = Object.values(inputs)[0]
  first?.focus()
  if (first?.type === 'text') first.select()
  return new Promise((resolve) => {
    modal.onclose = () => {
      if (!modal.returnValue) return resolve(null)
      const result = { action: modal.returnValue }
      for (const [key, input] of Object.entries(inputs)) {
        if (input.disabled) continue
        result[key] =
          input.type === 'checkbox'
            ? input.checked
            : input.type === 'number'
              ? input.valueAsNumber
              : input.value
      }
      resolve(result)
    }
  })
}

let sequence = 0
const pending = new Map()
export function call(op, data = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    window.invokeCSharpAction(JSON.stringify({ id, op, ...data }))
  })
}
window.respond = (id, value, error) => {
  const request = pending.get(id)
  if (!request) return
  pending.delete(id)
  if (error) request.reject(Error(error))
  else request.resolve(value)
}
