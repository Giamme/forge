// The broker's route, as the page calls it for a frame (/app/extensions/call): the page knows whose frame a
// call comes from and says so. confirmed is the page's own word that the user confirmed a change in the app's
// dialog, and tool that the call answers a live tool, in the project the AI works in; a frame can say neither.
import { methodDef } from './bridge-api'
import { BridgeError, type BrokerAnswer, type Bytes } from './bridge-host'

export interface BrokerOptions {
  signal?: AbortSignal
  confirmed?: boolean
  tool?: boolean
}

export async function brokerCall(key: string, project: string, method: string, params: unknown, { signal, confirmed, tool }: BrokerOptions = {}): Promise<BrokerAnswer> {
  const call = JSON.stringify({ key, project, method, params, ...(confirmed ? { confirmed } : {}), ...(tool ? { tool } : {}) })
  const { long, answers } = methodDef(method) ?? {}
  if (long && answers === 'broker') return longCall(call, signal)
  const response = await fetch('/app/extensions/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: call,
    signal,
  })
  return answerOf(response)
}

// longCall makes a call that waits for a program or a host on a websocket of its own. A request holds a connection
// until it is answered, and a browser opens six to one server for all its windows together: a few such calls would
// leave none for the app's own requests, and every window would stand still. Ending the signal ends the call.
export function longCall(call: string, signal?: AbortSignal, open: (url: string) => WebSocket = (url) => new WebSocket(url), at: Location = window.location): Promise<BrokerAnswer> {
  return new Promise((resolve, reject) => {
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
    socket.onopen = () => socket.send(call)
    socket.onmessage = ({ data }: MessageEvent<string>) => {
      const { status, body } = JSON.parse(data) as { status: number; body: BrokerAnswer & { detail?: string } }
      over(() => (status === 200 ? resolve(body) : reject(refused(status, body))))
    }
    socket.onclose = () => over(() => reject(new BridgeError('unavailable', 'the app did not answer: the call broke off')))
  })
}

// brokerPut sends a file's bytes as they are (files.put): they need no base64 and no room in a message.
export async function brokerPut(key: string, project: string, folder: string, path: string, data: Bytes, { signal, tool }: BrokerOptions = {}): Promise<BrokerAnswer> {
  const query = new URLSearchParams({ key, project, folder, path, ...(tool ? { tool: '1' } : {}) })
  const response = await fetch(`/app/extensions/file?${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
    body: data as BodyInit,
    signal,
  })
  return answerOf(response)
}

async function answerOf(response: Response): Promise<BrokerAnswer> {
  const answer = (await response.json().catch(() => null)) as (BrokerAnswer & { detail?: string }) | null
  if (!response.ok || !answer) throw refused(response.status, answer)
  return answer
}

const refused = (status: number, answer: { detail?: string } | null) => new BridgeError('unavailable', answer?.detail ?? `the app answered ${status}`)
