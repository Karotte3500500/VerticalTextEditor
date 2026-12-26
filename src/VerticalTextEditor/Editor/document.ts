import type { Node } from 'prosemirror-model'
import type { EditorState } from 'prosemirror-state'
import type { Manuscript, WriteFile } from './contracts.ts'
import { createState, serialize } from './model.ts'

export class Tab {
  path: string
  format: Pick<Manuscript, 'bom' | 'newline'>
  state: EditorState
  private saved: Node | null
  private writing?: Node | null
  pending: Promise<void> | null
  page: number
  scroll: [number, number]
  failed: boolean
  private backupTimer?: ReturnType<typeof setTimeout> | null
  private saveTimer?: ReturnType<typeof setTimeout>

  constructor(path: string, file: Manuscript, recovered = false) {
    this.path = path
    this.format = { bom: file.bom, newline: file.newline }
    this.state = createState(file.text)
    this.saved = recovered ? null : this.state.doc
    this.pending = null
    this.page = 0
    this.scroll = [0, 0]
    this.failed = false
  }

  get dirty() {
    return this.state.doc !== this.saved
  }
  snapshot(doc = this.state.doc) {
    return { ...this.format, text: serialize(doc) }
  }

  pauseForComposition(call: WriteFile) {
    if (this.backupTimer) void this.backup(call)
    this.stop()
  }

  cancelAutosave() {
    clearTimeout(this.saveTimer)
  }

  stop() {
    clearTimeout(this.backupTimer ?? undefined)
    this.backupTimer = null
    this.cancelAutosave()
  }

  schedule(call: WriteFile, autosave: boolean, save: (tab: Tab) => void) {
    this.cancelAutosave()
    this.backupTimer ??= setTimeout(() => this.backup(call), 300)
    if (autosave) this.saveTimer = setTimeout(() => save(this), 2200)
  }

  async backup(call: WriteFile) {
    clearTimeout(this.backupTimer ?? undefined)
    this.backupTimer = null
    if (this.dirty && this.writing !== this.state.doc)
      await call('backup', { path: this.path, file: this.snapshot() })
  }

  async save(call: WriteFile, changed: () => void) {
    this.stop()
    // Recheck the current revision after any prior save, including an auto-save.
    while (this.pending) await this.pending
    if (!this.dirty) return
    const doc = this.state.doc
    this.writing = doc
    this.pending = call('save', { path: this.path, file: this.snapshot(doc) })
    changed()
    try {
      await this.pending
      this.saved = doc
      this.failed = false
    } catch (error) {
      this.failed = true
      throw error
    } finally {
      this.writing = null
      this.pending = null
      changed()
    }
  }
}
