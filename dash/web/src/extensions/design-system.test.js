// The project's design system, and the boards that use it: one document over two folders, and what goes from one to the other.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board, boardsOf, SHARED, SYSTEM } from '../../../internal/extensions/builtin/design/doc/board.js'
import { componentOf, componentsOf, copiesOf, dropComponent, fits, markupOf, refreshAll, renameComponent } from '../../../internal/extensions/builtin/design/doc/components.js'
import { addFrame, addressOf, within } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { markIn } from '../../../internal/extensions/builtin/design/doc/home.js'
import { setAttr, texts } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { makeSystem, needsOf, share, toBoard, toSystem, useSystem } from '../../../internal/extensions/builtin/design/doc/system.js'
import { variantsOf } from '../../../internal/extensions/builtin/design/doc/variants.js'
import { takeIn } from '../../../internal/extensions/builtin/design/view/files.js'
import { write } from '../../../internal/extensions/builtin/design/view/gestures.js'
import { fakeBridge } from './fake-bridge.js'

const page = (sheets, body) => `<!doctype html>
<html lang="en">
  <head>
${sheets.map((sheet) => `    <link rel="stylesheet" href="${sheet}" />\n`).join('')}  </head>
  <body>
    ${body}
  </body>
</html>
`
const THEIRS = ['../../../system/tokens.css', '../../../system/components.css', '../tokens.css', '../components.css']
const OWN = ['../tokens.css', '../components.css']
const board = (name, more = '') => `{
  "forge_design_board": 1,
  "name": "${name}",${more}
  "tokens": "tokens.css",
  "frames": [
    { "id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 390, "height": 844 }
  ]
}
`
const SYSTEM_FILES = {
  'design/system/board.json': '{\n  "forge_design_board": 1,\n  "kind": "system",\n  "name": "Harbour",\n  "tokens": "tokens.css",\n  "frames": []\n}\n',
  'design/system/tokens.css': ':root {\n  --accent: #2f5fd0;\n  --paper: #ffffff;\n}\n\n@media (prefers-color-scheme: dark) {\n  :root {\n    --paper: #111111;\n  }\n}\n\nbody {\n  margin: 0;\n}\n',
  'design/system/components.css': '.button {\n  color: var(--accent);\n}\n\n.button[data-kind="quiet"] {\n  color: gray;\n}\n',
  'design/system/components/button.html': page(OWN, '<a class="button">Go</a>'),
  'design/system/assets/logo.svg': '<svg/>',
}
const uses = (name, body, more = {}) => ({
  [`design/boards/${name}/board.json`]: board(name, '\n  "system": true,'),
  [`design/boards/${name}/tokens.css`]: ':root {\n}\n',
  [`design/boards/${name}/components.css`]: '',
  [`design/boards/${name}/frames/home.html`]: page(THEIRS, body),
  ...Object.fromEntries(Object.entries(more).map(([path, text]) => [`design/boards/${name}/${path}`, text])),
})
const COPY = '<a class="button" data-component="button">Pay</a>'

let project
const files = (all) => (project = fakeBridge(all, { rooted: true }))
const open = (name) => Board.open(project.bridge, name)
const say = (path) => project.text(`design/${path}`)
// change does what a page does: the copies of what changed follow.
const change = async (on, title, work) => {
  const draft = on.draft()
  const got = work(draft)
  refreshAll(draft)
  await on.commit(draft, { title, by: 'You' })?.saved
  await on.spread
  return got
}
const relabel = (kind) => (draft) => {
  const one = componentOf(draft, 'button')
  draft.edit(one.file, setAttr(one.page.text, one.node, 'data-kind', kind))
}
const copyIn = (on, name = 'button') => {
  const [{ file, key }] = copiesOf(on, name).filter((copy) => copy.file.startsWith('frames/'))
  return { file, page: on.page(file), node: on.page(file).node(key) }
}

afterEach(() => vi.unstubAllGlobals())

describe('a board that uses the design system', () => {
  beforeEach(() => files({ ...SYSTEM_FILES, ...uses('shop', COPY), ...uses('cart', `<p>Cart</p>${COPY}`) }))

  it('holds its files under a path of their own', async () => {
    const shop = await open('shop')
    expect(shop.system).toBe(true)
    expect(shop.problem).toBe('')
    expect(shop.tokenSheets.map(({ path, system }) => [path, system])).toEqual([[`${SHARED}tokens.css`, true], ['tokens.css', false]])
    expect(shop.address(`${SHARED}assets/logo.svg`)).toMatch(/design\/system\/assets\/logo\.svg\?v=\d+$/)
    expect(componentsOf(shop).map(({ name, file, system }) => [name, file, system])).toEqual([['button', `${SHARED}components/button.html`, true]])
    expect(markIn(shop, 'button')).toBe('button')
    expect(variantsOf(shop, 'button').props).toEqual([{ attribute: 'data-kind', values: ['quiet'], first: null }])
  })

  it('leaves its folder for the design system and for nothing else', () => {
    expect(within('frames/home.html', '../../../system/tokens.css')).toBe(`${SHARED}tokens.css`)
    expect(within(`${SHARED}components/button.html`, '../assets/logo.svg')).toBe(`${SHARED}assets/logo.svg`)
    for (const address of ['../../cart/tokens.css', '../../../secret.css', '../../../system/../secret.css', '../../../../system/tokens.css', '../../../system/%2e%2e/secret.css']) expect(within('frames/home.html', address)).toBeNull()
    expect(addressOf('frames/home.html', `${SHARED}tokens.css`)).toBe('../../../system/tokens.css')
    expect(addressOf(`${SHARED}components/button.html`, `${SHARED}tokens.css`)).toBe('../tokens.css')
    expect(() => addressOf(`${SHARED}tokens.css`, 'assets/tea.png')).toThrow('design system')
  })

  it('changes a component of the system as a step of its own', async () => {
    const shop = await open('shop')
    const was = say('system/components/button.html')
    await change(shop, 'Quiet by itself', relabel('quiet'))
    expect(say('system/components/button.html')).toContain('data-kind="quiet"')
    expect(say('boards/shop/frames/home.html')).toContain('data-kind="quiet"')
    expect(shop.undoes.title).toBe('Quiet by itself')
    await shop.undo()
    expect(say('system/components/button.html')).toBe(was)
    expect(copyIn(shop).page.text).not.toContain('data-kind')
  })

  it('has what one board does to the system on the other, whose own steps stay its own', async () => {
    const [shop, cart] = [await open('shop'), await open('cart')]
    await change(cart, 'Another word', (draft) => draft.edit('frames/home.html', [{ start: cart.text('frames/home.html').indexOf('Cart'), end: cart.text('frames/home.html').indexOf('Cart') + 4, text: 'Basket' }]))
    await change(cart, 'Dearer', (draft) => draft.edit(`${SHARED}components.css`, [{ start: draft.text(`${SHARED}components.css`).length, end: draft.text(`${SHARED}components.css`).length, text: '\n.button b {\n  color: red;\n}\n' }]))
    await change(shop, 'Quiet by itself', relabel('quiet'))
    // The copy on the other board followed, and that is no step there.
    expect(say('boards/cart/frames/home.html')).toContain('data-kind="quiet"')
    expect(await cart.follow()).toEqual(new Set(['frames/home.html', `${SHARED}components/button.html`]))
    expect(cart.undoes.title).toBe('Dearer')
    // Taking a step back there leaves what the first board did.
    await cart.undo()
    expect(say('system/components.css')).toBe(SYSTEM_FILES['design/system/components.css'])
    expect(say('system/components/button.html')).toContain('data-kind="quiet"')
    await cart.undo()
    expect(say('boards/cart/frames/home.html')).toMatch(/<p>Cart<\/p><a [^>]*data-kind="quiet"/)
    // And the other way round.
    await shop.undo()
    await shop.spread
    expect(say('boards/cart/frames/home.html')).not.toContain('data-kind')
  })

  it('says so when both changed the same place', async () => {
    const [shop, cart] = [await open('shop'), await open('cart')]
    const colour = (to) => (draft) => draft.edit(`${SHARED}tokens.css`, [{ start: draft.text(`${SHARED}tokens.css`).indexOf('#2f5fd0'), end: draft.text(`${SHARED}tokens.css`).indexOf('#2f5fd0') + 7, text: to }])
    await change(shop, 'Red', colour('#cc0000'))
    await expect(change(cart, 'Green', colour('#00cc00'))).rejects.toThrow('Somebody else changed the same place')
    expect(say('system/tokens.css')).toContain('--accent: #cc0000')
    expect(cart.text(`${SHARED}tokens.css`)).toContain('--accent: #cc0000')
  })

  it('has another name, and none, reach the copies on every board', async () => {
    const shop = await open('shop')
    await change(shop, 'Rename', (draft) => renameComponent(draft, 'button', 'Key'))
    expect(say('system/components/key.html')).toContain('class="button"')
    for (const name of ['shop', 'cart']) expect(say(`boards/${name}/frames/home.html`)).toContain('data-component="key"')
    await change(shop, 'Delete', (draft) => dropComponent(draft, 'key'))
    for (const name of ['shop', 'cart']) expect(say(`boards/${name}/frames/home.html`)).not.toContain('data-component')
  })

  it('goes on, and says so, when the design system is gone', async () => {
    const shop = await open('shop')
    for (const path of Object.keys(SYSTEM_FILES)) await project.bridge.files.remove({ folder: '.', path }).catch(() => project.bridge.files.remove({ folder: 'design/system', path: path.slice('design/system/'.length) }))
    await shop.follow()
    expect(shop.problem).toContain('design/system')
    expect(shop.page('frames/home.html')).not.toBeNull()
    expect(componentsOf(shop)).toEqual([])
    expect((await open('shop')).frames).toHaveLength(1)
  })

  it('has its own component before the system’s of the same name', async () => {
    files({ ...SYSTEM_FILES, 'design/system/components/bar.html': page(OWN, `<nav class="bar">${COPY}</nav>`), ...uses('shop', COPY, { 'components/button.html': page(THEIRS, '<a class="own">Mine</a>'), 'components.css': '.own {\n  color: red;\n}\n' }) })
    const shop = await open('shop')
    expect(componentsOf(shop).map(({ name, system }) => [name, system])).toEqual([['button', false], ['bar', true]])
    expect(copiesOf(shop, 'button').map(({ file }) => file)).toEqual(['frames/home.html'])
    expect(componentOf(shop, 'button', `${SHARED}components/bar.html`).system).toBe(true)
    // A change of the system's reaches the system's pages, and no copy of the board's own.
    await change(shop, 'Other', (draft) => {
      const one = componentOf(draft, 'button', `${SHARED}components/bar.html`)
      draft.edit(one.file, setAttr(one.page.text, one.node, 'data-kind', 'quiet'))
    })
    expect(say('system/components/bar.html')).toContain('data-kind="quiet"')
    expect(say('boards/shop/frames/home.html')).not.toContain('data-kind')
    // Nothing of the board's own stands in the system.
    files({ ...SYSTEM_FILES, ...uses('shop', COPY, { 'components/card.html': page(THEIRS, '<i class="card">x</i>') }) })
    expect(fits(await open('shop'), 'card', `${SHARED}components/button.html`)).toBe(false)
    expect(fits(await open('shop'), 'button', 'components/card.html')).toBe(true)
  })

  it('links the system before its own sheets on a new page', async () => {
    const shop = await open('shop')
    await change(shop, 'Add', (draft) => addFrame(draft, { title: 'Next', width: 390, height: 844 }))
    expect([...say('boards/shop/frames/next.html').matchAll(/href="([^"]*)"/g)].map(([, href]) => href)).toEqual(THEIRS)
  })
})

describe('the design system on the canvas', () => {
  it('stands before all boards, and shows its components where it has no frames', async () => {
    files({ ...SYSTEM_FILES, 'design/system/components/card.html': page(OWN, '<i class="card">x</i>'), ...uses('shop', COPY) })
    expect((await boardsOf(project.bridge)).map(({ name, title, system, uses: isUsing }) => [name, title, system, isUsing])).toEqual([[SYSTEM, 'Harbour', true, undefined], ['shop', 'shop', undefined, true]])
    const system = await open(SYSTEM)
    expect(system.frames.map(({ id, file }) => [id, file])).toEqual([['component-button', 'components/button.html'], ['component-card', 'components/card.html']])
    expect(system.address('assets/logo.svg')).toMatch(/design\/system\/assets\/logo\.svg/)
    expect(JSON.parse(say('system/board.json')).frames).toEqual([])
    // The first change of one of the frames writes down where they stand.
    await change(system, 'Move', (draft) => draft.set('component-card', { x: 900 }))
    expect(JSON.parse(say('system/board.json')).frames.map(({ id, x }) => [id, x])).toEqual([['component-button', 0], ['component-card', 900]])
    await system.undo()
    expect(JSON.parse(say('system/board.json')).frames).toEqual([])
    expect(system.frames).toHaveLength(2)
  })

  it('has the boards follow what is done to it there', async () => {
    files({ ...SYSTEM_FILES, ...uses('shop', COPY) })
    const system = await open(SYSTEM)
    await change(system, 'Quiet', relabel('quiet'))
    expect(say('boards/shop/frames/home.html')).toContain('data-kind="quiet"')
  })
})

describe('coming to use it', () => {
  const TOKENS = ':root {\n  --accent: #2f5fd0;\n\n  --paper: #ffffff;\n  --ink: #222222;\n}\n\nbody {\n  margin: 0;\n}\n'
  const OLD = {
    'design/boards/old/board.json': board('old'),
    'design/boards/old/tokens.css': TOKENS,
    'design/boards/old/components.css': '/* Mine */\n.card, .tile {\n  padding: 8px;\n}\n\n.card b {\n  color: var(--ink);\n  background: url(assets/tea.png);\n}\n\n@media (max-width: 600px) {\n  .card {\n    padding: 4px;\n  }\n}\n',
    'design/boards/old/components/card.html': page(OWN, '<div class="card"><b>Tea</b><a class="mark" data-component="mark">1</a></div>'),
    'design/boards/old/components/mark.html': page(OWN, '<a class="mark">1</a>'),
    'design/boards/old/components/tile.html': page(OWN, '<div class="tile">x</div>'),
    'design/boards/old/frames/home.html': page(OWN, '<div class="card" data-component="card"><b>Coffee</b><a class="mark" data-component="mark">2</a></div>'),
    'design/boards/old/assets/tea.png': new Uint8Array([1, 2, 3]),
  }
  const read = (from) => async (path) => project.bridge.files.read({ folder: path.startsWith(SHARED) ? 'design/system' : 'design/boards', path: path.startsWith(SHARED) ? path.slice(SHARED.length) : `${from}/${path}` }).then(({ data }) => data)
  const before = () => project.paths().map((path) => [path, project.text(path)])

  it('keeps what the board says otherwise, and lets go of the rest', async () => {
    files({ ...SYSTEM_FILES, ...OLD })
    const was = before()
    const old = await open('old')
    const said = await old.meetSystem(() => change(old, 'Use', useSystem))
    // The paper has a dark in the system, which the board's own does not have: it is not the same.
    expect(said).toEqual({ dropped: ['--accent'], kept: ['--paper', '--ink'] })
    expect(say('boards/old/tokens.css')).toBe(':root {\n  --paper: #ffffff;\n  --ink: #222222;\n}\n')
    expect(JSON.parse(say('boards/old/board.json')).system).toBe(true)
    for (const file of ['frames/home', 'components/card']) expect([...say(`boards/old/${file}.html`).matchAll(/href="([^"]*)"/g)].map(([, href]) => href)).toEqual(THEIRS)
    await old.follow()
    expect(componentsOf(old).map(({ name }) => name)).toEqual(['card', 'mark', 'tile', 'button'])
    await old.undo()
    expect(before()).toEqual(was)
    await old.follow()
    expect(old.system).toBe(false)
    expect([...old.texts.keys()].some((path) => path.startsWith(SHARED))).toBe(false)
  })

  it('refuses where the project has none', async () => {
    files(OLD)
    const old = await open('old')
    await expect(old.meetSystem(() => change(old, 'Use', useSystem))).rejects.toThrow('no design system')
  })

  it('is made of how a board looks, in one step', async () => {
    files(OLD)
    const was = before()
    const old = await open('old')
    expect(needsOf(old)).toEqual(['assets/tea.png'])
    const added = await share(old, needsOf(old), read('old'))
    expect(await old.meetSystem(() => change(old, 'Make', (draft) => makeSystem(draft, { title: 'Harbour', added, sheets: { own: ':root {\n}\n', components: '/* None */\n' } })))).toEqual(['card', 'mark', 'tile'])
    expect(JSON.parse(say('system/board.json'))).toEqual({ forge_design_board: 1, kind: 'system', name: 'Harbour', tokens: 'tokens.css', frames: [] })
    expect(say('system/tokens.css')).toBe(TOKENS)
    expect(say('system/components.css')).toBe(OLD['design/boards/old/components.css'])
    expect(say('system/components/card.html')).toBe(OLD['design/boards/old/components/card.html'])
    expect(project.has('design/system/assets/tea.png')).toBe(true)
    expect(project.has('design/boards/old/assets/tea.png')).toBe(false)
    expect(project.paths().filter((path) => path.startsWith('design/boards/old/components/'))).toEqual([])
    expect(say('boards/old/tokens.css')).toBe(':root {\n}\n')
    await old.follow()
    expect(copiesOf(old, 'card')).toHaveLength(1)
    expect(componentOf(old, 'card').system).toBe(true)
    await old.undo()
    expect(before().filter(([path]) => path.startsWith('design/boards'))).toEqual(was)
    expect(project.paths().filter((path) => path.startsWith('design/system'))).toEqual([])
  })

  it('takes a component of a board, with what it is made of and what it needs', async () => {
    files({ ...SYSTEM_FILES, ...OLD, ...uses('shop', '<p class="card">Mine</p>') })
    const was = before()
    const old = await open('old')
    const went = await old.meetSystem(async () => {
      const added = await share(old, needsOf(old, 'card'), read('old'))
      return change(old, 'Move', (draft) => toSystem(draft, 'card', { added }))
    })
    expect(went).toEqual({ names: ['mark', 'card'], others: [] })
    // Its rules went, and what they shared with another component stays for that.
    expect(say('system/components.css')).toBe(`${SYSTEM_FILES['design/system/components.css']}\n.card {\n  padding: 8px;\n}\n\n.card b {\n  color: var(--ink);\n  background: url(assets/tea.png);\n}\n\n@media (max-width: 600px) {\n  .card {\n    padding: 4px;\n  }\n}\n`)
    expect(say('boards/old/components.css')).toBe('/* Mine */\n.tile {\n  padding: 8px;\n}\n')
    // The token that only the board knew is the system's now.
    expect(say('system/tokens.css')).toContain('--ink: #222222')
    expect(say('boards/old/tokens.css')).not.toContain('--ink')
    expect([...say('system/components/card.html').matchAll(/href="([^"]*)"/g)].map(([, href]) => href)).toEqual(OWN)
    await old.follow()
    expect(componentsOf(old).map(({ name, system }) => [name, system])).toEqual([['tile', false], ['button', true], ['card', true], ['mark', true]])
    expect(texts(copyIn(old, 'card').page.text, copyIn(old, 'card').node)).toBe('Coffee 2')
    expect(project.has('design/system/assets/tea.png')).toBe(true)
    await old.undo()
    expect(before()).toEqual(was)
  })

  it('gives a class of its own to what would meet another one there', async () => {
    files({ ...SYSTEM_FILES, ...OLD, 'design/boards/old/components.css': '.button {\n  color: red;\n}\n', 'design/boards/old/components/chip.html': page(OWN, '<a class="button">x</a>'), 'design/boards/old/frames/home.html': page(OWN, '<a class="button" data-component="chip">y</a>') })
    const old = await open('old')
    await old.meetSystem(() => change(old, 'Move', (draft) => toSystem(draft, 'chip')))
    expect(say('system/components.css')).toContain('.button-2 {\n  color: red;\n}')
    expect(say('boards/old/frames/home.html')).toContain('<a class="button-2" data-component="chip">y</a>')
    expect(say('system/components/button.html')).toBe(SYSTEM_FILES['design/system/components/button.html'])
  })

  it('begins with the first component where there is none, and refuses one that it has', async () => {
    files(OLD)
    const old = await open('old')
    // A frame that shows its page goes on to.
    await change(old, 'Show', (draft) => draft.addFrame({ id: 'component-tile', file: 'components/tile.html', x: 900, y: 0, width: 80, height: 40 }))
    await old.meetSystem(() => change(old, 'Move', (draft) => toSystem(draft, 'tile')))
    expect(old.problem).toBe('')
    expect(old.frame('component-tile').file).toBe(`${SHARED}components/tile.html`)
    expect(JSON.parse(say('system/board.json')).kind).toBe('system')
    expect(say('system/components.css')).toBe('.tile {\n  padding: 8px;\n}\n')
    expect(JSON.parse(say('boards/old/board.json')).system).toBe(true)
    files({ ...SYSTEM_FILES, ...OLD, 'design/boards/old/components/button.html': page(OWN, '<a class="b">x</a>') })
    const again = await open('old')
    await expect(again.meetSystem(() => change(again, 'Move', (draft) => toSystem(draft, 'button')))).rejects.toThrow('has a component button already')
  })

  it('gives a board a component of its own, which looks the same and follows the system no more', async () => {
    files({ ...SYSTEM_FILES, ...uses('shop', COPY), ...uses('cart', COPY) })
    const shop = await open('shop')
    await change(shop, 'Its own', (draft) => toBoard(draft, 'button'))
    expect(say('boards/shop/components.css')).toBe('.button-2 {\n  color: var(--accent);\n}\n.button-2[data-kind="quiet"] {\n  color: gray;\n}\n')
    expect([...say('boards/shop/components/button.html').matchAll(/href="([^"]*)"/g)].map(([, href]) => href)).toEqual(THEIRS)
    expect(say('boards/shop/frames/home.html')).toContain('<a class="button-2" data-component="button">Pay</a>')
    expect(say('system/components/button.html')).toBe(SYSTEM_FILES['design/system/components/button.html'])
    expect(variantsOf(shop, 'button').props).toEqual([{ attribute: 'data-kind', values: ['quiet'], first: null }])
    const cart = await open('cart')
    await change(cart, 'Quiet', relabel('quiet'))
    expect(say('boards/shop/frames/home.html')).not.toContain('data-kind')
  })

  it('says where the system has its pictures on every page with a copy', async () => {
    const PART = '<div class="logo"><img src="../assets/logo.svg" alt="" /></div>'
    files({ ...SYSTEM_FILES, 'design/system/components/logo.html': page(OWN, PART), ...uses('shop', PART.replace('<div', '<div data-component="logo"').replace('../assets', '../../../system/assets')) })
    const shop = await open('shop')
    expect(markupOf(componentOf(shop, 'logo'))).toContain('src="../../../system/assets/logo.svg"')
    const at = (draft, path, words, text) => draft.edit(path, [{ start: draft.text(path).indexOf(words), end: draft.text(path).indexOf(words) + words.length, text }])
    await change(shop, 'Words', (draft) => at(draft, `${SHARED}components/logo.html`, '</div>', '<b>Tea</b></div>'))
    expect(say('boards/shop/frames/home.html')).toContain('src="../../../system/assets/logo.svg" alt="" /><b>Tea</b>')
    await change(await open(SYSTEM), 'Alt', (draft) => at(draft, 'components/logo.html', 'alt=""', 'alt="Tea"'))
    expect(say('boards/shop/frames/home.html')).toContain('src="../../../system/assets/logo.svg" alt="Tea"')
  })

  it('gets its pictures itself, for others cannot show what is on one board', async () => {
    vi.stubGlobal('fetch', async () => new Response('<svg>tea</svg>'))
    files({ ...SYSTEM_FILES, ...uses('shop', COPY, { 'assets/own.svg': '<svg/>' }), 'brand/tea.svg': '<svg>tea</svg>' })
    const shop = await open('shop')
    const file = `${SHARED}components/button.html`
    const [tea] = (await project.bridge.files.list({ folder: '.' })).entries.filter(({ path }) => path === 'brand/tea.svg')
    const { added } = await takeIn({ board: shop, bridge: project.bridge, follow: () => shop.follow() }, [{ ...tea, href: '~project/brand/tea.svg' }], file)
    expect(added).toEqual([`${SHARED}assets/tea.svg`])
    expect(project.has('design/system/assets/tea.svg')).toBe(true)
    const draft = shop.draft()
    const put = (src) => write(draft, file, draft.page(file).body.key, Infinity, { html: `<img src="${src}" alt="" />` })
    put('../../../system/assets/tea.svg')
    expect(draft.text(file)).toContain('src="../assets/tea.svg"')
    expect(() => put('../assets/own.svg')).toThrow('this board’s own')
  })

  it('keeps its own component within a copy of one of the system that changes there', async () => {
    const CARD = `<div class="card"><b>Tea</b>${COPY}</div>`
    files({ ...SYSTEM_FILES, 'design/system/components/card.html': page(OWN, CARD), ...uses('shop', CARD.replace('class="card"', 'class="card" data-component="card"')) })
    const shop = await open('shop')
    await change(shop, 'Its own', (draft) => toBoard(draft, 'button'))
    const system = await open(SYSTEM)
    await change(system, 'Wide', (draft) => {
      const one = componentOf(draft, 'card')
      draft.edit(one.file, setAttr(one.page.text, one.node, 'data-size', 'wide'))
    })
    await shop.follow()
    expect(say('boards/shop/frames/home.html')).toContain('data-size="wide"')
    expect(say('boards/shop/frames/home.html')).toContain('<a class="button-2" data-component="button">Pay</a>')
    expect(say('system/components/card.html')).toContain('class="button"')
  })
})
