// What the parts of Imagine's page share: the pictures there are, what is open and picked, drawing, taking back, and the
// files that pictures become. The page itself is in imagine-page.test.js.
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { headOf } from '../../../extensions/imagine/pictures/head.js'
import { shapeById } from '../../../extensions/imagine/pictures/shapes.js'
import { keep, lighten, tagOf } from '../../../extensions/imagine/view/files.js'
import { Making } from '../../../extensions/imagine/view/making.js'
import { pictureMenu, placedMenu } from '../../../extensions/imagine/view/menu.js'
import { Looks } from '../../../extensions/imagine/looks/looks.js'
import { Studio } from '../../../extensions/imagine/view/studio.js'
import { drawing, imagineWorld, later, Painter, until, written } from './imagine-world.js'

const png = (width, height, weight) => written('image/png', { width, height, weight })
const FILES = {
  'public/img/hero.png': png(2400, 1200, 900_000),
  'public/img/team.jpg': written('image/jpeg', { width: 800, height: 600, weight: 90_000 }),
  'public/img/small.webp': written('image/webp', { width: 100, height: 100, weight: 700 }),
  'site/logo.png': png(64, 64, 2000),
}

let world, painter, studio, unseen
beforeEach(async () => {
  drawing()
  world = imagineWorld(FILES)
  painter = new Painter()
  unseen = world.unseen([painter])
  studio = new Studio(world.bridge)
  world.bridge.on('files.changed', ({ folder }) => studio.reload(folder === '~own'))
  await studio.load()
  await studio.start(world.project)
})

// drawn has something drawn, and answers what the pictures are called.
async function drawn(words = 'A red kettle', count = 1) {
  Object.assign(studio.draft, { words, count, seed: 7, width: 256, height: 128 })
  const id = await studio.order()
  await until(() => expect(studio.items.filter(({ drawing }) => drawing?.id === id)).toHaveLength(count))
  await until(() => expect(studio.orders).toEqual([]))
  return Array.from({ length: count }, (_, i) => `${id}-${i + 1}`)
}
const keys = () => studio.items.map(({ key }) => key)
const making = (items, how) => new Making(studio, items, { how, changed: () => {} })
const said = () => world.toasts.map(({ title, description }) => [title, description].filter(Boolean).join(': '))

describe('the page’s state', () => {
  it('has asked whether ComfyUI runs, since only then the app says when that changes', () => {
    expect(world.looks).toEqual(['comfyui'])
  })

  it('says that it is another window that cannot draw, where this one could', async () => {
    painter.lacks = 'Imagine’s own model cannot run here. The browser found no graphics card.'
    await studio.ask()
    expect(studio.stands.bonsai).toMatch(/found no graphics card\. That is so in the window of the app that was opened first/)
    world.gpu = false
    await studio.ask()
    expect(studio.stands.bonsai).toBe(painter.lacks)
  })

  it('has what was made, and leaves out of the wall what is still being drawn', async () => {
    let go
    painter.hold = (_words, step) => painter.asked.length === 2 && step === 1 && new Promise((done) => (go = done))
    Object.assign(studio.draft, { words: 'A red kettle', count: 2, seed: 7 })
    const id = await studio.order()
    await until(() => expect(studio.library.drawings[0]?.pictures).toHaveLength(1))
    await until(() => expect(studio.becoming.get(id)).toMatchObject({ n: 2, step: 1 }))
    expect([studio.orders[0].n, keys()]).toEqual([2, []])
    go()
    await until(() => expect(keys()).toEqual([`${id}-1`, `${id}-2`]))
    expect(studio.becoming.size).toBe(0)
    expect(studio.takes).toBeGreaterThan(0)
  })

  it('has a picture on the wall as soon as its drawing ends, before the app says that there is a new file', async () => {
    const shown = []
    Object.assign(studio, { reload: async () => {}, draw: () => shown.push(studio.orders.length + keys().length) })
    const [kettle] = await drawn()
    expect(keys()).toEqual([kettle])
    expect(shown.slice(shown.indexOf(1))).not.toContain(0)
  })

  it('goes where one says, and looks for words there', async () => {
    const [cup] = await drawn('A blue cup')
    const [kettle] = await drawn('A red kettle')
    expect(keys()).toEqual([kettle, cup])
    studio.find = 'CUP blue'
    expect(keys()).toEqual([cup])
    await studio.star([studio.item(cup)])
    studio.go('starred')
    await until(() => expect(keys()).toEqual([cup]))
    studio.go('files')
    expect([studio.called, keys()]).toEqual(['All pictures', ['site/logo.png', 'public/img/small.webp', 'public/img/team.jpg', 'public/img/hero.png']])
    studio.sort = 'name'
    expect(keys()[0]).toBe('public/img/hero.png')
    studio.go('files', { folder: 'site' })
    expect([studio.called, keys()]).toEqual(['site', ['site/logo.png']])
    studio.go('files', { heavy: true })
    expect([studio.called, studio.sort, keys()]).toEqual(['Heavy', 'heavy', ['public/img/hero.png']])
  })

  it('opens a picture where it is, and goes on from it', async () => {
    const [one, two, three] = await drawn('A red kettle', 3)
    studio.open(two)
    studio.step(1)
    studio.step(1)
    expect(studio.one).toBe(three)
    studio.open('public/img/team.jpg')
    expect([studio.place, studio.one]).toEqual(['files', 'public/img/team.jpg'])
    studio.open('gone.png')
    expect(studio.one).toBe('public/img/team.jpg')
    studio.open(one)
    expect(studio.place).toBe('made')
    // With what is open deleted, the next one shows, or the one before it.
    await studio.remove([studio.item(one)])
    expect(studio.one).toBe(two)
    studio.open(three)
    await studio.remove([studio.item(three)])
    expect(studio.one).toBe(two)
    await studio.remove([studio.item(two)])
    expect(studio.one).toBeNull()
  })

  it('picks one, several, or all between two', async () => {
    const all = await drawn('A red kettle', 4)
    studio.pick(all[0])
    studio.pick(all[2], 'to')
    expect([...studio.picked]).toEqual(all.slice(0, 3))
    studio.pick(all[1], 'toggle')
    expect(studio.chosen.map(({ key }) => key)).toEqual([all[0], all[2]])
    studio.pick(all[3])
    expect([...studio.picked]).toEqual([all[3]])
    studio.picked.clear()
    studio.open(all[1])
    expect(studio.chosen.map(({ key }) => key)).toEqual([all[1]])
  })

  it('does not take a person elsewhere for an answer that came late', async () => {
    const { load } = Object.getPrototypeOf(studio.files)
    let go
    vi.spyOn(Object.getPrototypeOf(studio.files), 'load').mockImplementationOnce(async function () {
      await new Promise((done) => (go = done))
      return load.call(this)
    })
    const first = studio.start({ id: 'other', name: 'Other', root: '/home/ada/other' })
    await studio.start(null)
    go()
    await first
    expect([studio.project, studio.files]).toEqual([null, null])
  })

  it('draws with whichever can, or with the one that was picked and nothing else', () => {
    studio.stands = { comfyui: 'It does not run.', bonsai: null }
    expect(studio.engine).toBe('bonsai')
    studio.draft.engine = 'comfyui'
    expect(studio.engine).toBeNull()
    studio.stands = { comfyui: null, bonsai: null }
    studio.draft.engine = null
    expect(studio.engine).toBe('comfyui')
  })
})

describe('what was noted of the pictures', () => {
  const others = () => keys().filter((key) => FILES[key])

  it('may end in the middle: the page works, says so, and the note stays beside the next one', async () => {
    await drawn()
    const half = world.own.text('library.json').slice(0, 90)
    world.own.put('library.json', half)
    await studio.load()
    expect(keys()).toEqual(others())
    expect(said()).toEqual(['Not all of your pictures show here: What Imagine noted about them does not read any more. Their files are there still, and so is the note.'])
    const [next] = await drawn('A blue cup')
    expect(keys()).toEqual([next, ...others()])
    const aside = world.own.paths().find((path) => /^library-\d+\.json$/.test(path))
    expect(world.own.text(aside)).toBe(half)
    await studio.load()
    expect(said()).toHaveLength(1)
  })

  it('may have something else among them, and the looks too', async () => {
    const [one] = await drawn()
    const { drawings } = JSON.parse(world.own.text('library.json'))
    world.own.put('library.json', JSON.stringify({ drawings: [null, { id: 5 }, { id: 'k3f9', pictures: 'none' }, ...drawings], gone: { a: 1 }, pace: null }))
    await world.bridge.store.set({ key: 'looks', scope: 'global', value: [null, { id: 5 }, { id: 'own-1', title: 'Ink', words: 'Ink on paper' }] })
    await studio.load()
    await studio.start(world.project)
    expect(keys()).toEqual([one, ...others()])
    expect(studio.looks.own.map(({ title }) => title)).toEqual(['Ink'])
    expect(studio.looks.find('nobody')).toBeNull()
  })
})

describe('the looks of one’s own', () => {
  const titles = async () => (await world.bridge.store.get({ key: 'looks', scope: 'global' })).value.map(({ title }) => title)

  it('are all kept when two windows change them', async () => {
    const other = new Looks(world.bridge)
    await Promise.all([other.load(), studio.looks.load()])
    const paper = await studio.looks.save({ title: 'Shop paper', words: 'Matte paper' })
    await Promise.all([other.save({ title: 'Fog', words: 'Soft fog' }), studio.looks.save({ title: 'Clay board', words: 'Clay on board' })])
    expect((await titles()).toSorted()).toEqual(['Clay board', 'Fog', 'Shop paper'])
    await other.remove(paper.id)
    await studio.looks.save({ title: 'fog', words: 'Thick fog' })
    expect((await titles()).toSorted()).toEqual(['Clay board', 'fog'])
    expect(studio.looks.own).toHaveLength(2)
  })

  it('stay one when they get another name', async () => {
    const { looks } = studio
    const [paper, fog] = [await looks.save({ title: 'Shop paper', words: 'Matte paper' }), await looks.save({ title: 'Fog', words: 'Soft fog' })]
    expect(await looks.save({ ...paper, title: 'Shop card' })).toEqual({ id: paper.id, title: 'Shop card', words: 'Matte paper' })
    expect(await titles()).toEqual(['Fog', 'Shop card'])
    await expect(looks.save({ ...fog, title: 'shop card' })).rejects.toThrow('Shop card is another look of yours. Give this one a name of its own.')
    expect(await titles()).toEqual(['Fog', 'Shop card'])
  })
})

describe('drawing', () => {
  it('has the words, the look and the project with it, and the same again from other seeds', async () => {
    Object.assign(studio.draft, { look: 'line' })
    const [ref] = await drawn('A red kettle.')
    expect(painter.asked[0]).toEqual({ words: 'A red kettle. Fine black ink line drawing on white paper, no shading', width: 256, height: 128, seed: 7 })
    const item = studio.item(ref)
    expect(item.drawing).toMatchObject({ words: 'A red kettle.', look: 'Ink line', by: 'You', project: { id: 'shop', name: 'Shop' } })
    await studio.again(item, 2)
    await until(() => expect(studio.items).toHaveLength(3))
    expect(painter.asked[1]).toMatchObject({ words: painter.asked[0].words, width: 256, height: 128 })
    expect(painter.asked[1].seed).not.toBe(7)
    // Its words come back to be changed, with its seed only when that is asked for.
    studio.use(item)
    expect(studio.draft).toMatchObject({ words: 'A red kettle.', look: 'line', shape: null, width: 256, height: 128, seed: null })
    studio.use(item, { same: true })
    expect(studio.draft.seed).toBe(7)
  })

  it('says why nothing came of it', async () => {
    painter.wrong = 'The graphics card went away.'
    Object.assign(studio.draft, { words: 'A red kettle' })
    await studio.order()
    await until(() => expect(said()).toEqual(['“A red kettle” was not drawn: The graphics card went away.']))
    expect(world.toasts[0].lamp).toBe('red')
  })

  it('goes on when the window that drew was closed, and says which drawing ended with it', async () => {
    painter.hold = () => new Promise(() => {})
    Object.assign(studio.draft, { words: 'A red kettle' })
    const id = await studio.order()
    await until(() => expect(studio.orders[0]?.stage).toBe('draws'))
    const closes = (next) => {
      unseen.close()
      unseen = world.unseen([next])
    }
    // Another window runs the unseen page from now on.
    const next = new Painter()
    next.hold = painter.hold
    closes(next)
    await until(() => expect(next.asked).toHaveLength(1))
    await until(() => expect(studio.orders.map(({ stage }) => stage)).toEqual(['draws']))
    expect(said()).toEqual([])
    // What an AI asked for ends with its call.
    unseen.room.order({ words: 'A blue cup', sent: 'A blue cup', width: 256, height: 128, count: 1, seed: 7, engine: null, by: 'Claude' })
    await until(() => expect(studio.orders).toHaveLength(2))
    closes(new Painter())
    await until(() => expect(said()).toEqual(['The drawing ended early: The window that drew it was closed.']))
    await until(() => expect(keys()).toEqual([`${id}-1`]))
    expect(studio.orders).toEqual([])
  })

  it('says so too where a set that a person ordered could not be noted, and not of one that was done', async () => {
    const { files } = world.own.bridge
    const { write } = files
    files.write = async (what) => {
      if (what.path === 'wanted.json') throw new Error('There is no room left.')
      return write(what)
    }
    painter.hold = () => painter.asked.length > 1 && new Promise(() => {})
    Object.assign(studio.draft, { words: 'A red kettle', count: 2 })
    await studio.order()
    await until(() => expect(studio.orders[0]?.refs).toHaveLength(1))
    unseen.close()
    unseen = world.unseen([new Painter()])
    await until(() => expect(said()).toEqual(['The drawing ended early: The window that drew it was closed.']))
    // The word that it is done was lost with the window.
    const done = studio.library.drawings[0]
    studio.orders = [{ id: done.id, words: done.words, count: 1, n: 1, stage: 'ends', by: 'You', refs: [] }]
    unseen.close()
    unseen = world.unseen([new Painter()])
    await until(() => expect(studio.orders).toEqual([]))
    await later()
    expect(said()).toHaveLength(1)
  })

  it('is refused while the app is started to look only', async () => {
    studio.locked = true
    Object.assign(studio.draft, { words: 'A red kettle' })
    await expect(studio.order()).rejects.toThrow('The app is started to look only, so nothing can be changed.')
    await studio.remove([studio.item('site/logo.png')])
    expect(world.has('site/logo.png')).toBe(true)
  })
})

describe('taking back', () => {
  it('goes through the project and what was made, the latest first', async () => {
    const [ref] = await drawn()
    expect(studio.canBack).toEqual({ undo: null, redo: null })
    await studio.remove([studio.item('site/logo.png')])
    await later()
    await studio.remove([studio.item(ref)])
    await until(() => expect(studio.canBack.undo).toEqual({ title: 'Delete a picture', own: true }))
    await studio.back()
    expect(keys()).toEqual([ref])
    expect(studio.canBack.undo).toEqual({ title: 'Delete logo.png' })
    await studio.back()
    expect(world.has('site/logo.png')).toBe(true)
    expect(studio.canBack).toEqual({ undo: null, redo: { title: 'Delete logo.png' } })
    await studio.back(false)
    expect(world.has('site/logo.png')).toBe(false)
  })

  it('takes each press of the keys in its turn, also those that come before the last is done', async () => {
    void studio.remove([studio.item('site/logo.png')])
    void studio.back()
    await studio.back(false)
    expect(world.has('site/logo.png')).toBe(false)
    expect(studio.canBack).toEqual({ undo: { title: 'Delete logo.png' }, redo: null })
    // A picture is deleted once, however often the key was pressed.
    const [hero, team] = ['public/img/hero.png', 'public/img/team.jpg'].map((path) => studio.item(path))
    void studio.remove([hero])
    await studio.remove([hero, team])
    expect([hero, team].map(({ key }) => world.has(key))).toEqual([false, false])
    expect(said()).not.toContainEqual(expect.stringMatching(/That did not work/))
    await studio.back()
    expect([hero, team].map(({ key }) => world.has(key))).toEqual([false, true])
  })

  it('shows the picture that was open also when its file has another ending again', async () => {
    studio.open('public/img/hero.png')
    await studio.files.measure()
    const { start_run } = world.bridge.ui
    onTestFinished(() => (world.bridge.ui.start_run = start_run))
    let shown
    world.bridge.ui.start_run = async () => void (shown = studio.one)
    await lighten(studio, making([studio.item('public/img/hero.png')], { width: 1600 }), { replace: true })
    expect(shown).toBe('public/img/hero.webp') // while the question stands, and an undo right after it finds what is open
    await studio.back()
    expect(studio.one).toBe('public/img/hero.png')
  })

  it('shows it also where a look from before that comes in after it', async () => {
    studio.open('public/img/hero.png')
    await lighten(studio, making([studio.item('public/img/hero.png')], { width: 1600 }), { replace: true })
    const { files } = studio.files.bridge
    const { list } = files
    onTestFinished(() => void Object.assign(files, { list }))
    let answers
    files.list = async (all) => {
      files.list = list
      const found = await list(all)
      await new Promise((done) => (answers = done))
      return found
    }
    const looked = world.emit('files.changed', { folder: '.', paths: ['public/img/hero.webp'] })
    await studio.back()
    expect(studio.one).toBe('public/img/hero.png')
    answers()
    await looked
    expect(studio.one).toBe('public/img/hero.png')
  })
})

describe('files for the project', () => {
  it('are what they were while one chose, and the library knows where they are', async () => {
    const refs = await drawn('A red kettle', 2)
    const one = making(refs.map((ref) => studio.item(ref)), { kind: 'jpg', shape: 'square', quality: 0.6 })
    await one.ended()
    const { after, there } = one.sum
    expect(there).toBe(true)
    const paths = await keep(studio, one)
    expect(paths).toEqual(['public/img/red-kettle.jpg', 'public/img/red-kettle-2.jpg'])
    const files = await Promise.all(paths.map(async (path) => (await world.bridge.files.read({ folder: '.', path })).data))
    expect(files.reduce((sum, { length }) => sum + length, 0)).toBe(after)
    expect(headOf(files[0])).toMatchObject({ kind: 'jpg', width: 128, height: 128 })
    expect(studio.item(refs[1]).picture.kept).toEqual([{ project: 'shop', path: 'public/img/red-kettle-2.jpg' }])
    expect(said()).toEqual(['2 pictures are in Shop: public/img'])
    // It is one step.
    await studio.back()
    expect(paths.map(world.has)).toEqual([false, false])
  })

  it('get the name that was written, wherever it ends', async () => {
    const [ref] = await drawn()
    const one = making([studio.item(ref)], {})
    await studio.files.puts('site/pictures')
    expect(await keep(studio, one, { names: ['../kettle.png'] })).toEqual(['site/pictures/kettle.webp'])
    expect(await keep(studio, one, { names: ['kettle'] })).toEqual(['site/pictures/kettle-2.webp'])
    // The second of two quick presses is before the next look at the project.
    const twice = await Promise.all([keep(studio, one, { names: ['pot'] }), keep(studio, one, { names: ['pot'] })])
    expect(twice).toEqual([['site/pictures/pot.webp'], ['site/pictures/pot-2.webp']])
    expect(studio.files.steps.list.slice(-2).map(({ title }) => title)).toEqual(['Keep pot.webp', 'Keep pot-2.webp'])
    expect(tagOf({ path: 'site/kettle.webp', width: 256, height: 128, alt: 'A "red" kettle & cup' })).toBe('<img src="site/kettle.webp" width="256" height="128" alt="A &quot;red&quot; kettle &amp; cup">')
  })

  it('stand in the place of heavy ones, and a run is offered that changes the pages which name them', async () => {
    await studio.files.measure()
    const items = ['public/img/hero.png', 'public/img/team.jpg', 'public/img/small.webp'].map((path) => studio.item(path))
    const paths = await lighten(studio, making(items, { width: 1600, quality: 0.8 }), { replace: true })
    // The small one would gain nothing, so it stays.
    expect(paths).toEqual(['public/img/hero.webp', 'public/img/team.webp'])
    expect([world.has('public/img/hero.png'), world.has('public/img/small.webp')]).toEqual([false, true])
    expect(world.asked).toMatchObject({ title: 'They have new names', confirm: 'Start a run' })
    expect(world.runs).toEqual([{ goal: 'Change every place that names a picture by its old name\n\nThese were made lighter and have a new ending:\n- public/img/hero.png is public/img/hero.webp now\n- public/img/team.jpg is public/img/team.webp now' }])
    expect(said()[0]).toMatch(/^\d+ KB less to load: 2 pictures are lighter now\.$/)
  })

  it('stand beside the old ones when that is wanted, and nobody is asked anything', async () => {
    await studio.files.measure()
    expect(await lighten(studio, making([studio.item('public/img/hero.png')], { width: 1600 }), { replace: false })).toEqual(['public/img/hero-1600.webp'])
    expect(world.has('public/img/hero.png')).toBe(true)
    expect([world.asked, world.chats]).toEqual([undefined, []])
    await expect(lighten(studio, making([studio.item('public/img/small.webp')], { kind: 'png' }), { replace: true })).rejects.toThrow('None of them would get lighter this way.')
  })

  it('are none at all when one of several cannot be written', async () => {
    const refs = await drawn('A red kettle', 2)
    const { put } = world.bridge.files
    world.bridge.files.put = async (what) => {
      if (what.path.endsWith('-2.webp')) throw new Error('There is no room left.')
      return put(what)
    }
    await expect(keep(studio, making(refs.map((ref) => studio.item(ref)), {}))).rejects.toThrow('There is no room left.')
    expect(world.paths()).toEqual(Object.keys(FILES).sort())
  })
})

describe('making a file', () => {
  it('begins again when something else is wanted, and shows what came last', async () => {
    await studio.files.measure()
    const item = studio.item('public/img/hero.png')
    const one = making([item], { quality: 0.8 })
    await one.ended()
    const [first] = [...one.done.values()]
    expect([first.width, first.height]).toEqual([2400, 1200])
    one.set({ width: 1200 })
    one.set({ width: 600 })
    expect(one.sum.there).toBe(false)
    const [{ width, file }] = await one.ended()
    expect(width).toBe(600)
    expect(file.size).toBeLessThan(first.file.size)
    one.set({ shape: 'square' })
    expect(one.box(item)).toEqual({ x: 600, y: 0, width: 1200, height: 1200 })
    expect(shapeById('square').width).toBe(1024)
    one.close()
    expect(one.done.size).toBe(0)
  })

  it('says what is wrong with a picture that does not read', async () => {
    world.put('public/img/broken.png', Uint8Array.from([1, 2, 3]))
    await studio.reload(false)
    const one = making([studio.item('public/img/broken.png')], {})
    await expect(one.ended()).rejects.toThrow('The source image could not be decoded.')
    expect(one.sum).toMatchObject({ there: false, wrong: 'The source image could not be decoded.' })
  })
})

describe('the menus', () => {
  const titles = (entries) => entries.filter(Boolean).map(({ title }) => title)

  it('offer what fits the picture', async () => {
    const [one, two] = await drawn('A red kettle', 2)
    expect(titles(pictureMenu(studio, [studio.item(one)], {}))).toEqual(['Open', 'Star', 'Keep in Shop…', 'Change the words', 'Same words again', 'Same words, four more', 'Copy the picture', 'Copy the words', 'Save on this computer', 'Delete'])
    expect(titles(pictureMenu(studio, [studio.item(one), studio.item(two)], {}))).toEqual(['Star', 'Keep 2 pictures in Shop…', 'Delete 2 pictures'])
    expect(titles(pictureMenu(studio, [studio.item('site/logo.png')], {}))).toEqual(['Open', 'Make lighter…', 'Use it in a page', 'Copy the picture', 'Delete'])
    studio.locked = true
    expect(pictureMenu(studio, [studio.item(one)], {}).filter((entry) => entry && !entry.disabled).map(({ title }) => title)).toEqual(['Open', 'Copy the picture', 'Copy the words', 'Save on this computer'])
  })

  it('copy a file as a page names it', async () => {
    await studio.files.measure()
    for (const entry of placedMenu(studio, 'public/img/hero.png', studio.item('public/img/hero.png')).filter(Boolean)) await entry.run()
    expect(world.copied).toEqual(['public/img/hero.png', '<img src="public/img/hero.png" width="2400" height="1200" alt="">', '![](public/img/hero.png)'])
    // Only a run can change the page.
    expect(world.runs).toEqual([{ goal: 'Put the picture public/img/hero.png into the page where it belongs\n\nGive it its width and height (2400 × 1200), so that nothing jumps while it loads, and words for those who cannot see it.' }])
  })
})
