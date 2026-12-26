import type { Operations } from './contracts.ts'

type Operation = keyof Operations
type Pending = { receive(value: unknown, error?: string): void }

// Some hosts omit default flags. Keep the wire representation untouched.
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function entries(value: unknown) {
  return Array.isArray(value) && value.every((item: unknown) =>
    record(item) && typeof item.name === 'string' &&
    (item.folder === undefined || typeof item.folder === 'boolean'))
}

function folder(value: unknown) {
  return record(value) && typeof value.name === 'string' && entries(value.items) &&
    Array.isArray(value.drafts) && value.drafts.every((path: unknown) => typeof path === 'string')
}

function validResponse<K extends Operation>(op: K, value: unknown): value is Operations[K][1] {
  switch (op) {
    case 'init':
      return record(value) && (value.root == null || folder(value.root)) &&
        (value.settings == null || typeof value.settings === 'string')
    case 'pick': return value === null || folder(value)
    case 'list': return entries(value)
    case 'read':
    case 'recover':
      return record(value) && typeof value.text === 'string' &&
        (value.bom === undefined || typeof value.bom === 'boolean') &&
        (value.newline === undefined || typeof value.newline === 'string')
    default:
      // Commands without a result only use the error argument.
      return true
  }
}

export function createBridge(send: (envelope: string) => void) {
  let sequence = 0
  const pending = new Map<number, Pending>()

  function call<K extends Operation>(
    op: K, ...args: Operations[K][0] extends undefined ? [] : [Operations[K][0]]
  ): Promise<Operations[K][1]> {
    const [data] = args
    return new Promise((resolve, reject) => {
      const id = ++sequence
      pending.set(id, {
        receive(value, error) {
          if (error) reject(Error(error))
          else if (validResponse(op, value)) resolve(value)
          else reject(Error('WebView の応答が不正です。'))
        },
      })
      send(JSON.stringify({ id, op, ...data }))
    })
  }

  function respond(id: number, value: unknown, error?: string) {
    const request = pending.get(id)
    if (!request) return
    pending.delete(id)
    request.receive(value, error)
  }
  return { call, respond }
}

export const { call, respond } = createBridge(data => window.invokeCSharpAction(data))

export function connect(start: () => Promise<void>, notify: (error: string) => void) {
  window.respond = respond
  let initialized = false
  window.startEditor = async () => {
    if (initialized || typeof window.invokeCSharpAction !== 'function') return
    initialized = true
    await start()
  }

  // WebView backends may install the bridge before or after navigation completes.
  const startedAt = performance.now()
  function waitForBridge() {
    if (initialized) return
    if (typeof window.invokeCSharpAction === 'function') {
      window.startEditor()
    } else if (performance.now() - startedAt < 15000) {
      setTimeout(waitForBridge, 100)
    } else {
      notify('WebView と通信できません。アプリを再起動してください。')
    }
  }
  window.addEventListener('load', waitForBridge, { once: true })
}
