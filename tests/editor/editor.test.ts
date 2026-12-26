import type { Transaction } from 'prosemirror-state'
import type { WriteFile } from '../../src/VerticalTextEditor/Editor/contracts.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { TextSelection } from 'prosemirror-state'
import { undo, redo } from 'prosemirror-history'
import {
  serialize,
  parse,
  createState,
  decorate,
  annotationRange,
  matches,
} from '../../src/VerticalTextEditor/Editor/model.ts'
import { Tab } from '../../src/VerticalTextEditor/Editor/document.ts'
import { pageBounds, pageRange } from '../../src/VerticalTextEditor/Editor/pages.ts'

const sample = '｜狐塚雪《こづかゆき》と雪《ゆき》、奇跡［＃「奇跡」に傍点］の12［＃「12」は縦中横］'
test('本文と読みを分離し、原稿の記法を保持する', () => {
  assert.equal(parse(sample).textContent, '狐塚雪と雪、奇跡の12')
  for (const text of [
    sample,
    '',
    '\n\n',
    '\n ' + sample + '\n\n',
    '<script>evil()</script>',
    '［＃不明］🚀雪《ゆき》',
    '｜未完成《',
    '不一致［＃「一致しない」に傍点］',
    '雪《ゆき》［＃「雪」に傍点］',
    '雪《ゆき》月《つき》',
    '字［＃「字」に傍点］字［＃「字」に傍点］',
  ])
    assert.equal(serialize(parse(text)), text)
})
test('別段落の注記と改行を維持する', () => {
  const state = createState('一\n\n' + sample + '\n［＃途中')
  const tr = state.tr.insertText('二', 2)
  assert.equal(serialize(tr.doc), '一二\n\n' + sample + '\n［＃途中')
  const result = matches(tr.doc, '雪、奇跡')[0]
  assert.equal(tr.doc.textBetween(result.from, result.to), '雪、奇跡')
})
test('装飾変更、解除、履歴、対象文字編集', () => {
  let s = createState('奇跡')
  const dispatch = (tr: Transaction) => {
    s = s.apply(tr)
  }
  dispatch(s.tr.setSelection(TextSelection.create(s.doc, 1, 3)))
  dispatch(decorate(s, annotationRange(s), 'ruby', 'きせき'))
  assert.equal(serialize(s.doc), '｜奇跡《きせき》')
  dispatch(decorate(s, annotationRange(s), 'dots'))
  assert.equal(serialize(s.doc), '奇跡［＃「奇跡」に傍点］')
  undo(s, dispatch)
  assert.equal(serialize(s.doc), '｜奇跡《きせき》')
  redo(s, dispatch)
  dispatch(s.tr.insertText('の', 2))
  assert.equal(serialize(s.doc), '奇の跡［＃「奇の跡」に傍点］')
  dispatch(s.tr.setSelection(TextSelection.create(s.doc, 2)))
  dispatch(decorate(s, annotationRange(s), null))
  assert.equal(serialize(s.doc), '奇の跡')
})
test('組版位置にある複数の文字を一行と数える', () => {
  assert.deepEqual(pageBounds([20, 21, 60, 100, 140, 180], 40, 2, 200), [0, 80, 160, 200])
})
test('見開きは先頭と偶数ページで終わる末尾を単独で表示する', () => {
  assert.deepEqual(pageRange(0, 1, true), [0, 0])
  for (const total of [5, 6]) {
    assert.deepEqual(pageRange(0, total, true), [0, 0])
    for (const index of [1, 2, 3, 4]) {
      assert.deepEqual(pageRange(index, total, false), [index, index])
      assert.deepEqual(pageRange(index, total, true), index < 3 ? [1, 2] : [3, 4])
    }
  }
  assert.deepEqual(pageRange(5, 6, true), [5, 5])
})
test('自動保存中の編集は未保存のまま残り、次の保存と競合しない', async () => {
  const tab = new Tab('a.txt', { text: '初', bom: false, newline: '\n' })
  const releases: (() => void)[] = [],
    writes: string[] = []
  const call: WriteFile = (_, msg) =>
    new Promise<void>((resolve) => {
      writes.push(msg.file.text)
      releases.push(resolve)
    })
  const edit = (text: string) =>
    (tab.state = tab.state.apply(tab.state.tr.insertText(text, tab.state.doc.content.size - 1)))
  edit('稿')
  const one = tab.save(call, () => {})
  edit('二')
  const two = tab.save(call, () => {})
  assert.deepEqual(writes, ['初稿'])
  releases.shift()!()
  await one
  assert(tab.dirty)
  assert.deepEqual(writes, ['初稿', '初稿二'])
  releases.shift()!()
  await two
  assert(!tab.dirty)
  edit('三')
  await assert.rejects(
    tab.save(
      async () => {
        throw Error('denied')
      },
      () => {},
    ),
  )
  assert(tab.dirty && tab.failed)
})

test('ルビの親文字と読みを一操作で修正し、Undo で一緒に戻す', () => {
  let state = createState('冬の｜雪《ゆき》です')
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 3)))
  const range = annotationRange(state)
  state = state.apply(decorate(state, range, 'ruby', 'ふぶき', '吹雪'))
  assert.equal(serialize(state.doc), '冬の｜吹雪《ふぶき》です')
  undo(state, tr => { state = state.apply(tr) })
  assert.equal(serialize(state.doc), '冬の｜雪《ゆき》です')
})
