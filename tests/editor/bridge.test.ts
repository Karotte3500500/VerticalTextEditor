import assert from 'node:assert/strict'
import test from 'node:test'
import { createBridge } from '../../src/VerticalTextEditor/Editor/bridge.ts'

test('操作順に ID を発行し、逆順・重複・未知 ID の応答でも要求を混同しない', async () => {
  const sent: unknown[] = []
  const bridge = createBridge(raw => sent.push(JSON.parse(raw)))
  const first = bridge.call('read', { path: '一.txt' })
  const second = bridge.call('pick')
  assert.deepEqual(sent, [{ id: 1, op: 'read', path: '一.txt' }, { id: 2, op: 'pick' }])
  bridge.respond(3, null, '未知')
  bridge.respond(2, null)
  bridge.respond(2, null, '重複')
  const file = { text: '雪', bom: true, newline: '\r\n' }
  bridge.respond(1, file)
  assert.equal(await first, file)
  assert.equal(await second, null)
})

test('応答が同期でも登録済みの要求を解決し、保存失敗を伝える', async () => {
  const bridge = createBridge(raw => bridge.respond(JSON.parse(raw).id, null, '保存失敗'))
  await assert.rejects(bridge.call('save', {
    path: '一.txt', file: { text: '雪', bom: false, newline: '\n' },
  }), /保存失敗/)
})

test('本文を持たない応答を復旧原稿として扱わない', async () => {
  const bridge = createBridge(raw => bridge.respond(JSON.parse(raw).id, { text: false }))
  await assert.rejects(bridge.call('recover', { path: '一.txt' }), /応答/)
})
