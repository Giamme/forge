// The app's own endpoints (/app/...) and forge's data (/api/..., forge-ui's JSON API through the app).
// Writes are JSON, which the server requires.
import { again, NO_ANSWER, unanswered } from './again'
import { ask } from './token'

export class RequestError extends Error {
  readonly status: number
  readonly code?: string // the answer's "error": "in use", "busy", "read-only"...
  readonly body?: unknown // the whole answer, for what a refusal names (an update's "uses")
  constructor(status: number, message: string, code?: string, body?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.body = body
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  // Every write is JSON, a DELETE with no body too: the server refuses any other content type.
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (method !== 'GET') headers['Content-Type'] = 'application/json'
  const init = { method, headers, signal, ...(body !== undefined && { body: JSON.stringify(body) }) }
  const send = async () => {
    const response = await ask(path, init)
    return { response, text: await response.text() }
  }
  // A read, or a value that is set, comes to the same when it is asked twice.
  const { response, text } = await (method === 'GET' || method === 'PUT' ? again(send) : send()).catch((error: unknown) => {
    throw unanswered(error) ? new TypeError(NO_ANSWER, { cause: error }) : error
  })
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    // not JSON: reported below by status
  }
  if (!response.ok) {
    const detail = (data as { detail?: string; error?: string } | null) ?? null
    throw new RequestError(response.status, detail?.detail || detail?.error || `${method} ${path}: ${response.status}`, detail?.error, data)
  }
  return data as T
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
}

export type ForgeState = 'found' | 'missing' | 'too-old'
export type DataServerState = 'starting' | 'up' | 'down' | 'stopped' | 'no-python' | 'no-forge'

// /app/status and the "status" topic (internal/app.Status).
export interface AppStatus {
  app: string
  version: string
  os?: string // the computer's system: darwin, linux or windows. The browser may be on another one
  read_only: boolean // the app changes nothing now: started read-only, or the setting is on
  read_only_flag?: boolean // started with --read-only, which the setting cannot undo
  settings?: string // the settings file, ~ for the home folder
  state?: string // the folder of what the app remembers (notifications, the command log)
  forge: {
    state: ForgeState
    root?: string
    version?: string
    min_version: string
    source?: string
    searched?: string[]
  }
  python: { command: string[]; version: string } | null
  min_python: string
  data_server: {
    state: DataServerState
    port?: number
    pid?: number
    version?: string
    build?: string
    restarts: number
    error?: string
    retry_in?: number
    since: string
  }
}
