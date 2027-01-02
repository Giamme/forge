// The app's end of an extension's bridge (Contract 2 of the extensions plan): it reads the frame's
// JSON-RPC calls from its MessagePort, keeps the limits, asks the broker (POST /app/extensions/call)
// about every call that needs a permission or that the server carries out, and runs the workbench's own
// methods (PageMethods) once allowed. The page knows whose frame the port is: an id inside a message
// is never read. A call the page refuses (too many at once, too large, no click) is reported to the
// broker, which keeps it with its own refusals in the extension's problems.
//
// The other way round, ask sends the frame a request of the app's (REQUESTS: a live tool's call, a
// slot's marks), which the page's kit answers over the same port. What the frame calls while it answers
// one, naming it (for), works in that request's scope: the project the AI works in. A call may also name the project that
// it was begun in (project), for when another one is picked before it comes (past-projects.ts).
// @ts-expect-error -- plain JavaScript, the kit's own: a page asks the same before it sends
import { unfit as unfitFor } from '../../../internal/extensions/kit/fit.js'
import { problemText } from './bridge'
import { ERRORS, LIMITS, methodDef, type ErrorKind } from './bridge-api'
import { bare } from './hidden'
import { inSteps } from './patience'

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
  error?: { kind: ErrorKind; message: string; off?: boolean; gone?: boolean } // off: the extension is not on any more; gone: the project's folder is not there
}

// CallScope is the request of the app's a call is made to answer: its project, which need not be the
// one the page shows. Only the page makes one, with the request; a frame names the request by its id.
export interface CallScope {
  project: string // the project's root
  reads?: boolean // an AI's call of a tool that only reads: no file of the project is changed for its answer
  other?: boolean // a project that is not picked, which the extension may read in (the permission projects) and nothing else
}

// What a page method gets besides its parameters.
export interface CallContext {
  id: string | number // the frame's own name for the call, for events that belong to it
  scope?: CallScope
  // here says whether the person is at the extension: what they did last, they did in a page of it. Never for a call that
  // answers a request of the app's (an AI's). What takes the person elsewhere is only offered to them otherwise.
  here(): Promise<boolean>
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
  broker: (method: string, params: unknown, signal: AbortSignal, scope?: CallScope) => Promise<BrokerAnswer>
  report: (method: string, kind: ErrorKind | 'script', problem: string) => void
  methods: PageMethods
  // activated: the user clicked or typed in the frame just now (the browser's user activation, and the
  // focus in the frame); 'soon' while that is not known yet.
  activated: () => boolean
  here?: () => boolean // the person is at this frame, or at another of the extension; never at a page nobody sees
  // scopeOf is where a call goes that names a project by its id: undefined for the picked one, where every other call goes
  // too. It throws where it can go to that project no more.
  scopeOf?: (project: string) => CallScope | undefined
  timeout?: number // ms; a call not answered by then ends with timeout
  heard?: () => void // the frame's page said its first word over the port, so it has read its hello
}

const encoder = new TextEncoder()

// unfit is why a value a page sent is not to be written as JSON, kept or handed on; '' when it is fit for that.
const unfit = (value: unknown) => (unfitFor as (value: unknown, limits: typeof LIMITS) => 'large' | 'deep' | '')(value, LIMITS)

// sizeOf is a message's size in bytes, as JSON; Infinity when it does not turn into JSON.
export function sizeOf(value: unknown): number {
  try {
    const text = JSON.stringify(value)
    return text === undefined ? 0 : text.length > LIMITS.message ? Infinity : encoder.encode(text).length
  } catch {
    return Infinity
  }
}

// A file's bytes, as a frame sends them: a Blob, an ArrayBuffer or a view of one. Structured cloning
// makes them in another realm than the page's at times, so they are told by what they are, not by
// instanceof.
export type Bytes = Blob | ArrayBuffer | ArrayBufferView

export function isBytes(value: unknown): value is Bytes {
  if (!value || typeof value !== 'object') return false
  return ArrayBuffer.isView(value) || ['[object ArrayBuffer]', '[object Blob]', '[object File]'].includes(Object.prototype.toString.call(value))
}

// CARRY are the methods with a parameter that may be bytes, past the size of a message: each has its own limit.
const CARRY = new Map([
  ['files.put', 'data'],
  ['ui.save', 'data'],
  ['local.fetch', 'body'],
  ['local.stream', 'body'],
  ['sound.play', 'data'],
])

// carriedBy is the parameter of a call that holds a file, if one does: its bytes, or a text that the user saves as one.
function carriedBy(method: string, params: Params): string | undefined {
  const name = CARRY.get(method)
  if (method === 'ui.save' && typeof params.text === 'string') return 'text'
  return name !== undefined && isBytes(params[name]) ? name : undefined
}

const ONLY_READS = 'changes something in a project that is not the picked one: there an extension only reads'

// buffersOf are the bytes that a message to the frame hands over: it needs no copy of what the page keeps nothing of.
function buffersOf(value: unknown): ArrayBuffer[] {
  const { body, bytes } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  return [body, bytes].filter((one) => one instanceof ArrayBuffer)
}

// LAST is what a page may still call for once it is left: it writes what it has begun, and may have to say that it could
// not.
const LAST = /^(files\.(?!watch$)|store\.|ui\.toast$)/

// Left is what the kit of a page that is left says of it: whether it has more to write, and whether it says itself that
// something is not saved.
export interface Left {
  more: boolean
  unsaved: boolean
}

interface Asked {
  resolve: (result: unknown) => void
  reject: (error: BridgeError) => void
  scope?: CallScope
}

const hosts = new Set<BridgeHost>() // of the pages there are now

// lastWords has every page that is there write what the person did last in it, as the app is about to end.
export async function lastWords(): Promise<void> {
  await Promise.all([...hosts].map((host) => host.finished()))
}

export class BridgeHost {
  private readonly port: MessagePort
  private readonly options: HostOptions
  private readonly calls = new Map<string | number, { method: string; controller: AbortController }>()
  private readonly kept = new Map<string, () => void>()
  private readonly asked = new Map<string, Asked>() // the app's requests the frame has not answered yet
  private next = 0
  private closed = false
  private died = false // the browser closed its page, or it is stuck (pulse.ts)
  private problems = 0 // script errors told, ten per page at most
  private left: { told: (how: Left) => void; methods: PageMethods } | undefined

  constructor(port: MessagePort, options: HostOptions) {
    this.port = port
    this.options = options
    port.onmessage = (event) => void this.receive(event.data)
    hosts.add(this)
  }

  // emit sends an event; nothing once closed. What the app says to the frame, in an event or an answer, is not counted:
  // each of its sources has a limit of its own (a program's output, a file, an answer from a host). LIMITS.message holds
  // for what the frame sends.
  emit(event: string, params: unknown) {
    if (this.closed) return
    this.port.postMessage({ jsonrpc: '2.0', method: event, params }, buffersOf(params))
  }

  // ask sends the frame a request of the app's and waits for its answer, timeout ms at most. What the
  // frame calls to answer it works in scope.
  ask(method: string, params: unknown, { timeout = 30_000, scope, signal }: { timeout?: number; scope?: CallScope; signal?: AbortSignal } = {}): Promise<unknown> {
    if (this.closed) return Promise.reject(new BridgeError('unavailable', 'the page went away'))
    if (sizeOf(params) > LIMITS.message) return Promise.reject(new BridgeError('too_large', 'the request is over 1 MB'))
    const id = `app-${++this.next}`
    return new Promise((resolve, reject) => {
      const end = (kind: ErrorKind, why: string) => {
        if (!this.asked.has(id)) return
        if (!this.closed) this.port.postMessage({ jsonrpc: '2.0', method: 'cancel', params: { id } })
        this.asked.get(id)?.reject(new BridgeError(kind, why))
      }
      const given = () => end('cancelled', 'the call was cancelled')
      const timer = setTimeout(() => end('timeout', `the page did not answer in ${Math.round(timeout / 1000)} seconds`), timeout)
      const done = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', given)
        this.asked.delete(id)
      }
      this.asked.set(id, {
        scope,
        resolve: (result) => (done(), resolve(result)),
        reject: (error) => (done(), reject(error)),
      })
      signal?.addEventListener('abort', given, { once: true })
      this.port.postMessage({ jsonrpc: '2.0', id, method, params })
    })
  }

  // waited says whether somebody waits for an answer of the page.
  get waited(): boolean {
    return this.asked.size > 0
  }

  // dies has those who wait for its answer told, once a new page is in its place, that this one did not just go away.
  dies() {
    this.died = true
  }

  // leave tells the page that nobody sees it any more. What it asked for and follows ends, but for what it writes. told
  // hears from its kit how far that is, and methods are what it may call for besides.
  leave(told: (how: Left) => void, methods: PageMethods = {}) {
    this.left = { told, methods }
    for (const { method, controller } of this.calls.values()) if (this.ended(method)) controller.abort()
    this.forget()
    this.emit('page.left', {})
  }

  // finished leaves the page, where nobody has yet, and resolves once it has written what there was to write. One that says
  // nothing after first ms is stuck, or busy for too long, and none is waited for longer than most ms.
  finished(first = 2_000, most = 5_000): Promise<void> {
    return new Promise((done) => {
      if (this.closed) return done()
      const was = this.left
      let stop = inSteps(was ? most : first, done)
      const told = (how: Left) => {
        was?.told(how)
        stop()
        if (how.more) stop = inSteps(most, done)
        else done()
      }
      if (was) this.left = { ...was, told }
      else this.leave(told)
    })
  }

  private ended(method: string): boolean {
    return !!this.left && !LAST.test(method) && !Object.hasOwn(this.left.methods, method)
  }

  private forget() {
    const kept = [...this.kept.values()]
    this.kept.clear()
    for (const undo of kept) undo()
  }

  close() {
    if (this.closed) return
    this.closed = true
    hosts.delete(this)
    const why = this.died ? 'the page stopped while it was at this: the memory ran out, or it was stuck. It is open again now. Ask for less at a time' : 'the page went away while it was at this'
    for (const waiting of [...this.asked.values()]) waiting.reject(new BridgeError('unavailable', `${why}. What was asked for may be done all the same: look before you ask again`))
    for (const { controller } of this.calls.values()) controller.abort()
    this.calls.clear()
    this.forget()
    this.port.onmessage = null
    this.port.close()
  }

  // scopeFor is the project a call works in when it says so: with the request of the app's that it helps to answer (for),
  // which must not be over, or by the project's id (project).
  private scopeFor(message: Record<string, unknown>): CallScope | undefined {
    if (message.for !== undefined) {
      const asked = typeof message.for === 'string' ? this.asked.get(message.for) : undefined
      if (!asked) throw new BridgeError('cancelled', 'the request this call was for is over')
      return asked.scope
    }
    return typeof message.project === 'string' ? this.options.scopeOf?.(message.project) : undefined
  }

  private answer(id: string | number, result: unknown) {
    if (this.closed) return
    this.port.postMessage({ jsonrpc: '2.0', id, result: result === undefined ? null : result }, buffersOf(result))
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
    this.options.heard?.()
    const message = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null
    const id = message && (typeof message.id === 'string' || typeof message.id === 'number') ? message.id : null
    if (message?.jsonrpc === '2.0' && message.method === undefined && typeof id === 'string' && ('result' in message || 'error' in message)) {
      this.answered(id, message)
      return
    }
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      if (id !== null) this.refuse(id, '', 'invalid', 'a message is a JSON-RPC 2.0 call: {jsonrpc: "2.0", id, method, params}')
      return
    }
    const method = message.method
    const params = message.params === undefined || message.params === null ? {} : message.params
    if (id === null) {
      // The notifications a frame sends: cancel {id}; problem {message, where}, a script error of
      // its page for the extension's Problems list; and left {more, unsaved}, of a page that is left.
      if (method === 'cancel' && params && typeof params === 'object') {
        const target = (params as Params).id
        if (typeof target === 'string' || typeof target === 'number') this.calls.get(target)?.controller.abort('cancelled')
      }
      if (method === 'left' && params && typeof params === 'object') {
        const { more, unsaved } = params as Params
        this.left?.told({ more: more === true, unsaved: unsaved === true })
      }
      if (method === 'problem' && params && typeof params === 'object' && this.problems < 10) {
        this.problems++
        this.options.report('script', 'script', problemText(params as Params))
      }
      return
    }
    if (this.calls.has(id)) {
      this.refuse(id, method, 'invalid', `the id ${JSON.stringify(id).slice(0, 40)} is in use by a call not answered yet`)
      return
    }
    if (typeof params !== 'object' || Array.isArray(params)) {
      this.refuse(id, method, 'invalid', `${method.slice(0, 64)} takes an object of parameters`)
      return
    }
    const carried = carriedBy(method, params as Params)
    const told = carried ? { ...params, [carried]: null } : params
    const why = unfit(told)
    if (why === 'deep') {
      this.refuse(id, method, 'invalid', `the parameters of a ${method.slice(0, 64)} call nest over ${LIMITS.depth} levels deep`)
      return
    }
    if (why || sizeOf({ id, method, params: told }) > LIMITS.message) {
      this.refuse(id, method, 'too_large', `a ${method.slice(0, 64)} call over 1 MB`)
      return
    }
    if (this.calls.size >= LIMITS.calls) {
      this.refuse(id, method, 'busy', `a ${method.slice(0, 64)} call came while ${LIMITS.calls} calls of the page were not answered yet`)
      return
    }
    let scope: CallScope | undefined
    try {
      scope = this.scopeFor(message)
    } catch (error) {
      this.fail(id, error as BridgeError)
      return
    }
    if (this.ended(method)) {
      this.fail(id, new BridgeError('cancelled', 'nobody sees this page any more: it may only write what it has begun'))
      return
    }
    const controller = new AbortController()
    this.calls.set(id, { method, controller })
    const def = methodDef(method)
    if (def?.click && !(await inTime(this.options.activated))) {
      this.calls.delete(id)
      this.refuse(id, method, 'permission', `${method} came with no click or key in the frame just before`)
      return
    }
    const timer = def?.long ? undefined : setTimeout(() => controller.abort('timeout'), this.options.timeout ?? 30_000)
    try {
      // A method that does not watch the signal still ends with the call.
      const result = await Promise.race([this.run(id, method, params as Params, controller.signal, scope), whenAborted(controller.signal)])
      if (!controller.signal.aborted) this.answer(id, result)
      else this.fail(id, aborted(controller.signal))
    } catch (error) {
      if (controller.signal.aborted) this.fail(id, aborted(controller.signal))
      else if (error instanceof BridgeError) this.fail(id, error)
      else this.fail(id, new BridgeError('unavailable', error instanceof Error ? error.message : String(error)))
    } finally {
      clearTimeout(timer)
      this.calls.delete(id)
    }
  }

  // answered ends a request of the app's with the frame's answer.
  private answered(id: string, message: Record<string, unknown>) {
    const asked = this.asked.get(id)
    if (!asked) return
    if (!('error' in message)) {
      const why = unfit(message.result)
      if (why) asked.reject(new BridgeError('invalid', why === 'deep' ? `the page's answer nests over ${LIMITS.depth} levels deep` : "the page's answer holds too much"))
      else asked.resolve(message.result)
      return
    }
    const error = (message.error && typeof message.error === 'object' ? message.error : {}) as { message?: unknown; data?: { kind?: unknown } }
    const kind = error.data?.kind
    asked.reject(
      new BridgeError(typeof kind === 'string' && kind in ERRORS ? (kind as ErrorKind) : 'invalid', typeof error.message === 'string' ? error.message.slice(0, 2000) : 'the page gave no reason'),
    )
  }

  private async run(id: string | number, method: string, params: Params, signal: AbortSignal, scope?: CallScope): Promise<unknown> {
    const def = methodDef(method)
    const own = this.left?.methods[method] ?? this.options.methods[method]
    if ((scope?.reads || scope?.other) && def?.changes && params.folder !== '~own') {
      const why = scope.other ? `${method} ${ONLY_READS}` : `${method} from a tool that only reads: the manifest says "changes": "document" of one that changes files`
      this.options.report(method, 'permission', why)
      throw new BridgeError('permission', why)
    }
    // A workbench method that needs nothing is the page's alone; everything else, and any name the
    // table does not have, the broker decides on (and keeps a refusal).
    if (!(def && def.answers === 'page' && def.permission === '' && !def.later)) {
      // The broker decides; the bytes themselves go in a request of their own (files.put, local.fetch), or nowhere.
      const carried = carriedBy(method, params)
      const told = carried ? { ...params, [carried]: undefined } : params
      const answer = await this.options.broker(method, told, signal, scope)
      // It was turned off meanwhile, and its page goes with it: an answer would only be an error in that. Should the
      // page stay, the call ends with its time.
      if (answer.error?.off) return new Promise<never>(() => {})
      if (answer.error) throw new BridgeError(answer.error.kind in ERRORS ? answer.error.kind : 'unavailable', answer.error.message)
      if (!answer.page) return answer.result
      // The broker ran an action that reads itself: this one changes something.
      if (scope?.other && method === 'act') {
        const why = `act ${JSON.stringify(params.name)} ${ONLY_READS}`
        this.options.report(method, 'permission', why)
        throw new BridgeError('permission', why)
      }
    }
    if (!own) throw new BridgeError('unavailable', `${method} comes with a later version of the app`)
    return await own(params, {
      id,
      scope,
      here: async () => !scope && (await inTime(() => !!this.options.here?.())),
      emit: (event, data) => this.emit(event, data),
      keep: (name, undo) => {
        const last = this.kept.get(name)
        this.kept.delete(name)
        last?.()
        if (undo) {
          if (this.closed || this.left) undo()
          else this.kept.set(name, undo)
        }
      },
      signal,
    })
  }
}

// A frame of another process (an extension's, with its opaque origin) tells the page of its click
// through the browser, and that can reach the page a moment after the frame's own message about it:
// inTime looks again for a short while before it says no.
export const ACTIVATION_GRACE = 250

async function inTime(look: () => boolean): Promise<boolean> {
  for (let waited = 0; ; waited += 25) {
    if (look()) return true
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

// cut is a text of which too much is no reason to refuse it: what is over goes.
export function cut(params: Params, name: string, most: number, required = true): string {
  const value = params[name]
  if (typeof value !== 'string' || value.length <= most) return text(params, name, most, required)
  return `${value.slice(0, most - 1).replace(/(\s+|[\uD800-\uDBFF])$/, '')}…`
}

// shownText reads words that the app shows among its own: without the letters that do not show, some of which turn the
// words around them. read is how they are read: text, or cut.
export function shownText(params: Params, name: string, most: number, required = true, read = text): string {
  const words = bare(read(params, name, most, required))
  if (required && !words.trim()) throw new BridgeError('invalid', `${name} has no letter that shows`)
  return words
}

export function flag(params: Params, name: string, fallback: boolean): boolean {
  const value = params[name]
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new BridgeError('invalid', `${name} is true or false`)
  return value
}
