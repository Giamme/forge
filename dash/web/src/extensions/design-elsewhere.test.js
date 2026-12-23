// A picture of a board in the extension that opens such files: a drawing in SVG Studio.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fileOf } from '../../../internal/extensions/builtin/design/view/elsewhere.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { menuOf } from '../../../internal/extensions/builtin/design/view/menu.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'
import { serveFiles } from './fake-bridge.js'

vi.stubGlobal('IntersectionObserver', class { observe() {} }) // jsdom has none, and the assets make theirs at once
const { Assets } = await import('../../../internal/extensions/builtin/design/view/assets.js')

const HOME = '<img id="bell" src="../assets/two%20bells.svg" alt="" />\n    <img id="photo" src="../assets/shop.jpg" alt="" />\n    <img id="far" src="https://shop.example/a.svg" alt="" />\n    <img id="lost" src="../assets/lost.svg" alt="" />'
const FILES = { 'shop/assets/two bells.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'shop/assets/shop.jpg': { data: new Uint8Array([1]) } }
const STUDIO = { id: 'svg', title: 'SVG Studio', icon: 'shapes' }

let on
let asked
let openers // what the app says to it
let paints
const entries = () => menuOf(on.studio).filter((one) => one && /^Open in/.test(one.title))
const said = () => new Promise((done) => setTimeout(done))

beforeEach(async () => {
  on = await studioOf({ home: [HOME, ''] }, {}, FILES)
  asked = []
  openers = [STUDIO]
  on.studio.bridge.ui.openers = async ({ file }) => (asked.push(file), { openers: file.endsWith('.svg') ? openers : [] })
  paints = 0
  on.studio.draw = () => paints++
})
afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('a picture of the board', () => {
  it('is known by the file that an <img> shows, when the board has it', () => {
    const of = (id) => (on.pick([id]), fileOf(on.board, on.studio.one))
    expect([of('bell'), of('photo'), of('far'), of('lost')]).toEqual(['assets/two bells.svg', 'assets/shop.jpg', null, null])
    on.pick([null])
    expect(fileOf(on.board, on.studio.one)).toBeNull()
  })

  it('opens where the app says that such a file opens', async () => {
    on.pick(['bell'])
    paints = 0
    expect(entries()).toEqual([]) // it has not said yet
    await said()
    expect(paints).toBe(1)
    const [entry, more] = entries()
    expect(entry).toMatchObject({ title: 'Open in SVG Studio', icon: 'shapes' })
    expect(more).toBeUndefined()
    await entry.run()
    expect(on.project.opened).toEqual([{ file: 'design/boards/shop/assets/two bells.svg', with: 'svg' }])
    on.pick(['photo'])
    entries()
    await said()
    expect(entries()).toEqual([])
    expect(asked).toEqual(['assets/two bells.svg', 'assets/shop.jpg']) // once for each kind
  })

  it('leaves that extension out once it is off', async () => {
    vi.useFakeTimers({ toFake: ['performance'] })
    on.pick(['bell'])
    paints = 0
    entries()
    await said()
    openers = []
    expect(entries()).toHaveLength(1)
    vi.advanceTimersByTime(20_000)
    entries()
    await said()
    expect(entries()).toEqual([])
    expect(paints).toBe(2)
  })

  it('has the way there in the right pane and among the assets too', async () => {
    const el = document.body.appendChild(document.createElement('div'))
    const inspector = new Inspector(on.studio, el, { components: () => nothing, board: () => {} })
    on.pick(['bell'])
    entries()
    await said()
    inspector.draw()
    el.querySelector('[aria-label="Open in SVG Studio"]').click()
    await said()
    expect(on.project.opened).toHaveLength(1)
    on.pick(['far'])
    inspector.draw()
    expect(el.querySelector('[aria-label="Open in SVG Studio"]')).toBeNull()

    const assets = new Assets(on.studio, el)
    let shown
    on.studio.bridge.menu = (at, list) => (shown = list)
    assets.pictureMenu(new MouseEvent('contextmenu'), { path: 'assets/two bells.svg' }, { title: 'two bells.svg' })
    await shown.find((one) => one?.title === 'Open in SVG Studio').run()
    expect(on.project.opened).toHaveLength(2)
  })
})

it('icons that do not load are asked for once in a while, not without end', async () => {
  const fetched = vi.fn(async () => new Response('', { status: 404 }))
  vi.stubGlobal('fetch', fetched)
  const el = document.body.appendChild(document.createElement('div'))
  const assets = new Assets(on.studio, el)
  Object.assign(on.studio, { tab: 'assets', draw: () => assets.draw() })
  const failed = vi.spyOn(on.studio, 'fail')
  assets.draw()
  await vi.waitFor(() => expect(failed).toHaveBeenCalled())
  await said()
  assets.draw()
  await said()
  expect(failed).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
  vi.stubGlobal('IntersectionObserver', class { observe() {} })
})

it('the project’s own pictures and typefaces stand among the assets', async () => {
  serveFiles()
  on = await studioOf({ home: [HOME, ''] }, {}, { ...FILES, 'public/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'src/icons/truck.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'src/Fraunces-Bold.woff2': 'x', 'src/Fraunces-Italic.woff2': 'y' })
  Object.assign(on.studio, { project: { id: 'p1' }, tab: 'assets' })
  on.studio.bridge.ui.openers = async () => ({ openers: [STUDIO] })
  const el = document.body.appendChild(document.createElement('div'))
  const assets = new Assets(on.studio, el)
  on.studio.draw = () => assets.draw()
  assets.draw()
  await vi.waitFor(() => expect(el.textContent).toContain('From the project'))
  const cards = () => [...el.querySelectorAll('.fd-card[data-tip*="/"]')].map((card) => card.dataset.tip)
  expect(cards()).toContain('public/logo.svg')
  // Two files of one typeface are one row, and one that the board has is none.
  expect([...el.querySelectorAll('.face')].map((row) => row.textContent.replace(/\s+/g, ' ').trim())).toEqual(['Fraunces in the project'])
  // A search goes by the folder too.
  assets.find = 'icons'
  assets.draw()
  expect(cards()).toEqual(['src/icons/truck.svg'])
  let shown
  on.studio.bridge.menu = (at, list) => (shown = list)
  const open = () => el.querySelector('.fd-card[data-tip="src/icons/truck.svg"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  open()
  await said()
  open()
  await shown.find((one) => one?.title === 'Open in SVG Studio').run()
  expect(on.project.opened).toEqual([{ file: 'src/icons/truck.svg', with: 'svg' }])
})
