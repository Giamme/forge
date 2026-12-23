// The broker's route, as the page calls it for a frame (/app/extensions/call): the page knows whose frame a
// call comes from and says so. confirmed is the page's own word that the user confirmed a change in the app's
// dialog, and tool that the call answers a live tool, in the project the AI works in; a frame can say neither.
import { again, NO_ANSWER, unanswered } from './again'
import { methodDef } from './bridge-api'
import { BridgeError, type BrokerAnswer, type Bytes } from './bridge-host'

export interface BrokerOptions {
  signal?: AbortSignal
  confirmed?: boolean
  tool?: boolean
}

// The calls that come to the same when they are asked twice, so one that gets lost on its way is asked again. What the
// page carries out itself is only a question here: whether the extension may.
const TWICE = /^(store|settings)\.|^files\.(list|read|watch)$|^runs\.events$|^secrets\.status$/

export async function brokerCall(key: string, project: string, method: string, params: unknown, { signal, confirmed, tool }: BrokerOptions = {}): Promise<BrokerAnswer> {
  const call = JSON.stringify({ key, project, method, params, ...(confirmed ? { confirmed } : {}), ...(tool ? { tool } : {}) })
  const { long, answers } = methodDef(method) ?? {}
  if (long && answers === 'broker') return longCall(call, signal)
  const ask = async () =>
    answerOf(
      await fetch('/app/extensions/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: call,
        signal,
      }),
    )
  return (answers === 'page' || TWICE.test(method) ? again(ask) : ask()).catch(noAnswer)
}

// NotMade is a call whose connection never came about: nobody has seen it.
class NotMade extends BridgeError {}

// longCall makes a call that waits for a program or a host on a websocket of its own. A request holds a connection
// until it is answered, and a browser opens six to one server for all its windows together: a few such calls would
// leave none for the app's own requests, and every window would stand still. Ending the signal ends the call.
export function longCall(call: string, signal?: AbortSignal, open: (url: string) => WebSocket = (url) => new WebSocket(url), at: Location = window.location): Promise<BrokerAnswer> {
  const make = () =>
    new Promise<BrokerAnswer>((resolve, reject) => {
      if (signal?.aborted) return reject(new BridgeError('cancelled', 'the call was cancelled'))
      const socket = open(`${at.protocol === 'https:' ? 'wss' : 'ws'}://${at.host}/app/extensions/call`)
      const over = (end: () => void) => {
        signal?.removeEventListener('abort', cancel)
        socket.onopen = socket.onmessage = socket.onclose = null
        socket.close()
        end()
      }
      const cancel = () => over(() => reject(new BridgeError('cancelled', 'the call was cancelled')))
      signal?.addEventListener('abort', cancel, { once: true })
      let gone: BridgeError = new NotMade('unavailable', NO_ANSWER)
      socket.onopen = () => {
        gone = new BridgeError('unavailable', `${NO_ANSWER}: the call broke off`)
        socket.send(call)
      }
      socket.onmessage = ({ data }: MessageEvent<string>) => {
        const { status, body } = JSON.parse(data) as { status: number; body: BrokerAnswer & { detail?: string } }
        over(() => (status === 200 ? resolve(body) : reject(refused(status, body))))
      }
      socket.onclose = () => over(() => reject(gone))
    })
  return again(make, (error) => error instanceof NotMade)
}

// brokerPut sends a file's bytes as they are (files.put): they need no base64 and no room in a message.
export async function brokerPut(key: string, project: string, folder: string, path: string, data: Bytes, { signal, tool }: BrokerOptions = {}): Promise<BrokerAnswer> {
  const query = new URLSearchParams({ key, project, folder, path, ...(tool ? { tool: '1' } : {}) })
  const response = await fetch(`/app/extensions/file?${query}`, {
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
