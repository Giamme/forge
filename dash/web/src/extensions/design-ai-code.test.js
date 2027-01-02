// What an AI reads of a board for the code that it becomes: a frame as a component of the project, and beside what a run built of it.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { pictureBy } from '../../../internal/extensions/builtin/design/ai/beside.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { serveFiles } from './fake-bridge.js'

const page = (body) => `<!doctype html>\n<html>\n  <head>\n    <title>Page</title>\n    <link rel="stylesheet" href="../tokens.css" />\n  </head>\n  <body>\n${body}\n  </body>\n</html>\n`
const frame = { id: 'orders', title: 'Orders', file: 'frames/orders.html', x: 0, y: 0, width: 1280, height: 800, source: { route: '/orders' } }
let at
beforeAll(drawsInJsdom)
beforeEach(() => {
  serveFiles()
  at = deskOf({
    'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [frame] }),
    'shop/tokens.css': ':root {\n  --ink: #222;\n}\n',
    'shop/frames/orders.html': page('    <main><h1 style="color: var(--ink)">Orders</h1><button class="key" disabled>Pay</button></main>'),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('a frame', () => {
  it('is read as a component of the project, whole or one thing of it', async () => {
    const whole = await at.use('read', { frame: 'orders', as: 'react' })
    expect(whole).toContain('export function Orders')
    expect(whole).toContain('className="key"')
    const one = await at.use('read', { frame: 'orders', element: '.key', as: 'vue' })
    expect(one).toContain('<template>')
    expect(one).not.toContain('<h1')
  })
})

it('a link of a page to itself is told as that', async () => {
  await at.use('write', { frame: 'orders', html: '<a href="../frames/orders.html">Orders</a>' })
  expect(await at.use('read', { frame: 'orders' })).toMatch(/"Orders"[^\n]*leads to its own page/)
})

describe('what a run built', () => {
  const picture = (id, route, more = {}) => ({ id, name: id, route, width: 1280, wide: 1280, state: null, ...more })
  const runs = [
    { key: 'old', repo_root: '/shop', updated: 1 }, { key: 'abroad', repo_root: '/other', updated: 9 },
    { key: 'new', repo_root: '/shop', updated: 5 }, { key: 'words-only', repo_root: '/shop', updated: 7 },
  ]
  const pictures = { old: [picture('a', '/orders')], abroad: [picture('b', '/orders')], new: [picture('c', '/'), picture('d', '/orders'), picture('e', '/orders', { wide: 390, width: 390 })], 'words-only': [] }
  const beside = async (run) => {
    const asked = []
    vi.stubGlobal('Image', class { naturalWidth = 1280; naturalHeight = 800; set src(_at) { queueMicrotask(() => this.onload()) } })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage() {} })
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => 'blob:one', revokeObjectURL() {} }))
    const call = { ...at.call, runs: { list: async () => ({ runs }), pictures: async ({ run: key }) => ({ pictures: pictures[key] }), picture: async (what) => (asked.push(what), { type: 'image/png', data: new ArrayBuffer(4) }) } }
    const board = { name: 'shop', data: { frames: [frame] }, frames: [frame], assets: [], page: () => null }
    const { what } = await pictureBy({ board, project: { root: '/shop' } }, call, frame, { run, width: 1280 })
    return { what, asked }
  }

  it('of the newest run of this project that has a picture of the frame, at its size', async () => {
    const { what, asked } = await beside('latest')
    expect(asked).toEqual([{ run: 'new', id: 'd' }])
    expect(what).toContain('new')
  })

  it('of the run that is named, and of no other project\'s', async () => {
    expect((await beside('old')).asked).toEqual([{ run: 'old', id: 'a' }])
    await expect(beside('abroad')).rejects.toThrow('words-only')
    await expect(beside('words-only')).rejects.toThrow('source')
  })
})
