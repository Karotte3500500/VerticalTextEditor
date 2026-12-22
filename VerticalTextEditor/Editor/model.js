import { Schema } from 'prosemirror-model'
import { EditorState, TextSelection } from 'prosemirror-state'
import { baseKeymap } from 'prosemirror-commands'
import { history, undo, redo, closeHistory } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'

// The identity keeps two adjacent annotations of the same type distinct.
let nextId = 0
const markAttrs = (kind, reading = '', short = false) => ({ kind, reading, short, id: ++nextId })
export const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      content: 'text*',
      group: 'block',
      toDOM: () => ['p', 0],
      parseDOM: [{ tag: 'p' }, { tag: 'div' }],
    },
    text: { group: 'inline' },
  },
  marks: {
    annotation: {
      attrs: { kind: {}, reading: {}, short: {}, id: {} },
      inclusive: false,
      toDOM({ attrs }) {
        const data = { 'data-annotation': JSON.stringify(attrs) }
        if (attrs.kind === 'ruby')
          return ['ruby', data, ['span', 0], ['rt', { contenteditable: 'false' }, attrs.reading]]
        return ['span', { ...data, class: attrs.kind }, 0]
      },
      parseDOM: ['ruby', 'span'].map((tag) => ({
        tag: tag + '[data-annotation]',
        contentElement: tag === 'ruby' ? 'span' : undefined,
        getAttrs: (dom) => JSON.parse(dom.dataset.annotation),
      })),
    },
  },
})

const kanji = /^[\p{Script=Han}々〆〇ヶ]+$/u
const token =
  /｜([^｜《》［］]+)《([^《》［］]+)》|([\p{Script=Han}々〆〇ヶ]+)(?:《([^《》［］]+)》)?|［＃[^］]*(?:］|$)/gu
function paragraph(line) {
  const nodes = []
  const add = (text, attrs) => {
    if (text) nodes.push(schema.text(text, attrs ? [schema.mark('annotation', attrs)] : []))
  }
  let end = 0
  for (const match of line.matchAll(token)) {
    const [raw, base, reading, implicit, kana] = match
    if (implicit && !kana) continue
    if (base || implicit) {
      add(line.slice(end, match.index))
      add(base || implicit, markAttrs('ruby', reading || kana, !!implicit))
    } else {
      const note = /^［＃「([^［］「」]+)」(に傍点|は縦中横)］$/u.exec(raw)
      if (!note || !line.slice(end, match.index).endsWith(note[1])) {
        add(line.slice(end, match.index + raw.length))
      } else {
        add(line.slice(end, match.index - note[1].length))
        add(note[1], markAttrs(note[2] === 'に傍点' ? 'dots' : 'combine'))
      }
    }
    end = match.index + raw.length
  }
  add(line.slice(end))
  return schema.node('paragraph', null, nodes)
}

export function parse(text) {
  return schema.node('doc', null, text.split('\n').map(paragraph))
}

const cache = new WeakMap()
function encodeLine(line) {
  if (cache.has(line)) return cache.get(line)
  let output = ''
  line.forEach((node) => {
    const text = node.text
    const a = node.marks[0]?.attrs
    if (!a) output += text
    else if (a.kind === 'ruby') {
      const short = a.short && kanji.test(text) && !/[\p{Script=Han}々〆〇ヶ]$/u.test(output)
      output += (short ? '' : '｜') + text + '《' + a.reading + '》'
    } else output += text + '［＃「' + text + '」' + (a.kind === 'dots' ? 'に傍点' : 'は縦中横') + '］'
  })
  cache.set(line, output)
  return output
}

export function serialize(doc) {
  const lines = []
  doc.forEach((line) => lines.push(encodeLine(line)))
  return lines.join('\n')
}

export function matches(doc, query) {
  const hits = []
  if (!query) return hits
  doc.forEach((line, pos) => {
    const text = line.textContent
    for (let i = text.indexOf(query); i >= 0; i = text.indexOf(query, i + query.length))
      hits.push({
        from: pos + 1 + i,
        to: pos + 1 + i + query.length,
        excerpt: text.slice(Math.max(0, i - 14), i + query.length + 18),
      })
  })
  return hits
}

export function createState(text) {
  return EditorState.create({
    doc: parse(text),
    plugins: [history(), keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo }), keymap(baseKeymap)],
  })
}

export function annotationRange(state) {
  const { from, to, $from, $to } = state.selection
  if (!$from.sameParent($to)) throw Error('装飾は一つの段落内で選択してください。')
  const found = []
  $from.parent.forEach((node, offset) => {
    const start = $from.start() + offset,
      end = start + node.nodeSize
    if (node.marks.length && (from === to ? start <= from && end >= from : start < to && end > from))
      found.push({ from: start, to: end, ...node.marks[0].attrs })
  })
  if (found.length > 1 || (found.length && (from < found[0].from || to > found[0].to)))
    throw Error('複数の装飾の重複には対応していません。先に既存の装飾を解除してください。')
  if (!found.length && from === to) throw Error('本文を選択するか、装飾の中にカーソルを置いてください。')
  return found[0] || { from, to }
}

export function decorate(state, range, kind, reading = '', base) {
  let { from, to } = range
  const tr = closeHistory(state.tr).removeMark(from, to, schema.marks.annotation)
  if (kind === 'ruby' && base !== undefined && base !== state.doc.textBetween(from, to)) {
    if (!base.trim()) throw Error('親文字を入力してください。')
    tr.replaceWith(from, to, schema.text(base))
    to = from + base.length
  }
  if (kind) {
    if (/[｜《》［］「」\r\n]/.test(tr.doc.textBetween(from, to)))
      throw Error('注記用の記号を含む範囲は装飾できません。')
    if (kind === 'ruby' && (!reading.trim() || /[《》［］\r\n]/.test(reading)))
      throw Error('読みを入力してください。注記用の括弧は使用できません。')
    tr.addMark(from, to, schema.mark('annotation', markAttrs(kind, reading)))
  }
  return tr.setSelection(TextSelection.create(tr.doc, from, to)).scrollIntoView()
}
