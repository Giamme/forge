// What an AI finds of the project by itself: the look that its code has, its typefaces and pictures, and the screens of its app;
// and that the instructions and the skills name the tools as they are.
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { unusedLook } from '../../../internal/extensions/builtin/design/ai/own.js'
import { Board, SYSTEM } from '../../../internal/extensions/builtin/design/doc/board.js'
import { captureOf } from './captured.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { serveFiles } from './fake-bridge.js'

const HERE = `${process.cwd()}/../internal/extensions/builtin/design/`
const PAGE = '<!doctype html>\n<html>\n  <head>\n    <title>Page</title>\n    <link rel="stylesheet" href="../tokens.css" />\n  </head>\n  <body>\n    <main><h1 class="title">Teas</h1></main>\n  </body>\n</html>\n'
const THEME = '@theme {\n  --color-ink: #1b1b1f;\n  --color-paper: #fbfaf7;\n  --color-brand: #2f5fd0; /* What can be pressed */\n  --radius-lg: 12px;\n  --font-sans: "Figtree", system-ui;\n}\n@font-face { font-family: "Figtree"; src: url("/fonts/figtree.woff2") format("woff2"); font-weight: 300 900 }\n'
const CODE = { 'src/app.css': '@import "tailwindcss";\n@import "./theme.css";\n.card { color: var(--color-ink) }\n', 'src/theme.css': THEME, 'public/fonts/figtree.woff2': new Uint8Array([1, 2, 3]), 'public/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'src/theme.ts': 'export const theme = { ink: "#000" }' }
const boardOf = (more = {}) => ({
  'design/boards/shop/board.json': `${JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', ...more, frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 844 }] }, null, 2)}\n`,
  'design/boards/shop/tokens.css': ':root {\n  --gap: 8px;\n}\n',
  'design/boards/shop/frames/home.html': PAGE,
})
const SHARED = { 'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'S', tokens: 'tokens.css', frames: [] }), 'design/system/tokens.css': ':root {\n}\n', 'design/system/components.css': '' }

let at
let use
const setUp = (files) => ({ use } = at = deskOf(files, { rooted: true }))
const inProject = (path) => at.project.text(path)
beforeAll(drawsInJsdom)

it('reads that a project has no board yet, and is refused nothing', async () => {
  setUp({ 'src/app.css': 'main { color: red }' })
  expect(await use('read', {})).toBe('This project has no design board yet: board with do "new" makes one.')
})

describe('the look of the project', () => {
  beforeEach(() => {
    serveFiles()
    // What a listing gives an address for is in the project's memory here.
    const own = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url) => (/^(https?|file):/.test(String(url)) ? own(url) : new Response(CODE[decodeURIComponent(String(url).replace(/\?.*$/, ''))] ?? 'x'))))
  })

  it('is found and told by its files, with what speaks for each, and nobody names one', async () => {
    setUp({ ...boardOf(), ...CODE })
    const said = await use('read', { of: 'project' })
    expect(said).toMatch(/src\/theme\.css: \d+ tokens/)
    expect(said).toContain('public/logo.svg')
    expect(said).toContain('figtree.woff2')
  })

  it('comes in one step with its typeface, and is told by its names and not by its text', async () => {
    setUp({ ...boardOf(), ...CODE })
    const said = await use('set_tokens', { project: 'found' })
    expect(at.text('tokens.css')).toContain('--color-brand: #2f5fd0')
    expect(at.text('tokens.css')).toContain('@font-face')
    expect(said).toMatch(/theme\.css.*5 new/)
    expect(said).not.toContain('@theme')
    expect(await at.steps()).toHaveLength(1)
    // Once more there is nothing to do.
    expect(await use('set_tokens', { project: ['found'] })).toContain('5 the same') // the word in a list, too
    expect(await at.steps()).toHaveLength(1)
  })

  it('goes to the design system where the board uses it, but for one that keeps it to itself', async () => {
    setUp({ ...boardOf({ system: true }), ...CODE, ...SHARED })
    await use('set_tokens', { project: 'found' })
    expect(inProject(`${SYSTEM}/tokens.css`)).toContain('--color-brand')
    expect(at.text('tokens.css')).not.toContain('--color-brand')
    setUp({ ...boardOf({ system: true }), ...CODE, ...SHARED })
    await use('set_tokens', { project: 'found', own: true })
    expect(inProject(`${SYSTEM}/tokens.css`)).not.toContain('--color-brand')
    expect(at.text('tokens.css')).toContain('--color-brand')
  })

  it('is what a new board and a new design system begin with, unless it is to be plain', async () => {
    setUp(CODE)
    expect(await use('board', { do: 'new', title: 'Shop' })).toContain('theme.css')
    expect(at.text('tokens.css')).toContain('--color-brand: #2f5fd0')
    expect(await use('board', { do: 'new_system' })).toContain('theme.css')
    expect(inProject(`${SYSTEM}/tokens.css`)).toContain('--color-brand: #2f5fd0')
    expect(await use('set_tokens', { board: SYSTEM, project: 'again' })).toContain('Nothing was changed')
    setUp(CODE)
    await use('board', { do: 'new', title: 'Shop', tokens_from: 'plain' })
    expect(at.text('tokens.css')).not.toContain('--color-brand')
  })

  it('that is only tried leaves no file, no step and no memory of it', async () => {
    setUp({ ...boardOf(), ...CODE })
    const before = [...at.project.paths()].sort()
    await use('set_tokens', { project: 'found', try: true })
    expect([...at.project.paths()].sort()).toEqual(before)
    expect(at.text('tokens.css')).toBe(boardOf()['design/boards/shop/tokens.css'])
    await expect(use('set_tokens', { project: 'again' })).rejects.toThrow('no tokens from the project yet')
  })

  it('follows what the code says later, and leaves what was changed on both sides to the person', async () => {
    setUp({ ...boardOf(), ...CODE })
    await use('set_tokens', { project: 'found' })
    await use('set_tokens', { set: { '--color-brand': '#aa0000' } })
    at.project.put('src/theme.css', THEME.replace('#2f5fd0', '#00aa55').replace('12px', '16px'))
    const said = await use('set_tokens', { project: 'again' })
    expect(at.text('tokens.css')).toContain('--radius-lg: 16px')
    expect(at.text('tokens.css')).toContain('--color-brand: #aa0000')
    expect(said).toMatch(/both sides.*--color-brand/)
  })

  it('that stands in code alone sends the AI to read it, and not to the person', async () => {
    setUp({ ...boardOf(), 'src/theme.ts': CODE['src/theme.ts'] })
    const said = await use('set_tokens', { project: 'found' })
    expect(said).toContain('bring')
    expect(said).toContain('Nothing was changed')
  })

  it('is a line of what a chat begins with, until the board has it, and again once the code moved on', async () => {
    setUp({ ...boardOf(), ...CODE })
    const board = await Board.open(at.project.bridge, 'shop')
    const says = async () => (await board.follow(), unusedLook(at.project.bridge, board))
    expect(await says()).toContain('src/theme.css')
    await use('set_tokens', { project: 'found' })
    expect(await says()).toBe('')
    at.project.put('src/theme.css', THEME.replace('12px', '16px'))
    expect(await says()).toContain('again')
  })
})

describe('the screens of the app', () => {
  const ROW = (name) => `<li class="row"><b>${name}</b><span>$1</span></li>`
  const appOf = (title = 'Orders', about = {}) => captureOf([
    { id: 'orders', route: '/orders', title: 'Orders', views: [{ body: `<h1 class="top">${title}</h1><ul>${ROW('Ann')}${ROW('Bob')}</ul><a href="/new">New</a>`, css: ':root { --brand: #0a0; }\n.top { color: var(--brand); }' }] },
    { id: 'new', route: '/new', title: 'New order', views: [{ body: '<h1 class="top">New</h1>', css: ':root { --brand: #0a0; }\n.top { color: var(--brand); }' }] },
  ], about)
  const LATER = { at: '2026-11-21T10:00:00Z' }
  const take = (name, app = appOf()) => { for (const [path, text] of app.files) at.project.put(`design/captures/${name}/${path}`, text) }
  beforeEach(() => {
    serveFiles()
    const own = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url) => (/^(https?|file):/.test(String(url)) ? own(url) : new Response('picture'))))
    vi.stubGlobal('createImageBitmap', async () => ({ width: 100, height: 100, close() {} }))
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage() {} })
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (done) { done({ arrayBuffer: async () => new ArrayBuffer(4) }) })
    setUp({})
  })
  const captures = () => [...at.project.paths()].filter((path) => path.startsWith('design/captures/'))

  it('are frames of a new board, and what was taken of them does not stay behind', async () => {
    take('shop')
    expect(await use('bring_in')).toContain('orders "Orders"')
    const said = await use('bring_in', { capture: 'shop', title: 'Shop' })
    expect(JSON.parse(at.text('board.json')).frames.map(({ id }) => id)).toEqual(['orders', 'new'])
    expect(said).toMatch(/orders "Orders".*\/orders/)
    expect(captures()).toEqual([])
  })

  it('go to a board that is there, some of them, as a step of the AI that can be taken back', async () => {
    setUp(boardOf())
    take('shop')
    await use('bring_in', { board: 'shop', capture: 'shop', screens: ['orders'] })
    expect(JSON.parse(at.text('board.json')).frames.map(({ id }) => id)).toEqual(['home', 'orders'])
    expect(await at.steps()).toEqual(['Claude Code: Bring in Orders'])
    // The others are still there to bring in.
    expect(captures().length).toBeGreaterThan(0)
    await use('history', { do: 'undo' })
    expect(JSON.parse(at.text('board.json')).frames.map(({ id }) => id)).toEqual(['home'])
    await expect(use('bring_in', { board: 'shop', capture: 'shop', screens: ['nowhere'] })).rejects.toThrow('It has orders, new')
  })

  it('come again with what the app changed, and keep what was changed on the board', async () => {
    take('one')
    await use('bring_in', { capture: 'one', title: 'Shop' })
    await use('change', { board: 'shop', frame: 'new', changes: [{ element: 'h1', text: 'A new order' }] })
    take('two', appOf('Your orders', LATER))
    const tried = await use('bring_in', { board: 'shop', again: true, try: true })
    expect(tried).toContain('It would bring')
    expect(at.text('frames/orders.html')).toContain('>Orders<')
    await use('bring_in', { board: 'shop', again: true })
    expect(at.text('frames/orders.html')).toContain('Your orders')
    expect(at.text('frames/new.html')).toContain('A new order')
    expect((await at.steps()).at(-1)).toContain('Claude Code: ')
  })

  it('that both changed are told before anything is written, and each is decided by its name', async () => {
    take('one')
    await use('bring_in', { capture: 'one', title: 'Shop' })
    await use('change', { board: 'shop', frame: 'orders', changes: [{ element: 'h1', text: 'All orders' }] })
    take('two', appOf('Your orders', LATER))
    const said = await use('bring_in', { board: 'shop', again: true })
    const [, name] = /\[(\w+)\][^\n]*"All orders"[^\n]*"Your orders"/.exec(said)
    expect(at.text('frames/orders.html')).toContain('All orders')
    expect(captures().length).toBeGreaterThan(0)
    await expect(use('bring_in', { board: 'shop', again: true, theirs: ['zzzzz'] })).rejects.toThrow(name)
    await use('bring_in', { board: 'shop', again: true, theirs: [name] })
    expect(at.text('frames/orders.html')).toContain('Your orders')
  })

  it('are taken again the way they were the last time, and what is older than that is not taken for new', async () => {
    take('one')
    await use('bring_in', { capture: 'one', title: 'Shop', start: 'start', keep: true })
    const said = await use('bring_in', { board: 'shop', again: true }).catch(({ message }) => message)
    const fields = JSON.parse(/take_screens with (\{.*?\})/.exec(said)[1])
    expect(fields).toMatchObject({ routes: '/orders,/new', start: 'start', data: 'json', schemes: 'light' })
    // The app would take each of them as it is.
    const { actions } = JSON.parse(readFileSync(`${HERE}forge-extension.json`, 'utf8'))
    for (const [name, value] of Object.entries(fields)) expect(value).toMatch(new RegExp(actions.capture.fields[name].pattern))
    expect(captures().some((path) => path.includes(`/${fields.name}/`))).toBe(false)
  })

  it('say when the code behind them has changed since', async () => {
    take('one', captureOf([{ id: 'orders', route: '/orders', title: 'Orders', views: [{ body: '<h1>Orders</h1>', css: '' }] }], { commit: 'abc1234' }))
    await use('bring_in', { capture: 'one', title: 'Shop' })
    await use('set_frame', { board: 'shop', frame: 'orders', source: { files: ['src/Orders.tsx'] } })
    at.call.act = async (name, { commit }) => ({ code: name === 'changed' && commit === 'abc1234' ? 0 : 1, stdout: 'src/Orders.tsx\0README.md\0' })
    const said = await use('read', { board: 'shop' })
    expect(said).toMatch(/moved on[^\n]*orders \(src\/Orders\.tsx\)/)
    expect(said).not.toContain('README.md')
  })

  it('give their components in one step, a part of a larger one among them', async () => {
    take('one', captureOf([{ id: 'orders', route: '/orders', title: 'Orders', views: [{ body: `<main>${['Ann', 'Bob', 'Cid'].map((name) => `<article class="card"><h2>${name}</h2><button class="go">Open</button><p>More of ${name}</p></article>`).join('')}<button class="go">New</button></main>`, css: '.card { padding: 8px; }\n.go { color: red; }' }] }]))
    await use('bring_in', { capture: 'one', title: 'Shop' })
    const list = [...(await use('read', { board: 'shop', of: 'suggestions' })).matchAll(/^- ([\w-]+): \d+ built alike/gm)].map(([, name]) => name)
    const before = (await at.steps()).length
    const said = await use('component', { board: 'shop', do: 'take', names: Object.fromEntries(list.map((name, i) => [name, i ? '' : 'order-card'])) })
    expect(said).toMatch(/- order-card: \d copies/)
    expect(await at.steps()).toHaveLength(before + 1)
    expect(at.text('frames/orders.html').match(/data-component="order-card"/g).length).toBeGreaterThan(2)
    await expect(use('component', { board: 'shop', do: 'take', names: { nothing: '' } })).rejects.toThrow('nothing')
  })

  it('are asked for where there are none, and a board that came from no app says so', async () => {
    setUp(boardOf())
    await expect(use('bring_in', { board: 'shop' })).rejects.toThrow('take_screens')
    await expect(use('bring_in', { board: 'shop', again: true })).rejects.toThrow('came from an app')
  })

  it('and any frame can say which files make it', async () => {
    setUp(boardOf())
    expect(await use('set_frame', { frame: 'home', source: { files: ['./src/Home.tsx'], route: '/' } })).toContain('src/Home.tsx')
    expect(JSON.parse(at.text('board.json')).frames[0].source).toEqual({ files: ['src/Home.tsx'], route: '/' })
    await use('set_frame', { frame: 'home', source: { files: null, route: null } })
    expect(JSON.parse(at.text('board.json')).frames[0].source).toBeUndefined()
  })
})

describe('the instructions and the skills', () => {
  const manifest = JSON.parse(readFileSync(`${HERE}forge-extension.json`, 'utf8'))
  const { tools, actions } = manifest
  const texts = [['agents/designer.md', readFileSync(`${HERE}agents/designer.md`, 'utf8')], ...readdirSync(`${HERE}skills`).map((name) => [name, readFileSync(`${HERE}skills/${name}/SKILL.md`, 'utf8').replaceAll('design__', '')])] // an AI in a terminal has them as design__read
  const fieldsOf = (name) => ({ ...tools[name].input?.properties, ...actions[tools[name].action]?.fields })
  const all = Object.keys(tools)
  const fields = new Set(all.flatMap((name) => [...Object.keys(fieldsOf(name)), ...Object.keys(fieldsOf(name).changes?.items?.properties ?? {}), ...Object.keys(fieldsOf(name).properties?.items?.properties ?? {})]))
  const values = new Set(all.flatMap((name) => Object.values(fieldsOf(name)).flatMap((field) => field.enum ?? [])))
  // What the skills say of a board, a rule or a row, which is not a name of the tools.
  const OTHER = /^(design-[a-z]+|craft|system|header|nav|main|section|label|button|ul|th|autocomplete|gap|left|locked|action|file|alt|dialog|menu|tooltip|export|import|lang|kind|replies)$/

  it('each skill of the agent is there, and each that is there is the agent\'s', () => {
    // The one that comes with the extension is for an AI in a terminal.
    const own = readdirSync(`${HERE}skills`).filter((name) => !manifest.skills.includes(`skills/${name}`))
    expect([...manifest.agents.designer.skills].sort()).toEqual(own.map((name) => `skills/${name}`).sort())
    for (const name of own) expect(texts[0][1]).toContain(`design-${name}`)
  })

  it('name no tool, field or value that is not there', () => {
    const lost = texts.flatMap(([name, text]) => [...text.matchAll(/`([a-z][a-z_]+)`/g)].map(([, word]) => word).filter((word) => !(word in tools) && !fields.has(word) && !values.has(word) && !OTHER.test(word)).map((word) => `${name}: ${word}`))
    expect(lost).toEqual([])
    // field: value, as a skill writes a call.
    const wrong = texts.flatMap(([name, text]) => [...text.matchAll(/`(?:[a-z_]+ )?([a-z_]+): "([^"]+)"/g)].filter(([, field, value]) => {
      const known = all.flatMap((tool) => fieldsOf(tool)[field] ?? fieldsOf(tool).changes?.items?.properties?.[field] ?? [])
      return !known.some((one) => (one.enum ? one.enum.includes(value) : one.pattern && field !== 'height' ? new RegExp(one.pattern).test(value) : true))
    }).map(([said]) => `${name}: ${said}`))
    expect(wrong).toEqual([])
  })

  it('stand in the README, each once, and the guides say how many they are', () => {
    const readme = readFileSync(`${HERE}README.md`, 'utf8')
    const [, list] = /## What an AI can do\n([\s\S]*?)\nWhat people do by hand/.exec(readme)
    expect([...list.matchAll(/^- \*\*.*$/gm)].flatMap(([line]) => [...line.matchAll(/`(\w+)`/g)].map(([, name]) => name)).sort()).toEqual([...all].sort())
    expect(list).toContain(`There are ${all.length}`)
    for (const guide of ['docs/extensions.md', 'site/pages/docs/ext-design.html']) expect(readFileSync(`${process.cwd()}/../../${guide}`, 'utf8')).toContain(`The Designer, in the chat beside the canvas, has ${all.length} tools`)
  })

  it('tells the AI of every tool that has a handler, and of no other', () => {
    setUp({})
    expect(Object.keys(at.tools).sort()).toEqual(all.filter((name) => !tools[name].action).sort())
  })
})
