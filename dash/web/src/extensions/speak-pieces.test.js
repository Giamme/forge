// Speak in the app's own pages: the sounds of a project, and those that a run changed, each to be heard where it stands.
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { gitProject } from './git-project.js'
import { $, $$, button, press, until, words } from './page-app.js'
import { speakWorld } from './speak-world.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

// sound is n bytes that no other has, or git would take one that came for one that went.
let seed = 1
const sound = (n) => Uint8Array.from({ length: n }, () => (seed = (seed * 48_271) % 0x7fffffff) & 255)
const rows = () => $$('.sounds > li').map(words)
const plays = () => $$('.sounds > li[data-on]').map((el) => words($('b', el)))
const heard = [] // the addresses that were played
let world
let forge
let seconds // how long files take, by their names: 2 s, unless a test says otherwise
let blobs // the addresses of what was read out of git -> its bytes
let resized // makes the section another width

beforeEach(() => {
  heard.length = 0
  seconds = {}
  blobs = new Map()
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const address = `blob:${blobs.size + 1}`
    blobs.set(address, blob)
    return address
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((address) => blobs.set(address, null))
  // A browser that plays: it reads the head of a file once it has its address.
  const { prototype } = HTMLMediaElement
  vi.spyOn(prototype, 'load').mockImplementation(() => {})
  vi.spyOn(prototype, 'pause').mockImplementation(() => {})
  vi.spyOn(prototype, 'play').mockImplementation(async function () {
    heard.push(this.getAttribute('src'))
  })
  vi.spyOn(prototype, 'duration', 'get').mockImplementation(function () {
    return this.hasAttribute('src') ? (seconds[this.getAttribute('src').split('/').at(-1)] ?? 2) : NaN
  })
  vi.spyOn(prototype, 'src', 'set').mockImplementation(function (address) {
    this.setAttribute('src', address)
    if (this.preload === 'metadata') setTimeout(() => (Number.isNaN(this.duration) ? this.onerror?.() : this.onloadedmetadata?.()))
  })
})
afterEach(() => vi.restoreAllMocks())

async function begin(slot, { files = {}, context = {}, read_only = false, width = 386, act, base } = {}) {
  world = speakWorld(files)
  forge = Object.assign(world.bridge, {
    hello: Promise.resolve({ piece: { slot, kind: 'section' }, context, read_only, settings: {} }),
    act,
    runs: { get: async ({ run }) => ({ run: { run_id: run, goal: 'Shorter sounds', integration: { base } } }), follow: vi.fn(async () => ({})) },
    panel: { actions: vi.fn() },
    pieces: { changed: vi.fn(async () => {}) },
    bus: { send: vi.fn(async () => {}) },
  })
  forge.files.watch = vi.fn(async () => {})
  kit.forge = forge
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
  await import('../../../extensions/speak/view/pieces.js')
}

describe('on a project', () => {
  const files = { 'assets/sounds/door.ogg': sound(4_000), 'assets/sounds/welcome.mp3': sound(210_000), 'music/tea.wav': sound(900_000), 'readme.md': 'The shop.\n' }

  it('shows the newest first with how long each is, plays one where it stands, and one at a time', async () => {
    seconds = { 'door.ogg': 0.42, 'tea.wav': 84 }
    await begin('project.sections', { files })
    await until(() => expect(rows().toSorted()).toEqual(['door.ogg 0.4 s', 'tea.wav 1:24', 'welcome.mp3 0:02']))
    press(button('Play door.ogg, 0.4 s'))
    await until(() => expect(plays()).toEqual(['door.ogg']))
    press(button('Play tea.wav, 1:24'))
    await until(() => expect(plays()).toEqual(['tea.wav']))
    expect(heard.map((address) => address.split('/').at(-1))).toEqual(['door.ogg', 'tea.wav'])
    press(button('Stop tea.wav, 1:24'))
    expect([plays(), button('Play tea.wav, 1:24')]).toEqual([[], expect.anything()])
  })

  it('says what weighs how much where the browser cannot say how long it is', async () => {
    seconds = { 'welcome.mp3': NaN }
    await begin('project.sections', { files })
    await until(() => expect(rows()).toContain('welcome.mp3 210 KB'))
  })

  it('leads to one of them in Speak, and to all where there are more than it shows', async () => {
    await begin('project.sections', { files: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`sounds/${String(i).padStart(2, '0')}.ogg`, sound(100)])) })
    expect(rows()).toHaveLength(8)
    press(button('Show 00.ogg in Speak'))
    press(button('All 12 sounds'))
    expect(world.opened).toEqual([{ panel: 'speak', context: { sound: 'sounds/00.ogg' } }, { panel: 'speak', context: { sounds: true } }])
    resized(1100)
    expect([rows().length, button('All 12 sounds')]).toEqual([12, undefined])
  })

  it('has a key for a new script, and none where nothing may be changed', async () => {
    await begin('project.sections', { files })
    expect(forge.panel.actions).toHaveBeenCalledWith({ actions: [{ id: 'new', title: 'New script', icon: 'plus' }] })
    await world.emit('panel.action', { id: 'new' })
    expect(world.opened).toEqual([{ panel: 'speak', context: { new: true } }])
    await begin('project.sections', { files, read_only: true })
    expect([forge.panel.actions.mock.calls.length, rows().length]).toEqual([0, 3])
  })

  it('takes in what comes to the project, and has the app count anew', async () => {
    await begin('project.sections', { files })
    world.put('assets/sounds/bell.ogg', sound(9_000))
    await world.emit('files.changed', {})
    await until(() => expect(rows()).toHaveLength(4))
    expect(forge.pieces.changed).toHaveBeenCalledWith({ piece: 'sounds' })
    expect(forge.files.watch).toHaveBeenCalledWith({ folder: '.' })
  })

  it('tells Forge’s own voice to wait while it is heard, and is silent once nobody sees it', async () => {
    await begin('project.sections', { files })
    await world.emit('bus.message', { topic: 'listens?', data: { ask: 1 } })
    expect(forge.bus.send).not.toHaveBeenCalled()
    press(button('Play door.ogg'))
    await world.emit('bus.message', { topic: 'listens?', data: { ask: 2 } })
    expect(forge.bus.send).toHaveBeenCalledWith({ topic: 'listens', data: { ask: 2 } })
    await world.emit('page.left', {})
    expect(plays()).toEqual([])
  })
})

describe('on a run', () => {
  let project
  let base
  beforeAll(() => {
    project = gitProject()
    const tea = sound(12_000)
    base = project.commit({ 'readme.md': 'The shop.\n', 'sounds/door.wav': sound(43_000), 'sounds/bell.ogg': sound(9_000), 'sounds/old.mp3': sound(8_000), 'sounds/tea.ogg': tea })
    const does = (branch, files) => {
      project.git('checkout', '-q', '-b', branch, base)
      project.commit(files)
    }
    does('forge/some-integration', { 'sounds/door.wav': null, 'sounds/door.ogg': sound(4_100), 'sounds/bell.ogg': sound(5_000), 'sounds/old.mp3': null, 'sounds/new.m4a': sound(20_000), 'sounds/tea.ogg': null, 'music/tea.ogg': tea })
    does('forge/many-integration', Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`sounds/${String(i).padStart(2, '0')}.ogg`, sound(1_000 + i)])))
    does('forge/none-integration', { 'readme.md': 'The shop, and its hours.\n' })
    project.git('checkout', '-q', 'main')
  })
  afterAll(() => project.remove())
  const on = (run, more) => begin('run.sections', { context: { run }, act: project.actOf('speak'), base, ...more })

  it('says what became of each, and lets it be heard as it is and as it was', async () => {
    await on('some')
    expect(rows()).toEqual(['bell.ogg 9 KB → 5 KB Before', 'door.ogg 43 KB → 4.1 KB Before', 'new.m4a New, 20 KB', 'tea.ogg Moved, 12 KB', 'old.mp3 Gone, 8 KB'])
    expect($$('.hear').map(({ title }) => title)).toEqual(['sounds/bell.ogg', 'sounds/door.wav → sounds/door.ogg', 'sounds/new.m4a', 'sounds/tea.ogg → music/tea.ogg', 'sounds/old.mp3'])
    press(button('Play door.ogg, 43 KB → 4.1 KB'))
    await until(() => expect(heard).toEqual(['blob:1']))
    expect([plays(), blobs.get('blob:1').type, blobs.get('blob:1').size]).toEqual([['door.ogg'], 'audio/ogg', 4_100])
    const before = button('Before: door.ogg as it was')
    press(before)
    await until(() => expect(heard).toEqual(['blob:1', 'blob:2']))
    expect([plays(), before.getAttribute('aria-pressed'), blobs.get('blob:2').type, blobs.get('blob:2').size]).toEqual([['door.ogg'], 'true', 'audio/wav', 43_000])
    expect(blobs.get('blob:1')).toBe(null) // given back
    press(before)
    expect([plays(), before.getAttribute('aria-pressed')]).toEqual([[], 'false'])
    // One that is gone is heard as it was.
    press(button('Play old.mp3, Gone, 8 KB'))
    await until(() => expect(heard).toHaveLength(3))
    expect([blobs.get('blob:3').type, blobs.get('blob:3').size]).toEqual(['audio/mpeg', 8_000])
    expect([forge.runs.follow.mock.calls, forge.files.watch.mock.calls.length]).toEqual([[[{ run: 'some' }]], 0])
  })

  it('plays only the one that was asked for last, however long another takes to be read', async () => {
    const act = project.actOf('speak')
    let come
    await on('some', { act: async (name, fields, options) => {
      if (name === 'sound' && /new\.m4a$/.test(fields.at)) await new Promise((done) => (come = done))
      return act(name, fields, options)
    } })
    press(button('Play new.m4a, New, 20 KB'))
    await until(() => expect(come).toBeTruthy())
    expect(plays()).toEqual(['new.m4a']) // at once, before it was read
    press(button('Play bell.ogg'))
    await until(() => expect(heard).toHaveLength(1))
    come()
    await new Promise((done) => setTimeout(done, 30))
    expect([heard.length, plays(), [...blobs.values()].map((blob) => blob?.size)]).toEqual([1, ['bell.ogg'], [5_000]])
  })

  it('says why one cannot be heard', async () => {
    const act = project.actOf('speak')
    await on('some', { act: async (name, fields, options) => (name === 'sound' ? { stdout: '', data: '', code: 128, truncated: false } : act(name, fields, options)) })
    press(button('Play new.m4a, New, 20 KB'))
    await until(() => expect(world.toasts).toEqual([{ title: 'new.m4a cannot be heard here', description: 'Git could not read it.', lamp: 'red' }]))
    expect(plays()).toEqual([])
  })

  it('knows what weighs how much that Git LFS keeps elsewhere', async () => {
    project.git('checkout', '-q', '-b', 'forge/large-integration', base)
    project.commit({ 'sounds/sea.wav': `version https://git-lfs.github.com/spec/v1\noid sha256:${'4a'.repeat(32)}\nsize 48000000\n` })
    project.git('checkout', '-q', 'main')
    await on('large')
    expect(rows()).toEqual(['sea.wav New, 48 MB'])
    press(button('Play sea.wav'))
    await until(() => expect(world.toasts).toEqual([{ title: 'sea.wav cannot be heard here', description: 'Git LFS keeps it, outside of the repository.', lamp: 'red' }]))
  })

  it('shows all of them in their place where there are more than it has room for', async () => {
    await on('many')
    expect(rows()).toHaveLength(8)
    press(button('All 14 sounds'))
    expect([rows().length, button('All 14 sounds')]).toEqual([14, undefined])
    // The next run begins with as many as there is room for again.
    await world.emit('context.changed', { context: { run: 'none' } })
    expect(words($('#app'))).toBe('')
    await world.emit('context.changed', { context: { run: 'many' } })
    expect(rows()).toHaveLength(8)
  })

  it('goes on with what is heard while the run goes on, and says why where nothing can be known', async () => {
    await on('some')
    press(button('Play new.m4a, New, 20 KB'))
    await until(() => expect(heard).toHaveLength(1))
    project.git('checkout', '-q', 'forge/some-integration')
    project.commit({ 'sounds/late.ogg': sound(3_000) })
    project.git('checkout', '-q', 'main')
    await world.emit('runs.changed', {})
    await until(() => expect(rows()).toContain('late.ogg New, 3 KB'))
    expect([plays(), button('Stop new.m4a, New, 20 KB')]).toEqual([['new.m4a'], expect.anything()])
    await on('some', { act: async () => Promise.reject(Object.assign(new Error('git is not on this computer'), { kind: 'unavailable' })) })
    expect([rows(), words($('#app > .fd-caption'))]).toEqual([[], 'git is not on this computer'])
  })
})

it('has the app count them, and show nothing where there are none', async () => {
  const project = gitProject()
  const base = project.commit({ 'sounds/bell.ogg': sound(900) })
  project.git('checkout', '-q', '-b', 'forge/one-integration')
  project.commit({ 'sounds/bell.ogg': sound(500), 'sounds/door.ogg': sound(400) })
  project.git('checkout', '-q', '-b', 'forge/two-integration', base)
  project.commit({ 'readme.md': 'The shop.\n' })
  world = speakWorld({ 'sounds/bell.ogg': sound(900), 'music/tea.mp3': sound(100) })
  const said = {}
  kit.forge = Object.assign(world.bridge, { tools: { handle: () => {} }, pieces: { handle: (all) => Object.assign(said, all) }, sound: {}, bus: { send: async () => {} } })
  vi.resetModules()
  await import('../../../extensions/speak/background.js')
  const call = { files: world.bridge.files, runs: { get: async ({ run }) => ({ run: { run_id: run, goal: '', integration: { base } } }) }, act: project.actOf('speak') }
  expect(await said.changed([{ run: 'one' }, { run: 'two' }], call)).toEqual([{ text: '2' }, null])
  expect(await said.sounds([{}], call)).toEqual([{ text: '2' }])
  expect(await said.sounds([{}], { files: { list: async () => ({ entries: [] }) } })).toEqual([null])
  project.remove()
  // The manifest has a page for both, and an answer for both.
  const { pieces } = JSON.parse(readFileSync('../extensions/speak/forge-extension.json', 'utf8'))
  expect(pieces.map(({ id, page, state }) => [id, page, state])).toEqual([['changed', 'pieces.html', true], ['sounds', 'pieces.html', true]])
})
