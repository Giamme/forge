// The app's end of an extension's bridge (Contract 2 of the extensions plan): it reads the frame's
// JSON-RPC calls from its MessagePort, keeps the limits, asks the broker (POST /app/extensions/call)
// about every call that needs a permission or that the server carries out, and runs the workbench's own
// methods (PageMethods) once allowed. The page knows whose frame the port is: an id inside a message
// is never read. A call the page refuses (too many at once, too large, no click) is reported to the
// broker, which keeps it with its own refusals in the extension's problems.
import { ERRORS, LIMITS, methodDef, type ErrorKind } from './bridge-api'

export class BridgeError extends Error {
  readonly kind: ErrorKind
  constructor(kind: ErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

export interface BrokerAnswer {
  page?: boolean
  result?: unknown
  error?: { kind: ErrorKind; message: string }
}

// What a page method gets besides its parameters.
export interface CallContext {
  // emit sends the frame an event.
  emit(event: string, params: unknown): void
  // keep holds an undo (an unsubscribe) under a name until the same name is kept again, or the bridge
  // closes; keep(name, null) runs it now.
  keep(name: string, undo: (() => void) | null): void
  signal: AbortSignal
}

export type Params = Record<string, unknown>
export type PageMethod = (params: Params, call: CallContext) => unknown
export type PageMethods = Record<string, PageMethod>

export interface HostOptions {
  key: string // the extension's key: whose frame this is
  broker: (method: string, params: unknown, signal: AbortSignal) => Promise<BrokerAnswer>
  report: (method: string, kind: ErrorKind | 'script', problem: string) => void
  methods: PageMethods
  // activated: the user clicked or typed in the frame just now (the browser's user activation, and the
  // focus in the frame).
  activated: () => boolean
  timeout?: number // ms; a call not answered by then ends with timeout
}

// The calls running now, per extension: the limit is per extension, across its frames.
const running = new Map<string, number>()

const encoder = new TextEncoder()

// sizeOf is a message's size in bytes, as JSON; Infinity when it does not turn into JSON.
export function sizeOf(value: unknown): number {
  try {
    const text = JSON.stringify(value)
    return text === undefined ? 0 : text.length > LIMITS.message ? Infinity : encoder.encode(text).length
  } catch {
    return Infinity
  }
}

export class BridgeHost {
  private readonly port: MessagePort
  private readonly options: HostOptions
  private readonly calls = new Map<string | number, AbortController>()
  private readonly kept = new Map<string, () => void>()
  private closed = false
  private problems = 0 // script errors told, ten per page at most

  constructor(port: MessagePort, options: HostOptions) {
    this.port = port
    this.options = options
    port.onmessage = (event) => void this.receive(event.data)
  }

  // emit sends an event; nothing once closed.
  emit(event: string, params: unknown) {
    if (this.closed) return
    if (sizeOf(params) > LIMITS.message) return
    this.port.postMessage({ jsonrpc: '2.0', method: event, params })
  }

  close() {
    if (this.closed) return
    this.closed = true
    for (const controller of this.calls.values()) controller.abort()
    this.calls.clear()
    for (const undo of this.kept.values()) undo()
    this.kept.clear()
    this.port.onmessage = null
    this.port.close()
  }

  private answer(id: string | number, result: unknown) {
    if (this.closed) return
    if (sizeOf(result) > LIMITS.message) {
      this.fail(id, new BridgeError('too_large', 'the answer is over 1 MB: ask for less'))
      return
    }
    this.port.postMessage({ jsonrpc: '2.0', id, result: result === undefined ? null : result })
  }

  private fail(id: string | number, error: BridgeError) {
    if (this.closed) return
    this.port.postMessage({ jsonrpc: '2.0', id, error: { code: ERRORS[error.kind], message: error.message, data: { kind: error.kind } } })
  }

  private refuse(id: string | number | null, method: string, kind: ErrorKind, problem: string) {
    this.options.report(method.slice(0, 64), kind, problem)
    if (id !== null) this.fail(id, new BridgeError(kind, problem))
  }

  private async receive(data: unknown) {
    if (this.closed) return
    const message = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null
    const id = message && (typeof message.id === 'string' || typeof message.id === 'number') ? message.id : null
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      if (id !== null) this.refuse(id, '', 'invalid', 'a message is a JSON-RPC 2.0 call: {jsonrpc: "2.0", id, method, params}')
      return
    }
    const method = message.method
    const params = message.params === undefined || message.params === null ? {} : message.params
    if (id === null) {
      // The notifications a frame sends: cancel {id}, and problem {message, where}, a script error of
      // its page for the extension's Problems list.
      if (method === 'cancel' && params && typeof params === 'object') {
        const target = (params as Params).id
        if (typeof target === 'string' || typeof target === 'number') this.calls.get(target)?.abort('cancelled')
      }
      if (method === 'problem' && params && typeof params === 'object' && this.problems < 10) {
        this.problems++
        const { message: said, where } = params as Params
        const text = `${typeof where === 'string' && where ? `${where.slice(0, 200)}: ` : ''}${typeof said === 'string' ? said.slice(0, 300) : 'an error'}`
        this.options.report('script', 'script', text)
      }
      return
    }
    if (this.calls.has(id)) {
      this.refuse(id, method, 'invalid', `the id ${JSON.stringify(id).slice(0, 40)} is in use by a call not answered yet`)
      return
    }
    if (sizeOf(message) > LIMITS.message) {
      this.refuse(id, method, 'too_large', `a ${method.slice(0, 64)} call over 1 MB`)
      return
    }
    if (typeof params !== 'object' || Array.isArray(params)) {
      this.refuse(id, method, 'invalid', `${method.slice(0, 64)} takes an object of parameters`)
      return
    }
    const key = this.options.key
    if ((running.get(key) ?? 0) >= LIMITS.calls) {
      this.refuse(id, method, 'busy', `a ${method.slice(0, 64)} call came while ${LIMITS.calls} calls were not answered yet`)
      return
    }
    const def = methodDef(method)
    if (def?.click && !(await activatedSoon(this.options.activated))) {
      this.refuse(id, method, 'permission', `${method} came with no click or key in the frame just before`)
      return
    }
    if (def?.click && this.calls.has(id)) {
      this.refuse(id, method, 'invalid', `the id ${JSON.stringify(id).slice(0, 40)} is in use by a call not answered yet`)
      return
    }
    const controller = new AbortController()
    this.calls.set(id, controller)
    running.set(key, (running.get(key) ?? 0) + 1)
    const timer = def?.long ? undefined : setTimeout(() => controller.abort('timeout'), this.options.timeout ?? 30_000)
    try {
      // A method that does not watch the signal still ends with the call.
      const result = await Promise.race([this.run(method, params as Params, controller.signal), whenAborted(controller.signal)])
      if (!controller.signal.aborted) this.answer(id, result)
      else this.fail(id, aborted(controller.signal))
    } catch (error) {
      if (controller.signal.aborted) this.fail(id, aborted(controller.signal))
      else if (error instanceof BridgeError) this.fail(id, error)
      else this.fail(id, new BridgeError('unavailable', error instanceof Error ? error.message : String(error)))
    } finally {
      clearTimeout(timer)
      this.calls.delete(id)
      const left = (running.get(key) ?? 1) - 1
      if (left > 0) running.set(key, left)
      else running.delete(key)
    }
  }

  private async run(method: string, params: Params, signal: AbortSignal): Promise<unknown> {
    const def = methodDef(method)
    const own = this.options.methods[method]
    // A workbench method that needs nothing is the page's alone; everything else, and any name the
    // table does not have, the broker decides on (and keeps a refusal).
    if (!(def && def.answers === 'page' && def.permission === '' && !def.later)) {
      const answer = await this.options.broker(method, params, signal)
      if (answer.error) throw new BridgeError(answer.error.kind in ERRORS ? answer.error.kind : 'unavailable', answer.error.message)
      if (!answer.page) return answer.result
    }
    if (!own) throw new BridgeError('unavailable', `${method} comes with a later version of the app`)
    return await own(params, {
      emit: (event, data) => this.emit(event, data),
      keep: (name, undo) => {
        this.kept.get(name)?.()
        this.kept.delete(name)
        if (undo) {
          if (this.closed) undo()
          else this.kept.set(name, undo)
        }
      },
      signal,
    })
  }
}

// A frame of another process (an extension's, with its opaque origin) tells the page of its click
// through the browser, and that can reach the page a moment after the frame's own message about it:
// activatedSoon looks again for a short while before it says no.
export const ACTIVATION_GRACE = 250

async function activatedSoon(activated: () => boolean): Promise<boolean> {
  for (let waited = 0; ; waited += 25) {
    if (activated()) return true
    if (waited >= ACTIVATION_GRACE) return false
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

function whenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(aborted(signal)), { once: true }))
}

function aborted(signal: AbortSignal): BridgeError {
  return signal.reason === 'timeout'
    ? new BridgeError('timeout', 'the call was not answered in time')
    : new BridgeError('cancelled', 'the call was cancelled')
}

// ---- checking parameters

export function text(params: Params, name: string, most: number, required = true): string {
  const value = params[name]
  if (value === undefined && !required) return ''
  if (typeof value !== 'string' || (required && !value.trim()) || value.length > most) {
    throw new BridgeError('invalid', `${name} is ${required ? 'a text' : 'a text, if given,'} of ${most} characters at most`)
  }
  return value
}

export function flag(params: Params, name: string, fallback: boolean): boolean {
  const value = params[name]
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new BridgeError('invalid', `${name} is true or false`)
  return value
}
