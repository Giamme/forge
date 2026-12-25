// The broker's route, as the page calls it for a frame (/app/extensions/call): the page knows whose frame a
// call comes from and says so. confirmed is the page's own word that the user confirmed a change in the app's
// dialog, and tool that the call answers a live tool, in the project the AI works in; a frame can say neither.
import { again, NO_ANSWER, unanswered } from './again'
import { methodDef } from './bridge-api'
import { BridgeError, type BrokerAnswer, type Bytes } from './bridge-host'
import { ask, openSocket } from './token'

export interface BrokerOptions {
  signal?: AbortSignal
  confirmed?: boolean
  tool?: boolean
}

// The calls that come to the same when they are asked twice, so one that gets lost on its way is asked again. What the
// page carries out itself is only a question here: whether the extension may.
const TWICE = /^(store|settings)\.|^files\.(list|read|watch)$|^runs\.events$|^secrets\.status$/

// A request holds a connection until it is answered, and a browser opens six to one server for all its windows together.
// So each call that waits for a program or a host goes on a websocket of its own. And so do the others that only ask,
// once two calls are under way: for a list of runs alone, extensions ask some twenty things at once, and where answers
// take their time the app's own page would wait behind them all. What changes something stays a request: those come in the
// order in which they were made.
const REQUESTS = 2
const ASKS = /\.(get|list|read|keys|status|events)$/
let requests = 0

export async function brokerCall(key: string, project: string, method: string, params: unknown, { signal, confirmed, tool }: BrokerOptions = {}): Promise<BrokerAnswer> {
  const call = JSON.stringify({ key, project, method, params, ...(confirmed ? { confirmed } : {}), ...(tool ? { tool } : {}) })
  const { long, answers } = methodDef(method) ?? {}
  const twice = answers === 'page' || TWICE.test(method)
  const send = () => ((long && answers === 'broker') || (requests >= REQUESTS && ASKS.test(method)) ? onSocket(call, signal) : request(call, signal))
  return again(send, (error) => isLost(error, twice)).catch(noAnswer)
}

async function request(call: string, signal?: AbortSignal): Promise<BrokerAnswer> {
  requests++
  try {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
    return await answerOf(await ask('/app/extensions/call', { method: 'POST', headers, body: call, signal }))
  } finally {
    requests--
  }
}

// NotMade is a call whose connection never came about: nobody has seen it. BrokeOff is one that the app may have taken.
class NotMade extends BridgeError {}
class BrokeOff extends BridgeError {}

// isLost is whether a call without an answer is to be made again.
const isLost = (error: unknown, twice: boolean) => error instanceof NotMade || (twice && (error instanceof BrokeOff || unanswered(error)))

// Chrome holds a new websocket back for longer the more of them a page has not open yet: with sixteen each waits up to
// five seconds. So four at most are being opened, and the next waits until one of them is open.
const OPENING = 4
const outside: (() => void)[] = []
let opening = 0

// comeIn calls open once there is room for one more. What it answers says that this one is open, or not wanted any more.
function comeIn(open: () => void): () => void {
  let inside = false
  const enter = () => {
    inside = true
    opening++
    open()
  }
  if (opening < OPENING) enter()
  else outside.push(enter)
  return () => {
    const at = outside.indexOf(enter)
    if (at >= 0) outside.splice(at, 1)
    if (!inside) return
    inside = false
    opening--
    outside.shift()?.()
  }
}

// onSocket makes a call on a websocket of its own. Ending the signal ends the call.
function onSocket(call: string, signal?: AbortSignal): Promise<BrokerAnswer> {
  return new Promise<BrokerAnswer>((resolve, reject) => {
    if (signal?.aborted) return reject(new BridgeError('cancelled', 'the call was cancelled'))
    let socket: WebSocket | undefined
    const over = (end: () => void) => {
      signal?.removeEventListener('abort', cancel)
      if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = null
        socket.close()
      }
      through()
      end()
    }
    const cancel = () => over(() => reject(new BridgeError('cancelled', 'the call was cancelled')))
    signal?.addEventListener('abort', cancel, { once: true })
    let gone: BridgeError = new NotMade('unavailable', NO_ANSWER)
    const through = comeIn(() => {
      const { protocol, host } = window.location
      const mine = (socket = openSocket(`${protocol === 'https:' ? 'wss' : 'ws'}://${host}/app/extensions/call`))
      mine.onopen = () => {
        gone = new BrokeOff('unavailable', `${NO_ANSWER}: the call broke off`)
        mine.send(call)
        through()
      }
      mine.onmessage = ({ data }: MessageEvent<string>) => {
        const { status, body } = JSON.parse(data) as { status: number; body: BrokerAnswer & { detail?: string } }
        over(() => (status === 200 ? resolve(body) : reject(refused(status, body))))
      }
      mine.onclose = () => over(() => reject(gone))
    })
  })
}

// brokerPut sends a file's bytes as they are (files.put): they need no base64 and no room in a message.
export async function brokerPut(key: string, project: string, folder: string, path: string, data: Bytes, { signal, tool }: BrokerOptions = {}): Promise<BrokerAnswer> {
  const query = new URLSearchParams({ key, project, folder, path, ...(tool ? { tool: '1' } : {}) })
  const response = await ask(`/app/extensions/file?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
    body: data as BodyInit,
    signal,
  }).catch(noAnswer)
  return answerOf(response)
}

function noAnswer(error: unknown): never {
  throw unanswered(error) ? new BridgeError('unavailable', NO_ANSWER) : error
}

async function answerOf(response: Response): Promise<BrokerAnswer> {
  const answer = (await response.json().catch(() => null)) as (BrokerAnswer & { detail?: string }) | null
  if (!response.ok || !answer) throw refused(response.status, answer)
  return answer
}

const refused = (status: number, answer: { detail?: string } | null) => new BridgeError('unavailable', answer?.detail ?? `the app answered ${status}`)
