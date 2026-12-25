// The script that the server puts at the head of each page of an extension (internal/server/watch.js): the page wears the
// app's theme before anything else of it runs. It is a classic script, so it runs here with a window of its own.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

const code = readFileSync(resolve('../internal/server/watch.js'), 'utf8')
const root = document.documentElement
const worn = () => [root.dataset.theme, root.dataset.palette, root.style.getPropertyValue('--fd-module')]

afterEach(() => {
  root.removeAttribute('style')
  delete root.dataset.theme
  delete root.dataset.palette
})

type Listener = (event: { isTrusted: boolean }) => void

// runs has it in a frame of that name: what the page told the app, with what channel, and what it listens to.
function runs(name: string) {
  const said: unknown[] = []
  const ports: MessagePort[] = []
  const listens: Record<string, Listener> = {}
  const parent = { postMessage: (data: unknown, _to: string, sent: MessagePort[]) => void (said.push(data), ports.push(...sent)) }
  const addEventListener = (type: string, listener: Listener) => (listens[type] = listener)
  const frame = { name, document: { currentScript: { remove() {} }, documentElement: root }, parent, window: {}, addEventListener }
  new Function('frame', `with (frame) { ${code} }`)(frame)
  return { frame, said, port: ports[0], listens }
}

// begins says what the name is after it, and what the page told the app.
function begins(name: string) {
  const { frame, said, port } = runs(name)
  port.close()
  return { name: frame.name, said }
}

it('has a page wear the theme that its frame is named after, and leaves it the name', () => {
  const page = begins(JSON.stringify({ mode: 'light', palette: 'ember', tokens: { module: 'white' }, scale: 1 }))
  expect(worn()).toEqual(['light', 'ember', 'white'])
  expect(page).toEqual({ name: '', said: [{ forge: 'here' }] })
})

it('leaves a name alone that is no theme, and says nothing of it', () => {
  for (const name of ['', 'notes', '7', 'null', '{"mode":"dark"}', '{"mode":"wide","tokens":{"module":"red"}}']) {
    expect(begins(name)).toEqual({ name, said: [{ forge: 'here' }] })
    expect(worn()).toEqual([undefined, undefined, ''])
  }
})

it('tells the app of each press on a channel that no script of the page reaches, and of none that a script made', async () => {
  const { port, listens } = runs('')
  const told: unknown[] = []
  port.onmessage = ({ data }) => told.push(data)
  const reached = vi.spyOn(MessagePort.prototype, 'postMessage') // as the page could do, to have the channel
  listens.click({ isTrusted: false })
  listens.pointerdown({ isTrusted: true })
  listens.keydown({ isTrusted: true })
  await vi.waitFor(() => expect(told).toEqual([false, true]))
  expect(reached).not.toHaveBeenCalled()
  reached.mockRestore()
  port.close()
})
