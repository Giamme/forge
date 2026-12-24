// Model in the app's own pages: the models that a run changed, those of a project, and those that go with a message. No
// picture is drawn here: what draws them stands in, and says what it was asked to draw.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { write } from '../../../extensions/model/doc/format.js'
import { $, $$, button, drawn, type, until, words } from './page-app.js'
import { project, sceneOf } from './model-kit.js'

const stand = vi.hoisted(() => ({ forge: null, drawn: [], fails: false, waits: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({
  get forge() {
    return stand.forge
  },
}))
vi.mock('../../../internal/extensions/kit/picture.js', () => ({ toBlob: async (canvas, type) => ({ canvas, type }) }))
vi.mock('../../../extensions/model/view/room.js', () => ({ coloursOf: () => ({ back: '#101412' }) })) // jsdom has no canvas to read a colour with
vi.mock('../../../extensions/model/view/small.js', () => ({
  Brush: class {
    shelf = { partsOf: (path) => [path] }
    async small(scene, how) {
      if (stand.fails) throw new Error('no WebGL here')
      const [{ name }] = scene.objects
      stand.drawn.push(how ? `${name} ${how.width}` : name)
      await stand.waits
      return { canvas: { toDataURL: () => `data:image/webp;base64,${name}` }, count: scene.objects.length, clips: 0, wrong: null }
    }
    forget() {}
  },
}))

const model = (name) => write(sceneOf([{ name, shape: 'box' }]))
const some = (...names) => Object.fromEntries(names.map((name) => [`models/${name}/scene.json`, model(name)]))
let lab
const heard = {}
const emit = async (event, detail) => Promise.all((heard[event] ?? []).map((does) => does(detail)))
async function begin(piece, { files = {}, context = {}, act, read_only = false, keeps } = {}) {
  if (!keeps) lab = project(files)
  for (const event of Object.keys(heard)) delete heard[event]
  Object.assign(stand, { drawn: [], fails: false, waits: null })
  stand.forge = {
    ...lab.bridge,
    files: { ...lab.bridge.files, watch: vi.fn(async () => {}) },
    hello: Promise.resolve({ piece, context, read_only, settings: {} }),
    on: (event, does) => (heard[event] ??= []).push(does),
    act,
    runs: { get: async ({ run }) => ({ run: { run_id: run, goal: 'A friendlier lamp', integration: { base: 'aaaaaaa', accepted: 'bbbbbbb' } } }), follow: vi.fn(async () => {}) },
    ui: { open: vi.fn(async () => {}), toast: vi.fn(async () => {}) },
    pieces: { pick: vi.fn(async () => {}) },
    panel: { actions: vi.fn() },
  }
  document.body.className = ''
  document.body.innerHTML = '<div id="app"></div>'
  vi.resetModules()
  await import('../../../extensions/model/view/pieces.js')
}
afterEach(() => vi.clearAllTimers())
const pictures = () => $$('.looks img').map((img) => img.getAttribute('src').split(',')[1])
const done = (n) => until(() => expect($$('.looks img')).toHaveLength(n))

describe('on a run', () => {
  const piece = { slot: 'run.sections', kind: 'section' }
  // git has two commits, aaaaaaa and bbbbbbb, with a scene of the name `${commit letter} ${model}`.
  const git = (list) => vi.fn(async (name, fields) => {
    const stdout = { commit: () => fields.ref.replace(/^forge.*/, 'bbbbbbb'), changed: () => list.map(([sign, path]) => `${sign}\0models/${path}/scene.json\0`).join(''), scene: () => model(`${fields.at[0]} ${fields.at.split('/')[1]}`) }[name]()
    return { stdout, code: 0 }
  })

  it('shows each model as it was and as it is, those that changed first', async () => {
    await begin(piece, { context: { run: 'k1' }, act: git([['A', 'cup'], ['M', 'desk-lamp'], ['D', 'rocket']]) })
    await done(4)
    expect($$('.shot').map(words)).toEqual(['Desk lamp', 'Cup New', 'Rocket Gone'])
    expect(pictures()).toEqual(['a desk-lamp', 'b desk-lamp', 'b cup', 'a rocket'])
    expect(stand.drawn).toEqual(['a desk-lamp', 'b desk-lamp', 'b cup 960', 'a rocket 960']) // one picture is as wide as two
    expect($('[data-gone] img')).toBe($$('.looks img')[3])
    expect($$('.shot').map((el) => el.getAttribute('aria-label'))).toEqual(['Desk lamp Changed', null, null]) // two pictures say it to who sees them
    $$('.shot')[1].click()
    expect(stand.forge.ui.open).toHaveBeenCalledWith({ panel: 'studio', context: { run: 'k1', model: 'models/cup' } })
  })

  it('draws a version once: what a commit holds stays as it is', async () => {
    const act = git([['M', 'desk-lamp']])
    await begin(piece, { context: { run: 'k1' }, act })
    await done(2)
    await emit('runs.changed')
    await new Promise((later) => setTimeout(later, 400))
    expect(stand.drawn).toHaveLength(2)
    // They are kept in the project's store, so that the next page on the run has them at once.
    await until(async () => expect(Object.keys((await lab.bridge.store.get({ key: 'versions', scope: 'project' })).value ?? {})).toHaveLength(2))
    await begin(piece, { context: { run: 'k1' }, act, keeps: true })
    expect(pictures()).toEqual(['a desk-lamp', 'b desk-lamp'])
    expect(stand.drawn).toEqual([])
  }, 30_000)

  it('follows the run that is picked, and shows nothing for one that changed none', async () => {
    await begin(piece, { context: { run: 'k1' }, act: git([]) })
    expect(words($('#app'))).toBe('')
    expect(stand.forge.runs.follow).toHaveBeenLastCalledWith({ run: 'k1' })
    await emit('context.changed', { context: { run: 'k2' } })
    expect(stand.forge.runs.follow).toHaveBeenLastCalledWith({ run: 'k2' })
  })

  it('shows twelve at most, and leads to the rest', async () => {
    await begin(piece, { context: { run: 'k1' }, act: git(Array.from({ length: 14 }, (_, i) => ['A', `m${i + 10}`])) })
    await done(12)
    button('All 14 models').click()
    expect(stand.forge.ui.open).toHaveBeenCalledWith({ panel: 'studio', context: { run: 'k1', model: 'models/m10' } })
  })

  it('says why there is nothing to see', async () => {
    await begin(piece, { context: { run: 'k1' }, act: async () => Promise.reject(new Error('git is not here')) })
    expect(words($('.fd-caption'))).toBe('git is not here')
  })
})

describe('on a project', () => {
  const piece = { slot: 'project.sections', kind: 'section' }

  it('shows its models, opens one, and makes a new one', async () => {
    await begin(piece, { files: some('cup', 'desk-lamp') })
    await done(2)
    expect($$('.shot').map(words).sort()).toEqual(['Cup', 'Desk lamp'])
    expect($$('.shot').map((el) => el.title).sort()).toEqual(['Open Cup in Model', 'Open Desk lamp in Model'])
    button('Desk lamp').click()
    expect(stand.forge.ui.open).toHaveBeenLastCalledWith({ panel: 'studio', document: 'models/desk-lamp', tab: false, context: { model: 'models/desk-lamp' } })
    expect(stand.forge.panel.actions).toHaveBeenCalledWith({ actions: [{ id: 'new', title: 'New model', icon: 'plus' }] })
    await emit('panel.action', { id: 'new' })
    expect(stand.forge.ui.open).toHaveBeenLastCalledWith({ panel: 'studio', context: { make: 'empty' } })
  })

  it('leaves its pictures to the first page of Model, with what of a file does not read', async () => {
    const quay = JSON.stringify({ forge_model: 1, objects: [{ name: 'Wall', shape: 'bix' }, { name: 'Post', shape: 'cylinder' }] })
    await begin(piece, { files: { ...some('cup'), 'models/quay/scene.json': quay } })
    await done(2)
    const kept = async () => (await lab.bridge.store.get({ key: 'thumbs', scope: 'project' })).value ?? {}
    await until(async () => expect(Object.keys(await kept())).toHaveLength(2))
    const all = await kept()
    expect(all['models/cup']).toEqual({ src: 'data:image/webp;base64,cup', count: 1, clips: 0, key: expect.stringMatching(/^models\/cup \d+ #101412$/), of: {} })
    expect(all['models/quay'].left).toMatch(/Wall.*bix/)
  }, 30_000)

  it('draws a model that goes on changing as it is by then, and not as it was in between', async () => {
    await begin(piece, { files: some('cup') })
    await done(1)
    let go
    stand.waits = new Promise((done) => (go = done))
    for (const name of ['one', 'two', 'three']) {
      lab.put('models/cup/scene.json', model(name))
      await emit('files.changed', {})
      await new Promise((later) => setTimeout(later, 400))
    }
    go()
    await until(() => expect(pictures()).toEqual(['three']))
    expect(stand.drawn).toEqual(['cup', 'one', 'three'])
  })

  it('offers nothing to make where nothing may be changed', async () => {
    await begin(piece, { files: some('cup'), read_only: true })
    expect(stand.forge.panel.actions).not.toHaveBeenCalled()
  })

  it('draws the one that changed, and only that', async () => {
    await begin(piece, { files: some('cup', 'desk-lamp') })
    await done(2)
    await lab.bridge.files.write({ folder: 'models', path: 'cup/scene.json', text: model('Another cup') })
    await emit('files.changed', { paths: ['cup/scene.json'] })
    await until(() => expect(stand.drawn).toHaveLength(3))
    expect(stand.drawn.at(-1)).toBe('Another cup')
  })
})

describe('for a message', () => {
  const piece = { slot: 'composer', kind: 'provider' }

  it('gives the marked ones with what they are, and a picture of the first four', async () => {
    await begin(piece, { files: some('a-one', 'a-two', 'b-one', 'b-two', 'c-one') })
    await done(5)
    expect(button('Attach')).toBeUndefined()
    for (const el of $$('.shot')) el.click()
    await drawn()
    expect($$('.shot').every((el) => el.getAttribute('aria-pressed') === 'true')).toBe(true)
    button('Attach 5 models').click()
    await until(() => expect(stand.forge.pieces.pick).toHaveBeenCalled())
    const [{ items }] = stand.forge.pieces.pick.mock.calls[0]
    expect(items.map(({ image }) => !!image)).toEqual([true, true, true, true, false])
    expect(items.find(({ title }) => title === 'A one')).toMatchObject({ id: 'models/a-one', icon: 'box', text: expect.stringMatching(/^The 3D model models\/a-one\/scene\.json\. a-one: 1 object/) })
    expect(stand.drawn.slice(5).every((one) => / 1024$/.test(one))).toBe(true)
    await until(() => expect(button('Attach')).toBeUndefined()) // they are on the message now
  })

  it('takes eight at most, and goes on without pictures where nothing can be drawn', async () => {
    await begin(piece, { files: some(...'abcdefghij') })
    await done(10)
    for (const el of $$('.shot')) el.click()
    await drawn()
    stand.fails = true
    button('Attach 8 models').click()
    await until(() => expect(stand.forge.pieces.pick).toHaveBeenCalled())
    expect(stand.forge.pieces.pick.mock.calls[0][0].items.map(({ image }) => image)).toEqual(Array(8).fill(undefined))
  })

  it('finds one by its name, and says when there is none', async () => {
    await begin(piece, { files: some('cup', 'desk-lamp', 'dock-robot', 'island', 'rocket', 'tall lamp', 'tree') })
    const field = $('fd-search input') ?? $('fd-search')
    const find = async (text) => {
      field.value = text
      $('fd-search').dispatchEvent(new CustomEvent('input', { detail: { value: text } }))
      await drawn()
    }
    await find('lamp')
    expect($$('.shot').map(words).sort()).toEqual(['Desk lamp', 'Tall lamp'])
    await find('whale')
    expect($('fd-empty').getAttribute('heading')).toBe('No model is called that')
    await type(field, '')
  })

  it('opens Model where it is a panel of its own', async () => {
    await begin(undefined, { files: some('cup') })
    await done(1)
    expect($('.shot').hasAttribute('aria-pressed')).toBe(false)
    $('.shot').click()
    expect(stand.forge.ui.open).toHaveBeenCalledWith({ panel: 'studio', document: 'models/cup', tab: false, context: { model: 'models/cup' } })
  })

  it('says that a project has none, and why one cannot be drawn', async () => {
    await begin(piece)
    expect($('fd-empty').getAttribute('heading')).toBe('No models yet')
    await begin(piece, { files: { 'models/broken/scene.json': '{' } })
    await until(() => expect($('.looks fd-icon')).toBeTruthy())
    $('.shot').click()
    await drawn()
    button('Attach 1 model').click()
    await until(() => expect(stand.forge.pieces.pick).toHaveBeenCalled())
    expect(stand.forge.pieces.pick.mock.calls[0][0].items[0].text).toMatch(/^The 3D model models\/broken\/scene\.json, whose file does not read: /)
  })
})
