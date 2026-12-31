// The check of a board with no app (`forge dash board check --full`): the program's folder in place of the app's bridge, and what
// the page tells the program.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Desk } from '../../../internal/extensions/builtin/design/ai/desk.js'
import { inAll } from '../../../internal/extensions/builtin/design/ai/review.js'
import { folderBridge } from '../../../internal/extensions/builtin/design/doc/folder.js'
import { drawsInJsdom } from './design-desk.js'
import { fakeBridge } from './fake-bridge.js'

beforeAll(drawsInJsdom)
afterEach(() => vi.unstubAllGlobals())

const page = (body) => `<!doctype html>\n<html lang="en">\n  <head>\n    <title>Home</title>\n    <link rel="stylesheet" href="../tokens.css" />\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const frame = (id, more = {}) => ({ id, title: id, file: 'frames/home.html', x: 0, y: 0, width: 1280, height: 800, ...more })
const boardWith = (frames, body, more = {}) => ({
  'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames }),
  'shop/tokens.css': ':root { --accent: #2f5fd0; }\n',
  'shop/frames/home.html': page(body),
  ...more,
})

// served has the program's answers come from files in memory, as bench.go gives them.
function served(files) {
  const { bridge } = fakeBridge(files)
  const asked = []
  vi.stubGlobal('fetch', async (address) => {
    const url = new URL(address)
    asked.push(url.pathname + url.search)
    const { folder, path, deep } = Object.fromEntries(url.searchParams)
    try {
      return new Response(JSON.stringify(await bridge.files[url.pathname.split('/').at(-1)]({ folder, path, deep: !!deep })))
    } catch ({ kind, message }) {
      return new Response(JSON.stringify({ kind, message }), { status: 404 })
    }
  })
  return asked
}
const HERE = 'http://127.0.0.1:4000/key/'
const check = (files, kept) => {
  served(files)
  return new Desk(document.body).on({ ...folderBridge(HERE, kept), by: 'a test' }, 'shop', inAll)
}

describe('a board with no app', () => {
  it('is read from the program, with the reasons it gives, and nothing of it is written', async () => {
    const asked = served(boardWith([frame('home')], '<h1>Tea</h1>'))
    const { files } = folderBridge(HERE)
    expect((await files.read({ folder: 'design/boards', path: 'shop/tokens.css' })).text).toContain('--accent')
    expect(asked).toEqual(['/key/~files/read?folder=design%2Fboards&path=shop%2Ftokens.css'])
    await expect(files.read({ folder: 'design/boards', path: 'shop/none.css' })).rejects.toMatchObject({ kind: 'unavailable' })
    await expect(files.write({ folder: 'design/boards', path: 'shop/a.css', text: '' })).rejects.toMatchObject({ kind: 'read_only' })
  })

  it('is told what is wrong with it as plain data, the grave first, with the frames and the elements it is about', async () => {
    const said = await check(boardWith([frame('home'), frame('phone', { x: 1400, width: 390 })], '<h1>Tea</h1><button><svg data-icon="trash-2"></svg></button>'))
    expect(JSON.parse(JSON.stringify(said))).toEqual(expect.objectContaining({ drawn: 2, system_only: false }))
    const nameless = said.findings.find(({ title }) => title === 'A button without a name')
    // Both frames show the page: it is said once.
    expect(nameless).toMatchObject({ frames: ['home', 'phone'], file: 'frames/home.html', at: ['button'], grave: false, mend: expect.any(String) })
    expect(said.findings.findIndex(({ grave }) => !grave)).toBeGreaterThanOrEqual(said.findings.filter(({ grave }) => grave).length)
    expect(new Set(said.findings.map(({ id }) => id)).size).toBe(said.findings.length)
  })

  it('looks at one page in another mode as well, and holds the board to its system where that is asked', async () => {
    const files = boardWith([frame('home'), frame('same', { x: 1400 }), frame('compact', { x: 2800, modes: { density: 'compact' } })], '<h1 style="color: #ff0000">Tea</h1>')
    expect((await check(files)).drawn).toBe(2)
    const held = await check(files, new Map([['only:shop', true]]))
    expect(held.system_only).toBe(true)
    expect(held.findings.some(({ kind, grave }) => kind === 'system' && grave)).toBe(true)
  })
})
