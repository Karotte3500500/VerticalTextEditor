import type { Settings } from '../../src/VerticalTextEditor/Editor/contracts.ts'

declare global {
  interface Window {
    files: Record<string, string>
    savedSettings?: Settings
    saved: Settings
    savedManuscript?: string
    fail?: boolean
    draft?: string
    firstLine: Element | null
    fullscreenRequests?: boolean[]
  }
}
