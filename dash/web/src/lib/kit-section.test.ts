// What the kit tells the app of how high a section's page is (kit/forge-kit.js, fitSection), and that it still waits.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let app: MessagePort
let high: number // px, the page
let wide: number
let grown: () => void // the browser says that the page is higher or lower
let forge: { hello: Promise<unknown>; files: { list(): Promise<unknown> } }
let held: ((answer: unknown) => void)[] // the app's answers about files, which it is slow with
const told: unknown[] = []

beforeEach(async () => {
  high = 60
  wide = 300
  held = []
  told.length = 0
  vi.stubGlobal('ResizeObserver', class {
    constructor(tell: () => void) {
      grown = tell
    }
    observe() {}
  })
  vi.spyOn(document.body, 'getBoundingClientRect').mockImplementation(() => ({ height: high, width: wide }) as DOMRect)
  const ready = new Promise<string>((resolve) => {
    vi.spyOn(window, 'postMessage').mockImplementation((data: { forge?: string; nonce: string }) => {
      if (data.forge === 'ready') resolve(data.nonce)
    })
  })
  vi.resetModules()
  document.body.innerHTML = '<p>Reading the checks</p>'
  Object.assign(document.body.style, { margin: '0', padding: '0' })
  ;({ forge } = (await import('../../../internal/extensions/kit/forge-kit.js')) as unknown as { forge: typeof forge })
  const { port1, port2 } = new MessageChannel()
  app = port1
  app.onmessage = ({ data }) => {
    if (data.method === 'pieces.resize') told.push(data.params)
    const answer = (result: unknown) => app.postMessage({ jsonrpc: '2.0', id: data.id, result })
    if (data.method === 'files.list') held.push(answer)
    else if (data.id !== undefined) answer({})
  }
  const params = { nonce: await ready, version: 1, extension: { id: 'x', name: 'X' }, piece: { id: 'checks', slot: 'project.sections', kind: 'section', fit: true }, theme: { mode: 'dark', tokens: {} } }
  window.dispatchEvent(new MessageEvent('message', { data: { jsonrpc: '2.0', method: 'hello', params }, source: window, ports: [port2] }))
  await forge.hello
})

afterEach(() => {
  app.close()
  document.body.innerHTML = ''
  document.body.removeAttribute('style')
  delete document.documentElement.dataset.fdThere
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const there = () => vi.waitFor(() => expect(told).toEqual([{ height: 60, busy: true }, { height: 60 }]))

it('is busy until the page has come in, and tells the height when it changes from then on', async () => {
  await there()
  grown()
  high = 84.3
  grown()
  await vi.waitFor(() => expect(told.slice(2)).toEqual([{ height: 85 }]))
})

it('says that the page is busy for as long as something in it is, also where that leaves it as high as it was', async () => {
  await there()
  document.body.innerHTML = '<div aria-busy="true"></div>'
  grown()
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 60, busy: true }))
  document.body.innerHTML = '<p>Nothing ran on its branch.</p>'
  await vi.waitFor(() => expect(told.slice(2)).toEqual([{ height: 60, busy: true }, { height: 60 }]))
})

it('tells the end of that at once', async () => {
  await there()
  const [real, later] = [globalThis.setTimeout, vi.spyOn(globalThis, 'setTimeout')]
  later.mockImplementation(((run: () => void, ms?: number) => (ms === 250 ? 1 : real(run, ms))) as typeof setTimeout) // it does not look again by itself
  const [row] = document.body.children
  row.setAttribute('aria-busy', 'true')
  grown()
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 60, busy: true }))
  row.removeAttribute('aria-busy')
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 60 }))
})

it('says that there is nothing in the page yet, but not for good', async () => {
  await there()
  const now = vi.spyOn(performance, 'now')
  document.body.style.padding = '2px 12px 12px'
  high = 14 // it draws once it has read
  grown()
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 0, busy: true }))
  high = 90
  grown()
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 90 }))
  high = 14 // it turns to another run, and finds nothing to show for that one
  grown()
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 0, busy: true }))
  const later = performance.now() + 4000
  now.mockImplementation(() => later)
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 14 }))
})

it('says nothing where it is out of sight, folded or in a tab behind another', async () => {
  await there()
  high = wide = 0
  grown()
  document.body.innerHTML = '<div aria-busy="true"></div>'
  high = wide = 300
  grown()
  await vi.waitFor(() => expect(told.slice(2)).toEqual([{ height: 300, busy: true }]))
})

it('is busy too while it reads what it opens with', async () => {
  await there()
  const list = forge.files.list()
  await vi.waitFor(() => expect(held).toHaveLength(1))
  high = 20
  grown()
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 20, busy: true }))
  held[0]({ files: [] })
  await list
  await vi.waitFor(() => expect(told.at(-1)).toEqual({ height: 20 }))
})
