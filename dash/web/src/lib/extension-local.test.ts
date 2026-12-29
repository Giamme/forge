import { describe, expect, it, vi } from 'vitest'
import { callLocal, type LocalAsk, type LocalHears } from './extension-local'

// A websocket of the app's, with the app's part played by the test.
class AppSocket {
  binaryType = ''
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  readonly sent: unknown[] = []
  closed = 0
  readonly url: string
  constructor(url: string) {
    this.url = url
  }
  send(data: unknown) {
    this.sent.push(data)
  }
  close() {
    this.closed++
  }
  says(message: object | ArrayBuffer) {
    this.onmessage?.({ data: message instanceof ArrayBuffer ? message : JSON.stringify(message) })
  }
}

const ASK: LocalAsk = { key: 'user:talks', program: 'ollama', method: 'POST', path: '/api/chat', query: '', headers: {}, stream: true }

function begin(body: ArrayBuffer | null = null, signal = new AbortController().signal) {
  let socket!: AppSocket
  const heard: unknown[] = []
  const hears: LocalHears = { answer: (answer) => heard.push(answer), part: (part) => heard.push(part) }
  const done = callLocal(ASK, body, hears, signal, (url) => (socket = new AppSocket(url)) as unknown as WebSocket)
  socket?.onopen?.()
  return { socket, heard, done }
}

describe('a call to a local program', () => {
  it('goes on a websocket of its own: what is asked, and then its body in pieces', async () => {
    const body = new Uint8Array((512 << 10) + 3).fill(7).buffer
    const { socket, heard, done } = begin(body)
    expect(socket.url).toMatch(/^ws:\/\/.+\/app\/extensions\/local\/call$/)
    expect(socket.binaryType).toBe('arraybuffer')
    expect(JSON.parse(socket.sent[0] as string)).toEqual({ ...ASK, body: body.byteLength })
    expect(socket.sent.slice(1).map((piece) => (piece as Uint8Array).byteLength)).toEqual([512 << 10, 3])
    socket.says({ type: 'answer', status: 200, headers: { 'content-type': 'application/x-ndjson' } })
    socket.says({ type: 'part', text: '{"n": 1}' })
    socket.says({ type: 'part', text: 'x', event: 'delta', id: '7' })
    socket.says({ type: 'part' }) // an event with nothing in it
    socket.says(Uint8Array.of(1, 2).buffer)
    socket.says({ type: 'end' })
    expect(await done).toBe(true)
    expect(heard).toEqual([{ status: 200, headers: { 'content-type': 'application/x-ndjson' } }, { text: '{"n": 1}' }, { text: 'x', event: 'delta', id: '7' }, { text: '' }, { bytes: Uint8Array.of(1, 2).buffer }])
    expect(socket.closed).toBe(1)
  })

  it('answers false for a change that the user is to confirm first', async () => {
    const { socket, done } = begin()
    expect(JSON.parse(socket.sent[0] as string)).toMatchObject({ body: 0 })
    socket.says({ type: 'page' })
    expect(await done).toBe(false)
  })

  it('says what the app refused, and that the app went away', async () => {
    const refused = begin()
    refused.socket.says({ type: 'error', error: { kind: 'permission', message: 'not one of the calls' } })
    await expect(refused.done).rejects.toMatchObject({ kind: 'permission', message: 'not one of the calls' })
    const gone = begin()
    gone.socket.onclose?.()
    await expect(gone.done).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('ends with its signal, and then hears nothing more', async () => {
    const stop = new AbortController()
    const { socket, heard, done } = begin(null, stop.signal)
    stop.abort()
    await expect(done).rejects.toMatchObject({ kind: 'cancelled' })
    expect(socket.closed).toBe(1)
    socket.says({ type: 'part', text: 'late' })
    expect(heard).toEqual([])
    const open = vi.fn()
    await expect(callLocal(ASK, null, { answer() {}, part() {} }, stop.signal, open)).rejects.toMatchObject({ kind: 'cancelled' })
    expect(open).not.toHaveBeenCalled()
  })
})
