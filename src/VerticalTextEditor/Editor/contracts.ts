export interface Manuscript {
  text: string
  bom: boolean
  newline: string
}

export interface Entry { name: string; folder: boolean; hidden?: boolean }
export interface Root {
  name: string
  items: Entry[]
  drafts: string[]
  warning?: string | null
}
export interface Startup {
  linux: boolean
  mobile: boolean
  settings: string | null
  root?: Root | null
  error?: string
}

export interface Settings {
  theme: string
  vertical: boolean
  chars: number
  lines: number
  size: number
  spacing: number
  font: string
  autosave: boolean
  pageFormat: string
  ratioWidth: number
  ratioHeight: number
  spread?: boolean
  sidebarWidth?: number
}

type Path = { path: string }
type Write = Path & { file: Manuscript }
export interface Operations {
  init: [undefined, Startup]
  pick: [undefined, Root | null]
  quit: [undefined, void]
  settings: [{ value: Settings }, void]
  fullscreen: [{ value: boolean }, void]
  list: [Path, Entry[]]
  read: [Path, Manuscript]
  recover: [Path, Manuscript]
  create: [Path & { folder: boolean }, void]
  move: [Path & { to: string }, void]
  delete: [Path, void]
  discard: [Path, void]
  backup: [Write, void]
  save: [Write, void]
}

export type WriteFile = (op: 'backup' | 'save', data: Write) => Promise<void>

declare global {
  interface Window {
    invokeCSharpAction(data: string): void
    respond(id: number, value: unknown, error?: string): void
    startEditor(): Promise<void>
    requestClose(): Promise<void>
    suspendEditor(): Promise<void[]>
    exitReaderFullscreen(): void
    touchpadPinch(phase: number, factor: number, x: number, y: number, width: number): void
  }
}
