import { createState, serialize } from './model.js'

export class Tab {
  constructor(path, file, recovered = false) {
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

  stop() {
    clearTimeout(this.backupTimer)
    this.backupTimer = null
    clearTimeout(this.saveTimer)
  }

  schedule(call, autosave, save) {
    clearTimeout(this.saveTimer)
    this.backupTimer ??= setTimeout(() => this.backup(call), 300)
    if (autosave) this.saveTimer = setTimeout(() => save(this), 2200)
  }

  async backup(call) {
    clearTimeout(this.backupTimer)
    this.backupTimer = null
    if (this.dirty && this.writing !== this.state.doc)
      await call('backup', { path: this.path, file: this.snapshot() })
  }

  async save(call, changed) {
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
