// The broker's route, as the page calls it for a frame (POST /app/extensions/call): the page knows
// whose frame a call comes from and says so. confirmed is the page's own word that the user confirmed
// a change in the app's dialog, and tool that the call answers a live tool, in the project the AI works
// in; a frame can say neither.
import { BridgeError, type BrokerAnswer, type Bytes } from './bridge-host'

export interface BrokerOptions {
  signal?: AbortSignal
  confirmed?: boolean
  tool?: boolean
}

export async function brokerCall(key: string, project: string, method: string, params: unknown, { signal, confirmed, tool }: BrokerOptions = {}): Promise<BrokerAnswer> {
  const response = await fetch('/app/extensions/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ key, project, method, params, ...(confirmed ? { confirmed } : {}), ...(tool ? { tool } : {}) }),
    signal,
  })
  return answerOf(response)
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
  if (!response.ok || !answer) throw new BridgeError('unavailable', answer?.detail ?? `the app answered ${response.status}`)
  return answer
}
