// What a board can start with: the starting points, which take on the look of the board that they come to, and the sample.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { beginAt, newBoard, newSample } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { within } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { addPoint, pointOf, points, SAMPLE } from '../../../internal/extensions/builtin/design/doc/starters.js'
import { namesIn, tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const STARTER = join(import.meta.dirname, '../../../internal/extensions/builtin/design/starter')
let project
beforeEach(() => {
  project = fakeBridge({})
  serveFiles()
})
afterEach(() => vi.unstubAllGlobals())

const open = (name) => Board.open(project.bridge, name)
const made = async (id) => open(await newBoard(project.bridge, { title: id, point: await pointOf(id) }))
// deadEnds are the pages that a board's pages lead to and it does not have.
const deadEnds = (board) => board.frames.flatMap(({ file }) => [...board.text(file).matchAll(/(?:href|action)="([^"#]+\.html)"/g)].map(([, to]) => within(file, to)).filter((path) => board.text(path) === null))

describe('a starting point', () => {
  it('is there for each kind of screen, and names only tokens that a new board has', async () => {
    const all = await points()
    expect(all.map(({ id }) => id).sort()).toEqual(['app', 'checkout', 'dashboard', 'landing', 'settings', 'sign-in', 'states', 'tabs'])
    for (const { id, frames } of all) {
      const board = await made(id)
      expect(board.frames.map(({ width, height }) => [width, height])).toEqual(frames.map(({ width, height }) => [width, height]))
      expect(deadEnds(board), id).toEqual([])
      const tokens = new Set(tokensOf(board).list.map(({ name }) => name))
      for (const { file } of board.frames) {
        const text = board.text(file)
        expect(namesIn(text).filter((name) => !tokens.has(name)), file).toEqual([])
        expect(text, file).not.toMatch(/#[0-9a-f]{3,8}\b(?=[;\s])/i)
      }
    }
  })
  it('has the frames of one page show one file, side by side, and leads from screen to screen', async () => {
    const board = await made('sign-in')
    const [wide, join, phone] = board.frames
    expect(phone.file).toBe(wide.file)
    expect(board.text(wide.file)).toContain(`href="${join.file.replace('frames/', '')}"`)
    for (const [i, frame] of board.frames.entries()) expect(frame.x).toBe(board.frames.slice(0, i).reduce((sum, { width }) => sum + width + 120, 0))
  })
  it('takes on the look of the board that it comes to, and brings what that has no word for', async () => {
    const board = await open(await newBoard(project.bridge, { title: 'Mine', tokens: ':root {\n  --accent: #b00020;\n}\n@media (prefers-color-scheme: dark) {\n  :root {\n    --accent: #ff8a9a;\n  }\n}\n' }))
    const before = board.frames.length
    await board.change('Add', 'person', (draft) => addPoint(draft, point))
    expect(board.frames).toHaveLength(before + 2)
    const { list } = tokensOf(board)
    expect(list.find(({ name }) => name === '--accent').value).toBe('#b00020')
    expect(list.find(({ name }) => name === '--surface')).toMatchObject({ value: '#ffffff', dark: '#16181c' })
    // Its tokens say nothing of a page: this one says that itself.
    expect(board.text(board.frames.at(-1).file)).toMatch(/body \{\s*margin: 0/)
    // Another one of the same names has files of its own.
    await board.change('Add', 'person', (draft) => addPoint(draft, point))
    expect(new Set(board.frames.map(({ file }) => file)).size).toBe(3)
    expect(deadEnds(board)).toEqual([])
  })
  let point
  beforeEach(async () => (point = await pointOf('app')))
})

describe('on a look that has other names for the same', () => {
  const on = async (id, tokens) => open(await newBoard(project.bridge, { title: id, tokens, point: await pointOf(id) }))
  const tokenOf = (board, name) => tokensOf(board).list.find((one) => one.name === name)
  it('says those, and mixes what they have no word for', async () => {
    const board = await on('checkout', ':root { --color-brand: #0f6b5c; --surface: white; --ink: #16211f; --radius-lg: 0.5rem }\n.dark { --surface: #101716; --ink: #e6efed }\n')
    const page = board.text(board.frames[0].file)
    expect(page).toContain('background: var(--color-brand)')
    expect(page).toContain('color: var(--ink)')
    expect(namesIn(page)).toContain('--radius-lg')
    for (const name of ['--accent', '--text', '--radius']) {
      expect(namesIn(page), name).not.toContain(name)
      expect(tokenOf(board, name), name).toBeUndefined()
    }
    expect(tokenOf(board, '--surface').value).toBe('white')
    expect(tokenOf(board, '--accent-text')).toMatchObject({ value: '#ffffff', dark: null })
    expect(tokenOf(board, '--border')).toMatchObject({ value: 'color-mix(in oklab, var(--ink) 14%, var(--surface))', dark: null })
  })
  it('knows the accent of shadcn for a ground, and its bare numbers for a colour', async () => {
    const board = await on('checkout', ':root { --background: 0 0% 100%; --foreground: 222 47% 11%; --primary: 48 96% 53%; --primary-foreground: 26 83% 14%; --accent: 210 40% 96%; --accent-foreground: 222 47% 11%; --muted: 210 40% 96%; --muted-foreground: 215 16% 47%; --border: 214 32% 91% }\n')
    const page = board.text(board.frames[0].file)
    expect(page).toContain('background: hsl(var(--primary))')
    expect(page).toContain('color: hsl(var(--primary-foreground))')
    expect(namesIn(page)).not.toContain('--accent')
    expect(tokenOf(board, '--accent-text')).toBeUndefined()
  })
  it('writes on a light accent in the dark', async () => {
    expect(tokenOf(await on('checkout', ':root { --brand: #ffd400 }\n'), '--accent-text').value).toBe('#111111')
  })
  it('leaves what the design system says to it', async () => {
    const { bridge } = project
    const TOKENS = ':root { --color-brand: #0f6b5c; --surface: #fffdf7; --ink: #16211f; --font-sans: Inter, sans-serif }\n'
    await bridge.files.write({ folder: 'design/system', path: 'board.json', text: '{"forge_design_board":1,"kind":"system","name":"Design system","tokens":"tokens.css","frames":[]}' })
    await bridge.files.write({ folder: 'design/system', path: 'tokens.css', text: TOKENS })
    const board = await open(await newBoard(bridge, { title: 'Pay', point: await pointOf('checkout') }))
    expect(board.system).toBeTruthy()
    const own = board.text('tokens.css')
    for (const name of ['--surface:', '--ink:', '--font-sans:', '--accent:', '--color-brand:']) expect(own, name).not.toContain(name)
    expect(board.text(board.frames[0].file)).toContain('background: var(--color-brand)')
  })
})

it('comes after the look of the project, where a board is given that', async () => {
  const name = await newBoard(project.bridge, { title: 'Late', frame: null })
  const made = await open(name)
  await made.change('Look', 'You', (draft) => draft.write('tokens.css', ':root { --brand: teal; --accent: var(--brand) }'))
  await beginAt(project.bridge, name, await pointOf('landing'))
  const board = await open(name)
  expect(board.data.start).toBe(board.frames[0].id)
  const { list } = tokensOf(board)
  expect(list.find((one) => one.name === '--accent').value).toBe('var(--brand)')
  // This look is the same in the dark, and so is what comes to it.
  expect(list.find((one) => one.name === '--surface')).toMatchObject({ value: '#ffffff', dark: null })
})

it('the sample is a whole board under the name it is given', async () => {
  const files = readdirSync(join(STARTER, 'tea-shop'), { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name).slice(join(STARTER, 'tea-shop').length + 1))
  expect([...SAMPLE.files].sort()).toEqual(files.sort())
  const board = await open(await newSample(project.bridge, 'Try "it"'))
  expect(board.title).toBe('Try "it"')
  expect(board.frames).toHaveLength(7)
  expect(deadEnds(board)).toEqual([])
})
