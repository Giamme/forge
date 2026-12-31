import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { copyBoard, dropBoard, looksOf, newBoard, sheets } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { Board, boardsOf } from '../../../internal/extensions/builtin/design/doc/board.js'
import { newSystem } from '../../../internal/extensions/builtin/design/doc/system.js'
import { goalOf } from '../../../internal/extensions/builtin/design/doc/goal.js'
import { bytesIn } from '../../../internal/extensions/builtin/design/view/files.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

let project
beforeEach(() => {
  project = fakeBridge({})
  serveFiles()
})
afterEach(() => vi.unstubAllGlobals())

const begin = (title, about = '') => newBoard(project.bridge, { title, about, frame: { title: 'Home', width: 390, height: 844 } })

it('makes a board of a name, one frame and the tokens it links', async () => {
  const name = await begin('Tea & biscuits', 'For who drinks tea.')
  expect(name).toBe('tea-biscuits')
  const board = await Board.open(project.bridge, name)
  expect(board.title).toBe('Tea & biscuits')
  expect(board.data.about).toBe('For who drinks tea.')
  expect(board.frames).toEqual([expect.objectContaining({ id: 'home', title: 'Home', width: 390, height: 844 })])
  expect(board.text(board.frames[0].file)).toContain('href="../tokens.css"')
  expect(board.text(board.frames[0].file)).toContain('href="../components.css"')
  expect(project.text('tea-biscuits/tokens.css')).toContain('--accent:')
  expect(project.text('tea-biscuits/components.css')).toContain('What dresses the board')
  expect(await begin('Tea & biscuits')).toBe('tea-biscuits-2')
})

it('has no steps to take back that were done to one which had its folder before', async () => {
  const board = await Board.open(project.bridge, await begin('Tea'))
  await board.change('Add a page', 'person', (draft) => draft.write('frames/terms.html', '<p>All</p>'))
  await dropBoard(project.bridge, 'tea')
  expect((await Board.open(project.bridge, await begin('Tea'))).undoes).toBe(null)
})

it('copies a board with all its files under another name', async () => {
  const name = await begin('Tea')
  project.put('tea/assets/cup.png', new Uint8Array([1, 2, 3]))
  const copy = await copyBoard(project.bridge, name, 'Coffee', async (path) => new TextEncoder().encode(project.text(`tea/${path}`)))
  expect(copy).toBe('coffee')
  expect((await boardsOf(project.bridge)).map((one) => one.title).sort()).toEqual(['Coffee', 'Tea'])
  expect(project.has('coffee/assets/cup.png')).toBe(true)
  expect(project.text('coffee/tokens.css')).toBe(project.text('tea/tokens.css'))

  // Where one of them cannot be read there is no copy, and no part of one.
  const before = project.paths()
  vi.stubGlobal('fetch', async (address) => new Response('not here', { status: address.endsWith('.png') ? 404 : 200 }))
  const read = bytesIn({ address: (path) => `~project/design/boards/tea/${path}` })
  await expect(copyBoard(project.bridge, name, 'Cocoa', read)).rejects.toThrow('assets/cup.png cannot be read')
  expect(project.paths()).toEqual(before)
})

it('looks like another board from the start: its tokens, and the typefaces they name', async () => {
  project.put('tea/board.json', JSON.stringify({ forge_design_board: 1, name: 'Tea', tokens: 'styles/tokens.css', frames: [] }))
  project.put('tea/styles/tokens.css', ':root { --ink: #111; --paper: url(../assets/paper.png); }\n@font-face { font-family: "Fraunces"; src: url("../assets/Fraunces.woff2"), url("https://fonts.example/f.woff2"); }\n')
  project.put('tea/assets/Fraunces.woff2', new Uint8Array([1, 2, 3]))
  project.put('tea/assets/other.png', new Uint8Array([4]))
  const asked = []
  const looks = await looksOf(await Board.open(project.bridge, 'tea'), async (path) => (asked.push(path), new Uint8Array([1, 2, 3])))
  expect(asked).toEqual(['assets/Fraunces.woff2'])
  await newBoard(project.bridge, { title: 'Coffee', ...looks })
  expect(project.text('coffee/tokens.css')).toBe(':root { --ink: #111; --paper: url("assets/paper.png"); }\n@font-face { font-family: "Fraunces"; src: url("assets/Fraunces.woff2"), url("https://fonts.example/f.woff2"); }\n')
  expect(project.has('coffee/assets/Fraunces.woff2')).toBe(true)
  expect(project.has('coffee/assets/other.png')).toBe(false)
  project.put('tea/styles/tokens.css', '')
  await expect(looksOf(await Board.open(project.bridge, 'tea'), async () => null)).rejects.toThrow('Tea has no tokens to take')
})

it('takes a board away and puts it back', async () => {
  const name = await begin('Tea')
  const back = await dropBoard(project.bridge, name)
  expect(await boardsOf(project.bridge)).toEqual([])
  await back()
  expect((await boardsOf(project.bridge)).map((one) => one.name)).toEqual(['tea'])
})

it('says what a run is to build: the frames, their size, what leads where, and the tokens', async () => {
  const board = await Board.open(project.bridge, await begin('Tea', 'For who drinks tea.'))
  const goal = goalOf(board)
  expect(goal).toContain('design/boards/tea')
  expect(goal).toContain('For who drinks tea.')
  expect(goal).toMatch(/home[\s\S]*390 × 844/)
  expect(goal.length).toBeLessThanOrEqual(9000)
})

it('has a new board use the design system, once there is one', async () => {
  project = fakeBridge({}, { rooted: true })
  const say = (path) => project.text(`design/${path}`)
  await begin('Before')
  expect(JSON.parse(say('boards/before/board.json'))).not.toHaveProperty('system')
  await newSystem(project.bridge, { title: 'Harbour', sheets: await sheets() })
  expect(say('system/tokens.css')).toBe(say('boards/before/tokens.css'))

  const board = await Board.open(project.bridge, await begin('Tea'))
  expect([board.system, board.problem]).toEqual([true, ''])
  expect([...say('boards/tea/frames/home.html').matchAll(/href="([^"]*)"/g)].map(([, href]) => href)).toEqual(['../../../system/tokens.css', '../../../system/components.css', '../tokens.css', '../components.css'])
  expect(say('boards/tea/tokens.css')).not.toContain('--accent:')

  // One that is to look like another board goes by that one, and one can do without.
  const read = async (path) => new TextEncoder().encode(say(`boards/before/${path}`))
  const like = await newBoard(project.bridge, { title: 'Like', ...(await looksOf(await Board.open(project.bridge, 'before'), read)) })
  expect((await Board.open(project.bridge, like)).system).toBe(false)
  const alone = await Board.open(project.bridge, await newBoard(project.bridge, { title: 'Alone', system: false }))
  expect([alone.system, alone.text('tokens.css')]).toEqual([false, say('system/tokens.css')])
  expect((await Board.open(project.bridge, await newBoard(project.bridge, { title: 'Next', ...(await looksOf(board, read)) }))).system).toBe(true)
})
