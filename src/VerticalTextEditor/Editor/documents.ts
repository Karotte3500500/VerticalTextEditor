import { Tab } from './document.ts'
import { call } from './bridge.ts'
import { $, dialog } from './ui.ts'
import { under } from './paths.ts'

export type Transact = (action: () => Promise<void>) => Promise<void>

interface DocumentHost {
  activeTab(): Tab | undefined
  composing(): boolean
  activate(tab?: Tab): void
  status(): void
  transact: Transact
}

export function createDocuments({ activeTab, composing, activate, status, transact }: DocumentHost) {
  let tabs: Tab[] = []
  let drafts: string[] = []
  const byPath = (path: string) => tabs.find((t) => t.path === path)
  const save = (tab = activeTab()) => {
    if (tab && (tab !== activeTab() || !composing())) return tab.save(call, status)
  }
  async function openFile(path: string) {
    let tab = byPath(path)
    if (!tab) {
      if (drafts.includes(path)) return recover(path)
      const file = await call('read', { path })
      tab = byPath(path)
      if (!tab) {
        tab = new Tab(path, file)
        tabs.push(tab)
      }
    }
    activate(tab)
  }

  function detach(closing: Tab[]) {
    tabs = tabs.filter((t) => !closing.includes(t))
    const current = activeTab()
    if (current && closing.includes(current)) activate(tabs.at(-1))
    status()
  }

  async function settle(targets: Tab[]) {
    for (const t of targets) {
      t.stop()
      if (t.pending) await t.pending
      if (!t.dirty) continue
      await t.backup(call)
      const answer = await dialog(
        '変更を保存しますか？',
        [t.path],
        [
          ['save', '保存', 'primary'],
          ['discard', '破棄', 'danger'],
        ],
      )
      if (!answer) return false
      if (answer.action === 'save') await save(t)
      else {
        await call('discard', { path: t.path })
        detach([t])
      }
    }
    return true
  }

  window.requestClose = () =>
    transact(async () => {
      if (await settle([...tabs])) call('quit')
    })
  window.suspendEditor = () =>
    Promise.all(tabs.filter((t) => t !== activeTab() || !composing()).map((t) => t.backup(call)))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) window.suspendEditor()
  })

  async function recover(path: string) {
    const choice = await dialog(
      '未保存の原稿があります',
      [path, '復旧しても、保存するまで元のファイルは変更されません。'],
      [
        ['open', '復旧', 'primary'],
        ['discard', '破棄', 'danger'],
      ],
    )
    if (!choice) return
    if (choice.action === 'discard') {
      if (!(await dialog('復旧データを削除しますか？', [path], [['yes', '削除', 'danger']]))) return
      await call('discard', { path })
    } else {
      const file = await call('recover', { path })
      const tab = new Tab(path, file, true)
      tabs.push(tab)
      activate(tab)
    }
    drafts = drafts.filter((x) => x !== path)
    status()
  }


  async function recoverAll() {
    for (const path of [...drafts]) await recover(path)
  }
  $('recover').onclick = () => transact(recoverAll)

  function reset(paths: string[]) {
    detach([...tabs])
    drafts = paths
  }

  function affectedBy(path: string) {
    if (drafts.some(x => under(x, path))) throw Error('先に復旧データを確認してください。')
    return tabs.filter(t => under(t.path, path))
  }

  return {
    get tabs(): readonly Tab[] { return tabs },
    get draftCount() { return drafts.length },
    byPath, openFile, detach, settle, save, recoverAll, reset, affectedBy,
  }
}

export type Documents = ReturnType<typeof createDocuments>
