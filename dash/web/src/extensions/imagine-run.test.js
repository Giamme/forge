// What Imagine shows of a run: the pictures it changed, as git has them, and what a person can do with each on the page.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import { Changed, picturesOf } from '../../../extensions/imagine/pictures/run.js'
import { gitProject } from './git-project.js'
import { drawing, imagineWorld, Painter, until, written } from './imagine-world.js'
import { $, $$, button, drawn, press, stage, words } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

const picture = (kind, width, height, weight) => Buffer.from(written(`image/${kind}`, { width, height, weight }))
const LARGE = 'version https://git-lfs.github.com/spec/v1\noid sha256:4665a5ea423c2713d436b5ee50593a9640e0018c1550b5a0002f74190d6caea8\nsize 88000000\n'
const BEFORE = {
  'readme.md': 'The shop.\n',
  'public/hero.png': picture('png', 2400, 1200, 900_000),
  'public/team.jpg': picture('jpeg', 800, 600, 90_000),
  'public/Café card.png': picture('png', 400, 400, 30_000),
  'public/old.png': picture('png', 640, 480, 8_000),
  'site/logo.PNG': picture('png', 64, 64, 2_000),
}
const AFTER = {
  'readme.md': 'The shop, with other pictures.\n',
  'public/hero.png': null,
  'public/hero.webp': picture('webp', 1600, 800, 120_000),
  'public/team.jpg': picture('jpeg', 800, 600, 40_000),
  'public/Café card.png': null,
  'public/cards/Café card.png': BEFORE['public/Café card.png'],
  'public/old.png': null,
  'site/logo.PNG': picture('png', 128, 64, 3_000),
  'public/boat.webp': picture('webp', 1024, 768, 20_050),
}
const ODD = { 'odd/broken.png': 'This is no picture.\n', 'odd/film.png': LARGE, 'odd/huge.png': Buffer.alloc(16 * 1024 * 1024 + 1) }

let project
let base
let detail // what the app says of the run
const runs = { get: async () => ({ run: detail }), follow: vi.fn(async () => ({})) }
beforeAll(() => {
  project = gitProject()
  base = project.commit(BEFORE)
  project.git('checkout', '-q', '-b', 'forge/r1-integration')
  project.commit(AFTER)
  project.git('checkout', '-q', '-b', 'forge/r1/odd')
  project.commit(ODD)
  project.git('checkout', '-q', 'main')
})
afterAll(() => project.remove())
beforeEach(() => {
  detail = { run_id: 'r1', goal: 'Lighter pictures', integration: { base } }
})
const brief = (list) => list.map(({ how, path, was }) => [how, path, ...(was && was !== path ? [was] : [])])
const ALL = [
  ['changed', 'public/hero.webp', 'public/hero.png'],
  ['changed', 'public/team.jpg'],
  ['changed', 'site/logo.PNG'],
  ['new', 'public/boat.webp'],
  ['moved', 'public/cards/Café card.png', 'public/Café card.png'],
  ['gone', 'public/old.png'],
]

describe('the pictures that a run changed', () => {
  // looked counts what is read of git.
  const looked = () => {
    const act = project.actOf('imagine')
    const read = []
    return { read, bridge: { runs, act: (name, fields, how) => (name === 'picture' && read.push(fields.at.split(':')[1]), act(name, fields, how)) } }
  }
  beforeAll(drawing)

  it('are those that git finds others on its branch, and one that got another ending is the same picture', async () => {
    const { bridge } = looked()
    const { goal, list } = await picturesOf(bridge, { run: 'k1' })
    expect([goal, brief(list).length]).toEqual(['Lighter pictures', ALL.length])
    const changed = new Changed(bridge, { run: 'k1' })
    await changed.load()
    expect(brief(changed.list)).toEqual(ALL)
    expect(['public/hero.png', 'public/hero.webp', 'readme.md'].map((path) => changed.find(path)?.path)).toEqual(['public/hero.webp', 'public/hero.webp', undefined])
  })

  it('weigh what git says, and are read each once, small', async () => {
    const { bridge, read } = looked()
    const came = vi.fn()
    const changed = new Changed(bridge, { run: 'k1' }, { came, most: { width: 480, height: 192 } })
    await changed.load()
    const [hero, team, , boat, card, old] = changed.list
    expect([hero, boat, old].map((one) => ['before', 'after'].map((side) => changed.weight(one, side)))).toEqual([
      [BEFORE['public/hero.png'].length, AFTER['public/hero.webp'].length],
      [null, AFTER['public/boat.webp'].length],
      [BEFORE['public/old.png'].length, null],
    ])
    expect(read).toEqual([])
    await Promise.all([changed.look([hero, team]), changed.look([team, card, old])])
    await changed.look(changed.list.slice(0, 2))
    expect(read.toSorted()).toEqual(['public/Café card.png', 'public/hero.png', 'public/hero.webp', 'public/old.png', 'public/team.jpg', 'public/team.jpg'])
    expect([hero.before, hero.after]).toEqual([{ small: expect.stringMatching(/^blob:/), width: 2400, height: 1200 }, { small: expect.stringMatching(/^blob:/), width: 1600, height: 800 }])
    expect([card.after === card.before, old.after, boat.read]).toEqual([true, null, undefined])
    expect(came).toHaveBeenCalledTimes(4)
    // Large, each is the file itself, once it was read.
    expect(changed.address(hero, 'after')).toBeNull()
    await until(() => expect(changed.address(hero, 'after')).toMatch(/^blob:/))
    expect(changed.address(hero, 'after')).not.toBe(hero.after.small)
  })

  it('say why there is nothing to see of one', async () => {
    const { bridge, read } = looked()
    const changed = new Changed(bridge, { run: 'k1', task: 'odd' })
    await changed.load()
    const some = changed.list.filter(({ path }) => path.startsWith('odd/'))
    await changed.look(some)
    expect(some.map(({ path, after }) => [path, after.wrong])).toEqual([
      ['odd/broken.png', 'This does not read as a picture.'],
      ['odd/film.png', 'Git LFS keeps it, outside of the repository.'],
      ['odd/huge.png', 'It is over 16 MB, too heavy to read here.'],
    ])
    expect(some.map((one) => changed.weight(one, 'after')).slice(1)).toEqual([88_000_000, 16 * 1024 * 1024 + 1])
    expect(read).not.toContain('odd/huge.png')
    expect([changed.address(some[0], 'before'), changed.address(some[2], 'after')]).toEqual([null, null])
  })

  it('stay as they were seen while the run goes on, until they are read anew', async () => {
    const { bridge, read } = looked()
    const changed = new Changed(bridge, { run: 'k1', task: 'later' })
    project.git('branch', '-q', 'forge/r1/later', base)
    project.git('checkout', '-q', 'forge/r1/later')
    project.commit({ 'public/lamp.png': picture('png', 300, 200, 5_000) })
    await changed.load()
    const lamp = () => changed.find('public/lamp.png')
    await changed.look([lamp()])
    const [first, seen] = [lamp(), lamp().after]
    await changed.load()
    expect(lamp()).toBe(first)
    project.commit({ 'public/lamp.png': picture('png', 600, 400, 9_000) })
    project.git('checkout', '-q', 'main')
    read.length = 0
    await changed.load()
    expect([lamp() === first, lamp().after, !!lamp().read]).toEqual([false, seen, false])
    await changed.look([lamp()])
    expect([lamp().after.width, read]).toEqual([600, ['public/lamp.png']])
    changed.close()
    expect(changed.find('public/lamp.png')).toBeNull()
  })

  it('are read no further, and leave nothing in the memory, once nobody looks at them', async () => {
    const [lent, back] = [vi.spyOn(URL, 'createObjectURL'), vi.spyOn(URL, 'revokeObjectURL')]
    const { bridge, read } = looked()
    const changed = new Changed(bridge, { run: 'k1', task: 'odd' })
    await changed.load()
    const { list } = changed
    const brings = vi.spyOn(changed, 'bring')
    const all = changed.look(list)
    changed.address(list[0], 'after')
    changed.close()
    await Promise.all([all, brings.mock.results[0].value])
    expect([list.at(-1).path, read.includes('public/old.png')]).toEqual(['public/old.png', false])
    expect(back.mock.calls.flat().toSorted()).toEqual(lent.mock.results.map(({ value }) => value).toSorted())
    expect(lent).toHaveBeenCalled()
    lent.mockRestore()
    back.mockRestore()
  })
})

describe('on the page', () => {
  let world, studio
  const app = {} // what the page told the app
  const cells = () => $$('#wall [role="option"]')
  const entry = (title) => $$('#left .entry').find((el) => words(el).startsWith(title))
  const shown = () => $$('#one .world img').map((img) => img.className || 'plain')
  const looksUp = (does) => world.emit('opened', { context: { run: 'k1', ...does } })
  const facts = () => $$('#right .was tbody tr').map((row) => [...row.children].map(words))

  beforeAll(async () => {
    drawing()
    stage('imagine', readFileSync('../extensions/imagine/index.html', 'utf8'))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    // All that is on the page is near enough to be seen.
    vi.stubGlobal('IntersectionObserver', class {
      constructor(does) {
        this.does = does
      }
      observe = (target) => setTimeout(() => this.does([{ target, isIntersecting: true }]))
      unobserve() {}
    })
    vi.stubGlobal('requestAnimationFrame', (does) => setTimeout(does))
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
    Object.defineProperties(HTMLElement.prototype, {
      clientWidth: { get: () => 900 },
      offsetWidth: { get: () => 100 },
      offsetParent: { get() { return this.parentElement } },
    })
    Element.prototype.scrollTo = () => {}
    world = imagineWorld(Object.fromEntries(Object.entries(BEFORE).map(([path, file]) => [path, typeof file === 'string' ? file : new Uint8Array(file)])))
    const { bridge } = world
    kit.forge = Object.assign(bridge, {
      hello: Promise.resolve({ read_only: false, context: null }),
      state: { get: async () => ({ state: null }), set: async () => {} },
      panel: { set: async (fields) => void Object.assign(app, fields), actions: async ({ actions }) => void (app.actions = actions) },
      commands: { set: async () => {} },
      pieces: { changed: vi.fn(async () => {}) },
      selection: { pick: vi.fn(async () => {}) },
      act: project.actOf('imagine'),
      runs,
    })
    bridge.chat.context = async ({ items }) => void (app.about = items)
    world.unseen([new Painter()])
    await import('../../../extensions/imagine/main.js')
    ;({ studio } = window)
    await until(() => expect(app.actions).toHaveLength(3))
  })

  it('stand on a wall of their own, before beside after, with what became of each', async () => {
    expect(entry('Changed by a run')).toBeUndefined()
    await looksUp({})
    await until(() => expect(cells()).toHaveLength(ALL.length))
    expect([words($('#wall h2')), words(entry('Changed by a run'))]).toEqual(['Lighter pictures', 'Changed by a run6'])
    await until(() => expect($$('#wall .cell img')).toHaveLength(9))
    expect(cells().map((cell) => [words($('.name', cell)), words($('.fact', cell)), $$('img', cell).length])).toEqual([
      ['hero.webp', '900 KB → 120 KB', 2],
      ['team.jpg', '90 KB → 40 KB', 2],
      ['logo.PNG', '2 KB → 3 KB', 2],
      ['boat.webp', 'New, 20 KB', 1],
      ['Café card.png', 'Moved, 30 KB', 1],
      ['old.png', 'Gone, 8 KB', 1],
    ])
    expect(runs.follow).toHaveBeenCalledWith({ run: 'k1' })
    press('Show the run')
    await until(() => expect(world.opened.at(-1)).toEqual({ panel: 'selected-run' }))
    expect(kit.forge.selection.pick).toHaveBeenCalledWith({ run: 'k1' })
  })

  it('are held one against the other, large, where both have one shape, and else stand side by side', async () => {
    press(cells()[1])
    await until(() => expect(shown()).toEqual(['plain', 'after']))
    expect($('#one [role="slider"]').getAttribute('aria-label')).toBe('Where the two pictures meet')
    expect($$('#one .hold span').map(words)).toEqual(['Before', 'After'])
    expect(facts()).toEqual([['Size', '800 × 600', '800 × 600'], ['Weight', '90 KB', '40 KB'], ['Kind', 'JPEG', 'JPEG']])
    expect(words($('#right .sum'))).toBe('56 % lighter')
    studio.step(1)
    await until(() => expect($$('#one .both > .paper')).toHaveLength(2))
    expect([shown(), $('#one [role="slider"]')]).toEqual([['plain', 'plain'], null])
    // Each as high as the other.
    expect($$('#one .both > .paper').map(({ style }) => [style.width, style.height])).toEqual([['64px', '64px'], ['128px', '64px']])
    studio.step(1)
    await until(() => expect($$('#one .hold span').map(words)).toEqual(['New: there was none before']))
  })

  it('open as somebody came for them, also by the name that one had, and else the project’s own opens', async () => {
    await looksUp({ file: 'public/hero.png' })
    expect([studio.one, words($('#right .path'))]).toEqual(['//public/hero.webp', 'public'])
    await drawn()
    await until(() => expect(app.title).toBe('hero.webp'))
    await until(() => expect(app.about?.[0].text).toMatch(/^The picture public\/hero\.webp is open in Imagine, as a run changed it \(changed\)\. Before: git show [0-9a-f]{40,64}:public\/hero\.png\. After: git show [0-9a-f]{40,64}:public\/hero\.webp\. 900 KB → 120 KB$/))
    // The picture itself goes with it once it has been read, and nobody asks the app for one before.
    await until(() => expect(app.about[0].image).toBeInstanceOf(Blob))
    expect(world.fetch.mock.calls.filter(([address]) => !address)).toEqual([])
    // The AI's tools know the files of the project.
    await until(async () => expect((await world.bridge.store.get({ key: 'picked', scope: 'global' })).value.open).toBe('public/hero.webp'))
    await looksUp({ file: 'readme.md' })
    expect(studio.one).toBeNull()
    world.put('public/other.png', new Uint8Array(picture('png', 10, 10, 200)))
    await world.emit('files.changed', { folder: '.', paths: ['public/other.png'] })
    await looksUp({ file: 'public/other.png' })
    expect([studio.one, studio.place]).toEqual(['public/other.png', 'files'])
  })

  it('say how the project’s own file stands to them, and give an old one back', async () => {
    const own = async (files) => {
      for (const [path, file] of Object.entries(files)) {
        if (file) world.put(path, new Uint8Array(file))
        else await world.bridge.files.remove({ folder: '.', path, gone: true })
      }
      await world.emit('files.changed', { folder: '.', paths: Object.keys(files) })
    }
    const says = (caption, ...keys) => until(() => expect([words($('#right .words:last-child .fd-caption')), $$('#right .words:last-child .fd-key').map(words)]).toEqual([caption, keys]))
    await looksUp({ file: 'public/team.jpg' })
    await says('Your project still has the old one. Merging the run brings this one in.', 'Open yours')
    await own({ 'public/team.jpg': picture('jpeg', 800, 600, 50_000) })
    await says('Your project’s own file is another by now.', 'Open yours')
    await own({ 'public/team.jpg': AFTER['public/team.jpg'] })
    await says(undefined, 'Open', 'Put the old one back')
    const weighs = () => studio.files.find('public/team.jpg').size
    press('Put the old one back')
    await until(() => expect(weighs()).toBe(BEFORE['public/team.jpg'].length))
    expect(world.toasts.at(-1).title).toBe('team.jpg is back as it was')
    await until(() => expect(app.actions[0].title).toBe('Undo: Put team.jpg back'))
    await world.emit('panel.action', { id: 'undo' })
    await until(() => expect(weighs()).toBe(AFTER['public/team.jpg'].length))

    await looksUp({ file: 'public/old.png' })
    await says('Your project still has it. Merging the run takes it away.', 'Open yours')
    await own({ 'public/old.png': null })
    await says(undefined, 'Bring it back')
    press('Bring it back')
    await until(() => expect(world.has('public/old.png')).toBe(true))
    await looksUp({ file: 'public/boat.webp' })
    await says('It is not in your project yet. Merging the run brings it in.')
  })

  it('offer in the menu what can be done with a picture that lies in no file, and take in what the run does next', async () => {
    await looksUp({})
    await until(() => expect(cells()).toHaveLength(ALL.length))
    cells()[3].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await until(() => expect(world.menus.at(-1).map(({ title }) => title)).toEqual(['Open', 'Copy the path']))
    await world.menus.at(-1)[1].run()
    expect(world.copied.at(-1)).toBe('public/boat.webp')
    studio.pick('//public/boat.webp')
    await studio.remove(studio.chosen)
    expect(world.has('public/boat.webp')).toBe(false)
    expect(button('Delete them')).toBeUndefined()
    studio.picked.clear()
    // Another commit on its branch: the page shows it, and reads it, where it is.
    project.git('checkout', '-q', 'forge/r1-integration')
    project.commit({ 'public/boat.webp': picture('webp', 2048, 768, 70_000) })
    project.git('checkout', '-q', 'main')
    await world.emit('runs.changed', {})
    await until(() => expect(words($('.fact', cells()[3]))).toBe('New, 70 KB'))
    await until(() => expect(studio.changed.find('public/boat.webp').after?.width).toBe(2048))
  })

  it('go with the project they are of', async () => {
    await looksUp({ file: 'public/boat.webp' })
    await world.emit('project.changed', { id: 'garden', name: 'Garden', root: '/home/ada/garden' })
    await until(() => expect(entry('Changed by a run')).toBeUndefined())
    expect([studio.one, studio.place, studio.changed]).toEqual([null, 'made', null])
  })
})
