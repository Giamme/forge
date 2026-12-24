// Imagine in the app's own pages: the pictures that a run changed, those of a project, and those that go with a message.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Library } from '../../../extensions/imagine/library/library.js'
import { gitProject } from './git-project.js'
import { drawing, imagineWorld, until, written } from './imagine-world.js'
import { $, $$, button, drawn, words } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

const picture = (kind, width, height, weight) => written(`image/${kind}`, { width, height, weight })
const cards = () => $$('.shot').map(words)
let world
let forge
let resized // makes the section another width
beforeEach(drawing)
afterEach(() => vi.clearAllTimers())

async function begin(piece, { files = {}, drawn: made = [], context = {}, read_only = false, width = 386, ...app } = {}) {
  world = imagineWorld(files, app)
  const library = new Library(world.bridge)
  for (const [i, said] of made.entries()) {
    const about = { id: `k${i}`, words: said, at: '2026-12-24T10:00:00.000Z' }
    const kept = await library.put(about, 1, { full: new Blob([picture('png', 2048, 1024, 9_000)]), small: new Blob([picture('webp', 480, 240, 900)], { type: 'image/webp' }) })
    await library.add(about, { n: 1, seed: i, ...kept })
  }
  forge = Object.assign(world.bridge, {
    hello: Promise.resolve({ piece, context, read_only, settings: {} }),
    act: app.act,
    runs: { get: async ({ run }) => ({ run: { run_id: run, goal: 'Lighter pictures', integration: { base: app.base } } }), follow: vi.fn(async () => ({})) },
    panel: { actions: vi.fn() },
    pieces: { changed: vi.fn(async () => {}), pick: vi.fn(async () => {}) },
  })
  forge.files.watch = vi.fn(async () => {})
  kit.forge = forge
  document.body.className = ''
  document.body.innerHTML = '<div id="app"></div>'
  let wide = width
  Object.defineProperty(document.getElementById('app'), 'clientWidth', { get: () => wide })
  vi.stubGlobal('ResizeObserver', class {
    constructor(does) {
      resized = (to) => ((wide = to), does())
    }
    observe() {}
  })
  vi.resetModules()
  await import('../../../extensions/imagine/view/pieces.js')
}

describe('on a run', () => {
  const piece = { slot: 'run.sections', kind: 'section' }
  let project
  let base
  const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`shots/${i}.png`, picture('png', 100, 100, 1_000 + 10 * i)]))
  beforeAll(() => {
    project = gitProject()
    base = project.commit({ 'readme.md': 'The shop.\n', 'public/team.jpg': picture('jpeg', 800, 600, 90_000), 'public/old.png': picture('png', 640, 480, 8_000), 'public/logo.png': picture('png', 64, 64, 2_000) })
    const does = (branch, files) => {
      project.git('checkout', '-q', '-b', branch, base)
      project.commit(files)
    }
    does('forge/some-integration', { 'public/team.jpg': picture('jpeg', 800, 600, 40_000), 'public/old.png': null, 'public/boat.webp': picture('webp', 1024, 768, 20_050), 'odd.png': 'This is no picture.\n' })
    does('forge/many-integration', many)
    does('forge/none-integration', { 'readme.md': 'The shop, and its hours.\n' })
    project.git('checkout', '-q', 'main')
  })
  afterAll(() => project.remove())
  const on = (run) => begin(piece, { context: { run }, act: project.actOf('imagine'), base })

  it('shows each half as it was and half as it is, with what became of it, and opens it in Imagine', async () => {
    await on('some')
    await until(() => expect($$('.shot img')).toHaveLength(4))
    expect(cards()).toEqual(['team.jpg 90 KB → 40 KB', 'odd.png New, 20 bytes', 'boat.webp New, 20 KB', 'old.png Gone, 8 KB'])
    const looks = $$('.looks')
    expect(looks.map((el) => [el.children.length, el.hasAttribute('data-half')])).toEqual([[2, true], [1, false], [1, false], [1, false]])
    expect($$('[data-gone] img')).toEqual([$('img', looks[3])])
    // What is no picture says so in its place.
    expect($('[title]', looks[1]).title).toBe('This does not read as a picture.')
    button('team.jpg').click()
    expect(world.opened).toEqual([{ panel: 'imagine', context: { run: 'some', file: 'public/team.jpg' } }])
    expect(forge.runs.follow).toHaveBeenCalledWith({ run: 'some' })
    expect([document.body.className, forge.files.watch.mock.calls.length]).toEqual(['', 0])
  })

  it('shows whole rows, as many as a section has room for, and the way to the rest', async () => {
    await on('many')
    expect(cards()).toHaveLength(6)
    expect($$('.fd-key').map(words)).toEqual(['All 9 pictures'])
    resized(1300)
    expect(cards()).toHaveLength(9)
    expect($$('.fd-key')).toEqual([])
    resized(386)
    button('All 9 pictures').click()
    expect(world.opened).toEqual([{ panel: 'imagine', context: { run: 'many' } }])
  })

  it('shows nothing for a run that changed no picture, and why where it cannot be known', async () => {
    await on('none')
    expect([cards(), words($('#app'))]).toEqual([[], ''])
    await begin(piece, { context: { run: 'some' }, base, act: async () => Promise.reject(Object.assign(new Error('git is not on this computer'), { kind: 'unavailable' })) })
    expect([cards(), words($('#app > .fd-caption'))]).toEqual([[], 'git is not on this computer'])
  })

  it('follows the run that shows, and takes in what it does next', async () => {
    await on('none')
    await world.emit('context.changed', { context: { run: 'some' } })
    await until(() => expect(cards()).toHaveLength(4))
    expect(forge.runs.follow).toHaveBeenLastCalledWith({ run: 'some' })
    project.git('checkout', '-q', 'forge/some-integration')
    project.commit({ 'public/lamp.png': picture('png', 300, 200, 60_050) })
    project.git('checkout', '-q', 'main')
    await world.emit('runs.changed', {})
    await until(() => expect(cards()).toContain('lamp.png New, 60 KB'))
    await until(() => expect(button('lamp.png').querySelector('img')).toBeTruthy())
  })
})

describe('on a project', () => {
  const piece = { slot: 'project.sections', kind: 'section' }
  const files = {
    'public/hero.png': picture('png', 1200, 600, 90_000),
    'public/team.jpg': picture('jpeg', 800, 600, 40_000),
    'tests/shot.png': picture('png', 640, 480, 8_000),
    'public/favicon.png': picture('png', 32, 32, 2_000),
    'notes.md': 'No picture.\n',
  }

  it('shows those of the product first, the newest of them first, and opens one', async () => {
    await begin(piece, { files })
    expect(cards()).toEqual(['team.jpg 40 KB', 'hero.png 90 KB', 'favicon.png 2 KB', 'shot.png 8 KB'])
    button('hero.png').click()
    expect(world.opened).toEqual([{ panel: 'imagine', context: { file: 'public/hero.png' } }])
  })

  it('leads to all of them where there are more than it shows', async () => {
    await begin(piece, { files: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`public/${String(i).padStart(2, '0')}.png`, picture('png', 64, 64, 2_000)])) })
    expect(cards()).toEqual(['19', '18', '17', '16', '15', '14'].map((name) => `${name}.png 2 KB`))
    button('All 20 pictures').click()
    expect(world.opened).toEqual([{ panel: 'imagine', context: { place: 'files' } }])
  })

  it('has a key for a new one, and none where nothing may be changed', async () => {
    await begin(piece, { files })
    expect(forge.panel.actions).toHaveBeenCalledWith({ actions: [{ id: 'new', title: 'New picture', icon: 'plus' }] })
    await world.emit('panel.action', { id: 'new' })
    expect(world.opened).toEqual([{ panel: 'imagine', context: { new: true } }])
    await begin(piece, { files, read_only: true })
    expect(forge.panel.actions).not.toHaveBeenCalled()
    expect(cards()).toHaveLength(4)
  })

  it('takes in what comes into the project, and has the app count anew', async () => {
    await begin(piece, { files })
    expect(forge.files.watch).toHaveBeenCalledWith({ folder: '.' })
    world.put('public/lamp.webp', picture('webp', 300, 200, 5_000))
    await world.emit('files.changed', { folder: '.', paths: ['public/lamp.webp'] })
    expect(forge.pieces.changed).toHaveBeenCalledWith({ piece: 'pictures' })
    await until(() => expect(cards()[0]).toBe('lamp.webp 5 KB'))
  })
})

describe('for a message', () => {
  const piece = { slot: 'composer', kind: 'provider' }
  const files = Object.fromEntries('abcdefghi'.split('').map((name) => [`public/${name}.png`, picture('png', 2400, 1200, 90_000)]))
  const attached = async () => {
    await until(() => expect(forge.pieces.pick).toHaveBeenCalledTimes(1))
    return forge.pieces.pick.mock.calls[0][0].items
  }

  it('has what was drawn here and what the project has, and gives the marked ones, four of them with the picture', async () => {
    await begin(piece, { files, drawn: ['A lighthouse on a cliff', 'A kettle with steam'] })
    expect($$('section').map((el) => [el.getAttribute('aria-label'), words($('h2', el))])).toEqual([['Drawn here', 'Drawn here2'], ['Shop', 'Shop9']])
    expect(document.body.className).toBe('fd-app')
    expect(button('Attach')).toBeUndefined()
    for (const name of ['A kettle', 'a.png', 'b.png', 'c.png', 'd.png']) button(name).click()
    await drawn()
    expect($$('[aria-pressed="true"]')).toHaveLength(5)
    button('Attach 5 pictures').click()
    const items = await attached()
    expect(items.map(({ image }) => !!image)).toEqual([true, true, true, true, false])
    expect(items[0]).toMatchObject({ id: 'k1-1', title: 'A kettle with steam', icon: 'image', text: 'The picture k1-1 that Imagine drew from: A kettle with steam' })
    expect(items.map(({ title }) => title).slice(1).toSorted()).toEqual(['a.png', 'b.png', 'c.png', 'd.png'])
    expect(items.find(({ title }) => title === 'a.png')).toMatchObject({ id: 'public/a.png', text: 'The project’s picture public/a.png, 90 KB.' })
    // They are on the message now, and nothing is marked any more.
    await until(() => expect([$$('[aria-pressed="true"]').length, button('Attach')]).toEqual([0, undefined]))
  })

  it('takes eight at most, and one that cannot be drawn goes with its words', async () => {
    await begin(piece, { files: { ...files, 'odd.png': 'This is no picture.\n' } })
    button('odd.png').click()
    for (const el of $$('.shot')) if (el !== button('odd.png')) el.click()
    await drawn()
    expect($$('[aria-pressed="true"]')).toHaveLength(8)
    button('Attach 8 pictures').click()
    const items = await attached()
    expect(items).toHaveLength(8)
    expect(items.find(({ title }) => title === 'odd.png')).toEqual({ id: 'odd.png', title: 'odd.png', icon: 'image', text: 'The project’s picture odd.png, 20 bytes.' })
  })

  it('finds them by their words and by their folder', async () => {
    await begin(piece, { files, drawn: ['A lighthouse on a cliff', 'A kettle with steam'] })
    const find = async (value) => {
      $('fd-search').dispatchEvent(new CustomEvent('input', { detail: { value } }))
      await drawn()
    }
    await find('CLIFF light')
    expect(cards().map((card) => card.split(' ').slice(0, 2).join(' '))).toEqual(['A lighthouse'])
    await find('/c')
    expect(cards()).toEqual(['c.png 90 KB'])
    await find('whale')
    expect($('fd-empty').getAttribute('heading')).toBe('No picture is called that')
  })

  it('opens Imagine where it is a panel of its own', async () => {
    await begin(undefined, { files, drawn: ['A kettle with steam'] })
    expect($('.shot').hasAttribute('aria-pressed')).toBe(false)
    button('A kettle').click()
    button('b.png').click()
    expect(world.opened).toEqual([{ panel: 'imagine', context: { picture: 'k0-1' } }, { panel: 'imagine', context: { file: 'public/b.png' } }])
  })

  it('shows what was drawn also without a project, and says it where there is nothing yet', async () => {
    await begin(piece, { project: null, drawn: ['A kettle with steam'] })
    expect($$('section h2').map(words)).toEqual(['Drawn here1'])
    await begin(piece, { project: null })
    expect($('fd-empty').getAttribute('heading')).toBe('No pictures yet')
  })
})
