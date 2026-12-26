import type { Root, Entry } from './contracts.ts'
import type { Documents, Transact } from './documents.ts'
import { leaf, parent, join } from './paths.ts'
import { call } from './bridge.ts'
import { $, button, dialog, element, icon, notify } from './ui.ts'

interface WorkspaceHost {
  documents: Documents
  activePath(): string | undefined
  endSearch(): void
  status(): void
  transact: Transact
}

export function createWorkspace({ documents, activePath, endSearch, status, transact }: WorkspaceHost) {
  const { detach, openFile, settle } = documents
  let root: Root | undefined
  let selectedDir = ''
  const expanded = new Set<string>()
  let folders = new Map<string, Entry[]>()

  async function loadRoot(value: Root | null) {
    if (!value) return
    documents.reset(value.drafts)
    root = value
    expanded.clear()
    selectedDir = ''
    folders = new Map([['', root.items]])
    $('root').textContent = root.name || '原稿フォルダー'
    $('sidebar').hidden = false
    endSearch()
    renderTree()
    status()
    if (root.warning) notify(root.warning)
    await documents.recoverAll()
  }

  function pick() {
    return transact(async () => {
      if (!(await settle([...documents.tabs]))) return
      await loadRoot(await call('pick'))
    })
  }

  function renderTree() {
    if (!root) return
    const tree = $('tree')
    tree.replaceChildren()
    const branch = (dir: string, depth: number) => {
      for (const { name, folder } of folders.get(dir) || []) {
        const path = join(dir, name)
        const active = folder ? selectedDir === path : activePath() === path
        const row = element('div', '', active ? 'entry active' : 'entry')
        row.style.paddingLeft = Math.min(70, depth * 14) + 'px'
        const select = button('', async () => {
          selectedDir = folder ? path : dir
          if (!folder) return transact(() => openFile(path))
          if (expanded.has(path)) expanded.delete(path)
          else {
            folders.set(path, await call('list', { path }))
            expanded.add(path)
          }
          renderTree()
        })
        if (folder) select.append(icon(expanded.has(path) ? 'down' : 'right'))
        select.append(icon(folder ? 'folder' : 'file'), element('span', name, 'name'))
        select.title = path
        const menu = button('•••', () => transact(() => manage(path, folder)))
        menu.title = name + ' の操作'
        row.append(select, menu)
        tree.append(row)
        if (expanded.has(path)) branch(path, depth + 1)
      }
    }
    branch('', 0)
  }

  async function refresh(dir = '') {
    folders.clear()
    expanded.clear()
    selectedDir = dir
    let path = ''
    folders.set('', await call('list', { path }))
    if (dir)
      for (const part of dir.split('/')) {
        path = join(path, part)
        folders.set(path, await call('list', { path }))
        expanded.add(path)
      }
    endSearch()
    renderTree()
  }

  async function chooseFolder(initial: string, exclude?: string) {
    let path = initial
    while (true) {
      const children = (await call('list', { path })).filter((e) => e.folder && join(path, e.name) !== exclude)
      const options = [['', 'このフォルダー']]
      if (path) options.push(['..', '↑ 親フォルダー'])
      for (const e of children) options.push([e.name, '↳ ' + e.name])
      const result = await dialog(
        '保存先を選択',
        ['/' + path, ['dir', 'フォルダー', '', { items: options }]],
        [['ok', '選択', 'primary']],
      )
      if (!result) return null
      if (!result.dir) return path
      path = result.dir === '..' ? parent(path) : join(path, result.dir)
    }
  }

  async function create(folder: boolean, dir = selectedDir): Promise<void> {
    const choice = await dialog(
      folder ? '新規フォルダー' : '新規原稿',
      ['作成先　/' + dir, ['name', '名前', folder ? '新しいフォルダー' : '無題.txt', { required: true }]],
      [
        ['create', '作成', 'primary'],
        ['choose', '作成先を変更'],
      ],
    )
    if (!choice) return
    if (choice.action === 'choose') {
      const target = await chooseFolder(dir)
      if (target !== null) await create(folder, target)
      return
    }
    if (/[\\/]/.test(choice.name)) throw Error('名前に区切り文字は使用できません。')
    const path = join(dir, choice.name)
    await call('create', { path, folder })
    await refresh(dir)
    if (!folder) await openFile(path)
  }

  async function manage(path: string, folder: boolean) {
    const options = [
      ['rename', '改名'],
      ['move', '移動'],
      ['delete', '削除', 'danger'],
    ]
    if (folder) options.unshift(['file', '原稿を作成'], ['dir', 'フォルダーを作成'])
    const choice = await dialog(path, [], options)
    if (!choice) return
    const action = choice.action
    if (action === 'file' || action === 'dir') return create(action === 'dir', path)
    const affected = documents.affectedBy(path)
    if (action === 'delete') {
      if (
        !(await dialog(
          '削除しますか？',
          [path, folder ? '中の原稿もすべて削除されます。' : '元に戻せません。'],
          [['yes', '削除', 'danger']],
        ))
      )
        return
      if (!(await settle(affected))) return
      await call('delete', { path })
      detach(affected)
      await refresh(parent(path))
      return
    }
    let to
    if (action === 'rename') {
      const result = await dialog(
        '名前の変更',
        [['name', '新しい名前', leaf(path), { required: true }]],
        [['ok', '変更', 'primary']],
      )
      if (!result) return
      if (/[\\/]/.test(result.name)) throw Error('名前に区切り文字は使用できません。')
      to = join(parent(path), result.name)
    } else {
      const dir = await chooseFolder(parent(path), path)
      if (dir === null) return
      to = join(dir, leaf(path))
    }
    if (path === to || !(await settle(affected))) return
    await call('move', { path, to })
    for (const t of affected) t.path = to + t.path.slice(path.length)
    await refresh(parent(to))
  }

  $('pick').onclick = pick
  $('begin').onclick = () => (root ? transact(() => create(false)) : pick())
  $('newDir').onclick = () => transact(() => create(true))
  $('newFile').onclick = () => transact(() => create(false))

  return { loadRoot, renderTree, get loaded() { return !!root } }
}
