// The page of Imagine from its own main.js: what it shows, and what a person does on it with the pointer and the keys.
import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { drawing, imagineWorld, Painter, until, written } from './imagine-world.js'
import { $, $$, button, drawn, key, press, stage, type, words } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

const FILES = {
  'public/img/hero.png': written('image/png', { width: 2400, height: 1200, weight: 900_000 }),
  'public/img/team.jpg': written('image/jpeg', { width: 800, height: 600, weight: 90_000 }),
  'site/logo.png': written('image/png', { width: 64, height: 64, weight: 2000 }),
}
const app = {} // what the page told the app
let world, painter, unseen, studio

beforeAll(async () => {
  drawing()
  stage('imagine', readFileSync('../extensions/imagine/index.html', 'utf8'))
  // A layout, as far as the page asks for one.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} })
  // The next frame comes at once.
  vi.stubGlobal('requestAnimationFrame', (does) => setTimeout(does))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  Object.defineProperties(HTMLElement.prototype, {
    clientWidth: { get: () => 900 },
    offsetWidth: { get: () => 100 },
    offsetParent: { get() { return this.parentElement } },
  })
  Element.prototype.scrollTo = () => {}
  world = imagineWorld(FILES)
  const { bridge } = world
  kit.forge = Object.assign(bridge, {
    hello: Promise.resolve({ read_only: false, context: null }),
    state: { get: async () => ({ state: { left: 260, no_right: false, draft: { words: 'Left from before', look: 'line', shape: 'wide', width: 1344, height: 752, count: 2, engine: null, seed: null } } }), set: async ({ state }) => void (app.state = state) },
    panel: { set: async (fields) => void Object.assign(app, fields), actions: async ({ actions }) => void (app.actions = actions) },
    commands: { set: async ({ commands }) => void (app.commands = commands) },
  })
  bridge.chat.context = async ({ items }) => void (app.about = items)
  painter = new Painter()
  unseen = world.unseen([painter])
  await import('../../../extensions/imagine/main.js')
  ;({ studio } = window)
  await until(() => expect(app.actions).toHaveLength(3))
})

beforeEach(async () => {
  Object.assign(painter, { wrong: null, hold: null, lacks: null, asked: [] })
  world.state = 'ready'
  world.menus.length = world.toasts.length = world.chats.length = world.runs.length = 0
  studio.locked = false
})

const area = () => $('#ask textarea')
const cells = () => $$('#wall [role="option"]')
const named = (selector) => $$(selector).map(words)
const option = (el) => el.getAttribute('aria-label')
const change = (el, value) => {
  el.dispatchEvent(new CustomEvent('change', { detail: { value } }))
  return drawn()
}
const drawKey = () => $$('#ask button').find((el) => words(el) === 'Draw')
const entry = (title) => $$('#left .entry').find((el) => words(el).startsWith(title))
// say has something drawn as a person does: words, then Enter.
async function say(text, fields = {}) {
  Object.assign(studio.draft, { look: null, shape: 'square', width: 256, height: 256, count: 1, seed: null, ...fields })
  const before = studio.library.pictures.length
  await type(area(), text)
  await key(area(), 'Enter')
  await until(() => expect(studio.library.pictures.length).toBe(before + studio.draft.count))
  await until(() => expect(studio.orders).toEqual([]))
  await until(() => expect(cells().slice(0, studio.draft.count).map(option)).toEqual(new Array(studio.draft.count).fill(text)))
}

describe('the first time', () => {
  it('has what was being written, and words to try where no picture is', async () => {
    expect(area().value).toBe('Left from before')
    expect(named('.pill').slice(0, 2)).toEqual(['Ink line', 'Wide'])
    expect($$('.sample')).toHaveLength(6)
    press($$('.sample')[1])
    expect(area().value).toMatch(/^A small blue robot watering a plant/)
    expect(studio.draft).toMatchObject({ look: null, width: 1024, height: 1024, seed: 9, count: 1 })
    expect(words(button('Seed 9'))).toBe('Seed 9')
    press(button('Seed 9'))
    await drawn()
    expect([studio.draft.seed, button('Seed 9')]).toEqual([null, undefined])
    expect(named('#left .entry')).toEqual(['Made here', 'Starred', 'Kept in Shop', 'All pictures3', 'Heavy1', 'public/img2', 'site1'])
    expect($$('#left [data-path] span').map(words)).toEqual(['/img', 'site']) // what always shows of a path
  })
})

describe('drawing', () => {
  it('shows how far it is and the picture as it becomes, then the picture', async () => {
    let go
    painter.hold = (_words, step) => step === 2 && new Promise((done) => (go = done))
    const done = say('A red kettle on a table')
    await until(() => expect($('.order .tile img')?.src).toMatch(/^data:image\/webp/))
    expect([words($('.order h2')), words($('.order small'))]).toEqual(['A red kettle on a table', 'Drawing'])
    await until(() => expect(app.badge).toBe(1))
    go()
    await done
    expect($('.order')).toBeNull()
    expect(cells().map(option)).toEqual(['A red kettle on a table'])
    expect(words($('#wall h2'))).toBe('Today')
    await until(() => expect(app.badge).toBeNull())
  })

  it('shows what a window left undone when it went away, with the keys to go on or to forget it', async () => {
    const small = () => words($('.order small'))
    for (const [does, count] of [['Go on', 3], ['Forget', 1]]) {
      painter.asked = []
      painter.hold = () => painter.asked.length === 2 && new Promise(() => {})
      Object.assign(studio.draft, { look: null, shape: 'square', width: 256, height: 256, count: 3, seed: null })
      await type(area(), 'A yellow boat')
      await key(area(), 'Enter')
      await until(() => expect(small()).toBe('Drawing 2 of 3'))
      await until(() => expect(JSON.parse(world.own.text('wanted.json')).orders[0]).toMatchObject({ n: 2, stage: 'draws' }))
      unseen.close()
      // The app is opened again an hour later.
      const note = JSON.parse(world.own.text('wanted.json'))
      world.own.put('wanted.json', JSON.stringify({ ...note, when: note.when - 3_600_000 }))
      painter.hold = null
      unseen = world.unseen([painter])
      await until(() => expect(small()).toBe('1 of 3 drawn. The window that drew went away.'))
      expect([$$('.order .tile'), $('.order fd-lamp').getAttribute('state')]).toEqual([[], 'hollow-amber'])
      // What it has is on the wall, where all can be done with it.
      const boats = () => cells().filter((el) => option(el) === 'A yellow boat')
      const [before] = [boats().length]
      expect(option(cells()[0])).toBe('A yellow boat')
      press(button(does))
      await until(() => expect(studio.orders).toEqual([]))
      await until(() => expect(boats().length).toBe(before + count - 1))
      await until(() => expect($('.order')).toBeNull())
    }
  })

  it('shows what was asked for, unless one has gone on elsewhere before the answer came', async () => {
    const { background } = studio
    const { ask } = background
    let answered
    onTestFinished(() => void (background.ask = ask))
    background.ask = async (what, data) => {
      const answer = await ask.call(background, what, data)
      if (what === 'draw') await new Promise((done) => (answered = done))
      return answer
    }
    for (const [from, on] of [['public/img', null], ['public/img', 'site']]) {
      press(entry(from))
      const before = studio.library.pictures.length
      await type(area(), 'A green cup')
      await key(area(), 'Enter')
      await until(() => expect(answered).toBeDefined())
      if (on) press(entry(on))
      answered()
      answered = undefined
      await until(() => expect(studio.library.pictures.length).toBe(before + studio.draft.count))
      await until(() => expect(studio.orders).toEqual([]))
      expect([studio.place, studio.folder]).toEqual(on ? ['files', on] : ['made', null])
    }
    press(entry('Made here'))
    await drawn()
  })

  it('stops when one says so', async () => {
    painter.hold = (_words, step, signal) => step === 1 && new Promise((done) => signal.addEventListener('abort', done))
    const before = cells().length
    await type(area(), 'A blue cup')
    await key(area(), 'Enter')
    await until(() => expect(button('Stop')).toBeDefined())
    press('Stop')
    await until(() => expect($('.order')).toBeNull())
    expect(cells()).toHaveLength(before)
  })

  it('needs words, and a new line is Shift and Enter', async () => {
    await type(area(), '  ')
    expect(drawKey().disabled).toBe(true)
    await key(area(), 'Enter')
    await type(area(), 'A cup')
    expect(drawKey().disabled).toBe(false)
    await key(area(), 'Enter', { shiftKey: true })
    expect(painter.asked).toEqual([])
    // Whoever has a few words only can have them written out.
    press('Have the Art director write it out')
    await until(() => expect(world.chats).toEqual([{ chat: 'director', text: 'Draw this for me, and write it out so that it comes out well: A cup' }]))
  })
})

describe('how it is drawn', () => {
  it('is picked from the looks, or written', async () => {
    press(named('.pill')[0].startsWith('Look') ? 'Look' : $$('.pill')[0])
    await drawn()
    expect($$('.looks-pop [role="radio"]')).toHaveLength(17)
    press($$('.looks-pop [role="radio"]').find((el) => words(el) === 'Linocut'))
    await drawn()
    expect([studio.draft.look, words($$('.pill')[0])]).toEqual(['linocut', 'Linocut'])
    press($$('.pill')[0])
    await drawn()
    press('New look')
    const save = () => $('.looks-pop button[type="submit"]').disabled
    await type($('.looks-pop input'), 'Shop paper')
    expect(save()).toBe(true) // until it says how a picture is drawn
    await type($('.looks-pop textarea'), 'Matte paper, two inks')
    expect(save()).toBe(false)
    $('.looks-pop form').dispatchEvent(new Event('submit', { cancelable: true }))
    await until(() => expect(words($$('.pill')[0])).toMatch(/Shop paper$/))
    // The look of all that is new in the project.
    press($$('.pill')[0])
    await drawn()
    await change($('.looks-pop fd-switch'), true)
    await until(() => expect(studio.looks.here).toBe(studio.draft.look))
    await change($('.looks-pop fd-switch'), false)
    await until(() => expect(studio.looks.here).toBeNull())
  })

  it('has a shape, or an exact size', async () => {
    press($$('.pill')[1])
    await drawn()
    press($$('.shape').find((el) => words(el).startsWith('Banner')))
    await drawn()
    expect([studio.draft.width, studio.draft.height, words($$('.pill')[1])]).toEqual([1536, 640, 'Banner'])
    press($$('.pill')[1])
    await drawn()
    await change($('.shapes-pop fd-number[label="W"]'), 700)
    expect(words($$('.pill')[1])).toBe('704 × 640')
    // One that is larger than any of the shapes needs more of the card.
    expect($('.shapes-pop .fd-caption')).toBeNull()
    await change($('.shapes-pop fd-number[label="W"]'), 1920)
    await change($('.shapes-pop fd-number[label="H"]'), 1088)
    expect(words($('.shapes-pop .fd-caption'))).toBe('So large, it needs at least 4 GB of the graphics card’s memory.')
    $('.shapes-pop').close()
  })
})

describe('the wall', () => {
  it('goes by the keys: along the pictures, picking, open, deleted and back', async () => {
    await say('Three cups', { count: 3 })
    const wall = $('.wall')
    const [first, second] = cells()
    studio.at = first.dataset.key
    await key(wall, 'ArrowRight')
    expect(wall.getAttribute('aria-activedescendant')).toBe(second.id)
    await key(wall, ' ')
    await key(wall, 'ArrowRight', { shiftKey: true })
    expect(words($('#wall h2'))).toBe('2 pictures picked')
    expect($$('[aria-selected="true"]')).toHaveLength(2)
    const before = cells().length
    await key(document.body, 'Delete')
    await until(() => expect(cells()).toHaveLength(before - 2))
    await until(() => expect(app.actions[0].title).toBe('Undo: Delete 2 pictures'))
    await key(document.body, 'z', { ctrlKey: true })
    await until(() => expect(cells()).toHaveLength(before))
    await key(document.body, 'a', { ctrlKey: true })
    expect(studio.picked.size).toBe(before)
    await key(document.body, 'Escape')
    expect(studio.picked.size).toBe(0)
    await key(document.body, 's')
    await until(() => expect(words(entry('Starred'))).toBe('Starred1'))
    await key($('.wall'), 'Enter')
    expect($('#app').hasAttribute('data-one')).toBe(true)
    await key(document.body, 'Escape')
    expect($('#app').hasAttribute('data-one')).toBe(false)
  })

  it('has the same behind the pointer: a menu for what is picked, or for the one under it', async () => {
    const [first, second] = cells()
    first.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
    await until(() => expect(world.menus).toHaveLength(1))
    expect(world.menus[0][0].title).toBe('Open')
    for (const el of [first, second]) el.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    await drawn()
    second.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
    await until(() => expect(world.menus).toHaveLength(2))
    expect(world.menus[1].map(({ title }) => title)).toContain('Keep 2 pictures in Shop…')
    // The keys over a picture are those of the one that the pointer is at.
    press('Pick none')
    await drawn()
    first.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    await until(() => expect($('.over').hidden).toBe(false))
    expect($$('.over button').map((el) => el.getAttribute('aria-label'))).toEqual([expect.stringMatching(/star/i), 'Keep in Shop', 'More'])
  })

  it('keeps several at once, all in the same way', async () => {
    for (const el of cells().slice(0, 2)) el.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    await drawn()
    press('Keep in Shop', $('#wall'))
    const pop = $('.several-pop')
    expect(words($('h3', pop))).toBe('Keep 2 pictures in Shop')
    await until(() => expect(button('Keep', pop).disabled).toBe(false))
    expect(words($('.sum', pop))).toMatch(/^2 pictures, [\d.]+ KB$/)
    press(button('Keep', pop))
    await until(() => expect(world.toasts.at(-1)?.title).toBe('2 pictures are in Shop'))
    await until(() => expect(words(entry('Kept in Shop'))).toBe('Kept in Shop2'))
    await key(document.body, 'z', { ctrlKey: true })
    await until(() => expect(world.paths()).toEqual(Object.keys(FILES).sort()))
  })
})

describe('one picture', () => {
  it('has its words, and becomes a file of the project', async () => {
    await say('A harbor at dawn')
    press(cells()[0])
    await drawn()
    expect([words($('#right .said')), $('#one .paper img').alt]).toEqual(['A harbor at dawn', 'A harbor at dawn'])
    await until(() => expect(app.title).toBe('A harbor at dawn'))
    await until(() => expect(app.about.map(({ title }) => title)).toEqual(['A harbor at dawn']))
    const form = $('#right form')
    const name = $('input[aria-label="Name"]', form)
    expect([name.value, name.dataset.size]).toEqual(['harbor-dawn', 'small']) // as high as the fields around it
    await until(() => expect(words($('.sum', form))).toMatch(/^256 × 256, [\d.]+ KB$/))
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await until(() => expect(world.has('public/img/harbor-dawn.webp')).toBe(true))
    await until(() => expect(named('#right .kept b')).toEqual(['harbor-dawn.webp']))
    // From there it goes into a page.
    press('More for harbor-dawn.webp')
    await until(() => expect(world.menus.at(-1)?.map(({ title }) => title)).toEqual(['Copy the path', 'Copy as HTML', 'Copy as Markdown', 'Have a run put it in a page…']))
    world.menus.at(-1).at(-1).run()
    await until(() => expect(world.runs).toEqual([{ goal: expect.stringMatching(/^Put the picture public\/img\/harbor-dawn\.webp into the page where it belongs\n\nIt shows this: A harbor at dawn\n\nGive it /) }]))
    press($('#right .kept .link'))
    await drawn()
    expect([studio.one, words($('#right h2'))]).toEqual(['public/img/harbor-dawn.webp', 'harbor-dawn.webp'])
    await key(document.body, 'Escape')
    await studio.back()
  })

  it('is held against another of the same words', async () => {
    studio.go('made')
    await say('Two boats', { count: 2 })
    press(cells()[0])
    await drawn()
    expect($$('.brother')).toHaveLength(2)
    press('Compare')
    await drawn()
    const line = $('[role="slider"][aria-label="Where the two pictures meet"]')
    expect(line.getAttribute('aria-valuenow')).toBe('50')
    await key(line, 'ArrowRight')
    expect(line.getAttribute('aria-valuenow')).toBe('52')
    expect(words($('.hold'))).toBe('Picture 1Picture 2')
    // Escape lets that go first, then the picture.
    await key(document.body, 'Escape')
    expect([$('[role="slider"][aria-label="Where the two pictures meet"]'), !!studio.one]).toEqual([null, true])
    await key(document.body, 'ArrowRight')
    expect(words($('#one .bar small'))).toBe(`2 of ${studio.items.length}`)
  })

  it('gives its words back to be changed', async () => {
    press('Change the words')
    await drawn()
    expect([studio.one, area().value]).toEqual([null, 'Two boats'])
    expect(document.activeElement).toBe(area())
  })
})

describe('the pictures of the project', () => {
  it('are there by folder with what they weigh, and get lighter', async () => {
    press(entry('Heavy'))
    await until(() => expect(cells().map(option)).toEqual(['hero.png, 2400 × 1200, 900 KB']))
    expect(named('.fact')).toEqual(['2400 × 1200, 900 KB'])
    press(cells()[0])
    await until(() => expect(words($('#right .sum'))).toMatch(/^1600 × 800, [\d.]+ KB in place of 900 KB$/))
    // What it comes to is held against what it is.
    expect(words($('.hold'))).toBe('BeforeAfter')
    world.confirms = false
    press('Replace')
    await until(() => expect(studio.one).toBe('public/img/hero.webp'))
    expect([world.has('public/img/hero.png'), world.asked.title]).toEqual([false, 'It is hero.webp now'])
    expect(world.chats).toEqual([])
    world.confirms = true
    await until(() => expect(app.actions[0].title).toBe('Undo: Make hero.png lighter'))
    world.emit('panel.action', { id: 'undo' })
    await until(() => expect(studio.one).toBe('public/img/hero.png'))
    studio.go('files')
    await until(() => expect(cells()).toHaveLength(3))
  })

  it('may not be all of them, and the page says so', async () => {
    const { list } = world.bridge.files
    const listed = async (does) => {
      world.bridge.files.list = does
      await studio.reload(false)
      await drawn()
    }
    onTestFinished(() => listed(list))
    const said = () => named('#left .fd-caption').filter((text) => text.includes('missing here') || text.includes('can be listed') || text.includes('no pictures yet'))
    studio.go('files')
    expect(said()).toEqual([])
    await listed(async (what) => ({ ...(await list(what)), truncated: true }))
    expect(said()).toEqual(['The project has more pictures than can be listed: these are 3 of them.'])
    await listed(async () => ({ entries: [], truncated: true, late: true }))
    const missing = 'This project takes long to look through: some of its pictures may be missing here.'
    expect(said()).toEqual([missing])
    const nothing = $('#wall fd-empty')
    expect([nothing.getAttribute('heading'), nothing.getAttribute('description')]).toEqual(['No pictures found', missing])
  })

  it('get another name, which keeps the ending when none is written', async () => {
    studio.open('site/logo.png')
    await drawn()
    world.prompts = 'mark'
    press('Rename')
    await until(() => expect(studio.one).toBe('site/mark.png'))
    await studio.back()
    expect(world.has('site/logo.png')).toBe(true)
  })
})

describe('what can draw', () => {
  it('is asked for when nothing can: its own model comes with one key', async () => {
    const [model] = (await world.bridge.models.list()).models
    const stands = async (state, lacks, more = {}) => {
      world.state = state
      painter.lacks = lacks
      await world.emit('models.changed', { models: [{ ...model, state, ...more }] })
      await studio.ask()
      await drawn()
      await drawn()
    }
    await stands('missing', 'The model is not on this computer.')
    expect(words($('.getting p'))).toBe('Pictures are drawn on this computer, by a model that takes 4 to 6 GB of the graphics card’s memory. Nothing you write is sent anywhere.')
    // On a computer with little memory its two halves take turns on the card.
    world.memory = 8
    await studio.model.load()
    await drawn()
    expect(words($('.getting p'))).toContain('by a model that takes 2 to 4 GB of the graphics card’s memory.')
    world.memory = 16
    await studio.model.load()
    expect([drawKey(), button('Bonsai')]).toEqual([undefined, undefined])
    expect(button('Not ready').dataset.tip).toBe('What draws it')
    press('Get the model, 3.9 GB')
    await until(() => expect(world.bridge.models.get).toHaveBeenCalledWith({ model: 'bonsai-image' }))
    await stands('getting', 'It is still on its way.', { have: 1_000_000_000, rate: 25_000_000 })
    expect(words($('.getting p'))).toBe('1 GB of 3.9 GB, 25 MB a second')
    press('Pause')
    await until(() => expect(world.bridge.models.pause).toHaveBeenCalled())
    await stands('failed', 'It did not arrive.', { problem: 'There is no room left on the disk.' })
    expect([words($('.getting p')), button('Try again')]).toEqual([expect.stringContaining('There is no room left on the disk.'), expect.anything()])
    // Where the window has no graphics card, nobody is asked to fetch gigabytes.
    world.gpu = false
    await stands('missing', 'Imagine’s own model cannot run here. The browser found no graphics card.')
    expect([$('.getting'), words($('.say .fd-caption'))]).toEqual([null, 'Imagine’s own model cannot run here. The browser found no graphics card. ComfyUI draws for Imagine too, while it runs on this computer.'])
    world.gpu = true
    await stands('ready', null)
    expect([drawKey(), button('Bonsai'), button('Not ready')]).toEqual([expect.anything(), expect.anything(), undefined])
  })

  it('is picked under its name', async () => {
    press('Bonsai')
    await until(() => expect($$('.by-pop .choice')).toHaveLength(3))
    press($$('.by-pop .choice')[1])
    await drawn()
    expect([studio.draft.engine, $$('.by-pop .choice').map((el) => el.getAttribute('aria-checked'))]).toEqual(['bonsai', ['false', 'true', 'false']])
    press($$('.by-pop .choice')[0])
  })
})

describe('what comes from the app', () => {
  it('opens a file, a picture, or words that something else has', async () => {
    await world.emit('opened', { context: { file: 'public/img/team.jpg' } })
    expect(studio.one).toBe('public/img/team.jpg')
    const { ref } = studio.library.pictures[0]
    await world.emit('opened', { context: { picture: ref } })
    expect(studio.one).toBe(ref)
    await world.emit('opened', { context: { words: 'A cat on a roof' } })
    await drawn()
    expect([studio.one, area().value]).toEqual([null, 'A cat on a roof'])
    await until(() => expect(app.commands.map(({ title }) => title)).toEqual(['New picture', 'Pictures of the project', 'Make heavy pictures lighter']))
    await world.emit('command.run', { id: 'heavy' })
    expect(studio.called).toBe('Heavy')
  })

  it('is told what the AI’s tools take for “this one”', async () => {
    studio.open('public/img/team.jpg')
    await until(async () => expect((await world.bridge.store.get({ key: 'picked', scope: 'global' })).value).toEqual({ open: 'public/img/team.jpg', picked: [] }))
  })

  it('keeps how the page was left', async () => {
    studio.go('made')
    await type(area(), 'Half a sentence')
    await until(() => expect(app.state?.draft.words).toBe('Half a sentence'))
    expect(app.state).toMatchObject({ left: 260 })
  })

  it('works without a project, and with another one', async () => {
    world.project = null
    await world.emit('project.changed', null)
    await until(() => expect(named('#left .entry').map((one) => one.replace(/\d+$/, ''))).toEqual(['Made here', 'Starred']))
    await until(() => expect(cells().length).toBeGreaterThan(0))
    press(cells()[0])
    await drawn()
    expect($('#right form')).toBeNull()
    world.project = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
    await world.emit('project.changed', world.project)
    await until(() => expect(entry('All pictures')).toBeDefined())
  })

  it('finds the pictures of a project whose folder was away once that is back, and goes on through its next absence', async () => {
    const there = { id: 'garden', name: 'Garden', root: '/home/ada/garden' }
    const away = { ...there, missing: true }
    await world.emit('project.changed', away)
    expect(studio.files).toBeNull()
    await world.emit('project.changed', there)
    expect(studio.files?.files.map(({ path }) => path)).toContain('site/logo.png')
    const { files } = studio
    await world.emit('project.changed', away)
    await world.emit('project.changed', there)
    expect(studio.files).toBe(files)
  })

  it('takes a project whose folder is gone for one that keeps no look', async () => {
    const attic = { id: 'attic', name: 'Attic', root: '/home/ada/attic' }
    const goes = async (project) => {
      world.project = project
      await world.emit('project.changed', project)
      await drawn()
    }
    const said = world.toasts.length
    await goes({ ...attic, missing: true })
    await world.emit('store.changed', { key: 'looks' })
    press($$('.pill')[0])
    await drawn()
    expect($$('.looks-pop [role="radio"]').length).toBeGreaterThan(10)
    expect($('.looks-pop fd-switch')).toBeNull() // "In all of Attic"
    await goes(attic)
    await until(() => expect($('.looks-pop fd-switch')).not.toBeNull())
    expect(world.toasts.slice(said)).toEqual([])
  })

  it('leaves everything as it is while the app is started to look only', async () => {
    studio.go('made')
    studio.locked = true
    studio.draw()
    await until(() => expect(drawKey().disabled).toBe(true))
    await until(() => expect(app.actions.map(({ disabled }) => disabled)).toEqual([true, true, true]))
    const before = cells().length
    studio.at = cells()[0].dataset.key
    await key(document.body, 'Delete')
    await until(() => expect(world.toasts.at(-1)?.description).toBe('The app is started to look only, so nothing can be changed.'))
    expect([cells().length, unseen.library.pictures.length]).toEqual([before, before])
  })
})
