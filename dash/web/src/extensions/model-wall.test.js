// The first page of Model by keyboard alone: which card it comes in on, where it goes when a model gets another name, a
// copy, or is gone, and that it comes back from the app's own menus. And what the page shows where nothing can be drawn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { duplicate, remove, rename } from '../../../extensions/model/doc/acts.js'
import { comesBack, openMenuOf } from '../../../extensions/model/view/keyboard.js'
import { Studio, YOU } from '../../../extensions/model/view/studio.js'
import { ago, Wall } from '../../../extensions/model/view/wall.js'
import { project, serve, slow } from './model-kit.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const CUBE = `${JSON.stringify({ forge_model: 1, objects: [{ name: 'Cube', shape: 'box' }] }, null, 2)}\n`

beforeEach(() => vi.stubGlobal('IntersectionObserver', class { observe() {} }))
afterEach(() => vi.unstubAllGlobals())

async function walled(names, { problem, looks = {}, readOnly, files = {} } = {}) {
  document.body.innerHTML = '<div id="wall"></div><button id="other"></button>'
  const lab = project({ ...Object.fromEntries(names.map((name) => [`models/${name}/scene.json`, CUBE])), 'assets/crate.obj': 'o crate\n', ...files })
  serve(lab)
  const [opened, asked] = [[], []]
  const studio = new Studio(lab.bridge, { readOnly, draw: () => wall.draw() })
  Object.assign(studio, { stage: { problem, changed() {}, update() {} } })
  const el = document.getElementById('wall')
  const wall = new Wall(studio, el, { of: ({ name }) => looks[name] ?? null }, { starters: [{ id: 'lamp', title: 'Desk lamp', src: null }], starter: async (id) => `the scene of ${id}`, open: (one) => opened.push(one.path), menu: (_, one) => asked.push(one?.path ?? null) })
  await studio.start(SHOP)
  studio.now()
  for (const one of names) wall.seen.add(`models/${one}`)
  for (const one of ['assets/crate.obj', ...Object.keys(files)]) wall.seen.add(one)
  studio.now()
  const cards = () => wall.cards().map((one) => one.dataset.path.slice('models/'.length))
  const at = () => document.activeElement.dataset.path?.slice('models/'.length) ?? document.activeElement.tagName
  const act = async (work, to) => {
    const made = async (on) => {
      const what = await work(on)
      await studio.reload()
      studio.now() // drawn before anything is marked, as on a slow machine
      return what
    }
    await studio.act(made, to)
    studio.now()
  }
  const press = (key, more = {}) => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))
    studio.now()
  }
  return { ...lab, studio, wall, el, opened, asked, cards, at, act, press, stops: () => wall.cards().filter((one) => one.tabIndex === 0).map((one) => one.dataset.path.slice('models/'.length)) }
}

// hand presses on something as a person's hand does, which the wall hears of twice.
const hand = (el, more) => {
  el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, ...more }))
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, ...more }))
}

describe('the models by hand', () => {
  it('are marked by a press and opened by another, are several with Ctrl, and none with a press beside them', async () => {
    const { studio, wall, el, opened } = await walled(['boat', 'crane', 'lamp'])
    const [first, second] = wall.cards()
    hand(first)
    expect([[...studio.marked], opened]).toEqual([[first.dataset.path], []])
    hand(second, { ctrlKey: true })
    expect([...studio.marked]).toEqual([first.dataset.path, second.dataset.path])
    hand(second)
    expect([[...studio.marked], opened]).toEqual([[second.dataset.path], []])
    hand(second)
    expect(opened).toEqual([second.dataset.path])
    hand(first)
    hand(first, { detail: 2 }) // the second half of a double press, which opens it by itself
    expect(opened).toHaveLength(1)
    hand(el.querySelector('h2'))
    expect(studio.marked.size).toBe(0)
  })
})

it('the age of a model is counted from its file’s time, which comes in milliseconds', () => {
  const now = Date.UTC(2026, 11, 23, 16)
  const [minute, day] = [60_000, 86_400_000]
  expect([0, 20 * minute, 5 * 60 * minute, 3 * day, 90 * day].map((gone) => ago(now - gone, now))).toEqual(['just now', '20 min ago', '5 h ago', '3 d ago', '3 mo ago'])
  expect(ago(Date.now() - 5 * 60 * minute)).toBe('5 h ago')
})

describe('what moves on the first page', () => {
  it('is a model whose picture says so, by its card, and every starter', async () => {
    const { studio, wall, el } = await walled(['boat', 'lamp'], { looks: { boat: { src: 'data:,', clips: 2 }, lamp: { src: 'data:,', clips: 0 } } })
    const [boat, lamp] = ['boat', 'lamp'].map((name) => el.querySelector(`#card-${name}`))
    const found = wall.moving(boat.querySelector('b'))
    expect(found).toMatchObject({ at: boat.querySelector('.shot'), key: `models/boat ${studio.library.model('models/boat').modified}` })
    expect((await found.read()).objects.map((one) => one.name)).toEqual(['Cube'])
    expect([wall.moving(lamp), wall.moving(el.querySelector('h2')), wall.moving(el.querySelector('.small .card')), wall.moving(null)]).toEqual([null, null, null, null])
    const starter = el.querySelector('.starter[data-starter]')
    expect(wall.moving(starter.querySelector('span'))).toMatchObject({ at: starter.querySelector('i'), key: 'lamp' })
    expect(await wall.moving(starter).read()).toBe('the scene of lamp')
    expect(wall.moving([...el.querySelectorAll('.starter')].find((one) => one.textContent === 'Empty'))).toBeNull()
  })
})

describe('the other 3D files', () => {
  it('say when they do not read and why, and stand with their folder where their name says nothing', async () => {
    const why = 'It needs assets/old_car/scene.bin, which cannot be read'
    const files = { 'assets/old_car/scene.gltf': '{}', 'assets/red/plate.obj': 'v', 'assets/blue/plate.obj': 'v', 'cup.obj': 'v', 'model.obj': 'v' }
    const { el } = await walled(['boat'], { files, looks: { 'scene.gltf': { wrong: why }, 'cup.obj': { src: 'data:,', left: 'Left out: the picture gone.png' } } })
    const cards = Object.fromEntries([...el.querySelectorAll('.small .card')].map((one) => [one.title, one]))
    const said = (path) => cards[path].textContent.replace(/\s+/g, ' ').trim()
    expect(Object.keys(cards).sort()).toEqual([...Object.keys(files), 'assets/crate.obj'].sort())
    expect(['assets/old_car/scene.gltf', 'assets/red/plate.obj', 'assets/blue/plate.obj', 'assets/crate.obj', 'cup.obj', 'model.obj'].map(said)).toEqual(['old_car/scene.gltf does not read', 'red/plate.obj 1 B', 'blue/plate.obj 1 B', 'crate.obj 8 B', 'cup.obj 1 B', 'model.obj 1 B'])
    expect(cards['assets/old_car/scene.gltf'].querySelector('.wrong-look').dataset.tip).toBe(why)
    expect(cards['cup.obj'].querySelector('.left').dataset.tip).toBe('Not all of it reads. Left out: the picture gone.png')
  })

  it('may not be all there where the project takes long to look through, and the page says so', async () => {
    const lab = await walled(['boat'])
    const looks = async () => {
      await lab.studio.reload()
      lab.studio.now()
      return [lab.el.querySelectorAll('.small .card').length, lab.el.textContent.includes('some of its 3D files may be missing here')]
    }
    expect(await looks()).toEqual([1, false])
    const ends = slow(lab)
    expect(await looks()).toEqual([0, true])
    ends()
    expect(await looks()).toEqual([1, false])
  })
})

describe('the models by keyboard', () => {
  it('have one stop for Tab, which is where the keyboard was last, and the arrows mark as they go', async () => {
    const { studio, wall, at, cards, press, stops, opened } = await walled(['boat', 'crane', 'lamp'])
    const [first, second] = cards()
    expect(stops()).toEqual([first])
    wall.cards()[0].focus()
    press('ArrowRight')
    expect([at(), stops(), [...studio.marked]]).toEqual([second, [second], [`models/${second}`]])
    press('ArrowRight', { shiftKey: true })
    expect(studio.marked.size).toBe(2)
    press('Home')
    press('Enter')
    expect([at(), opened]).toEqual([first, [`models/${first}`]])
    document.getElementById('other').focus()
    expect(stops()).toEqual([first])
  })

  it('is on a model that got another name, on a copy, beside one that is gone, and on one that is back', async () => {
    const { studio, wall, at, cards, act, press, stops } = await walled(['boat', 'crane', 'lamp'])
    wall.cards()[1].focus()
    const second = at()
    await act((on) => rename(on, `models/${second}`, 'Tall ship', YOU), (to) => [to])
    expect([at(), stops()]).toEqual(['tall-ship', ['tall-ship']])
    for (const [undo, name] of [[true, second], [false, 'tall-ship']]) {
      await studio.back(undo)
      studio.now()
      expect([at(), [...studio.marked]]).toEqual([name, [`models/${name}`]])
    }
    await act((on) => duplicate(on, 'models/tall-ship', YOU), (to) => [to])
    expect(at()).toBe('tall-ship-copy')
    const place = cards().indexOf('tall-ship-copy')
    await act((on) => remove(on, ['models/tall-ship-copy'], YOU), () => [])
    expect(at()).toBe(cards()[Math.min(place, 2)])
    await studio.back()
    studio.now()
    expect(at()).toBe('tall-ship-copy')
  })

  it('is on nothing once the last one is gone, and has its place again as they are back, unless it went elsewhere', async () => {
    const { studio, wall, at, cards, act, press, bridge } = await walled(['boat', 'crane'])
    const goesAll = () => act((on) => remove(on, cards().map((name) => `models/${name}`), YOU), () => [])
    const comesBack = async () => {
      await studio.back()
      studio.now()
      return [cards().length, at()]
    }
    wall.cards()[1].focus()
    await goesAll()
    press('ArrowRight') // nothing breaks
    expect([cards(), at()]).toEqual([[], 'BODY'])
    expect(await comesBack()).toEqual([2, cards()[0]])
    for (const goes of [() => document.getElementById('other').focus(), () => hand(document.body), () => window.dispatchEvent(new Event('blur'))]) {
      wall.cards()[0].focus()
      await goesAll()
      goes()
      const there = at()
      expect(await comesBack()).toEqual([2, there])
      document.activeElement.blur()
    }
    // Nothing was done to them, but for a moment the page heard of none.
    wall.cards()[1].focus()
    const { list } = bridge.files
    bridge.files.list = async (what) => (what.deep ? { entries: [], truncated: false } : list(what))
    for (const [many, there] of [[0, 'BODY'], [2, cards()[1]]]) {
      await studio.reload()
      studio.now()
      expect([cards().length, at()]).toEqual([many, there])
      bridge.files.list = list
    }
  })

  it('goes on at the model that somebody comes back from, and is taken from no other page', async () => {
    const { studio, wall, at, stops } = await walled(['boat', 'crane', 'lamp'])
    Object.assign(studio.stage, { begin() {}, end() {} })
    const has = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const visits = async (name) => {
      await studio.open(`models/${name}`)
      studio.now()
      const inside = at()
      studio.go('wall')
      studio.now()
      return [inside, at()]
    }
    wall.cards()[0].focus()
    expect(await visits('crane')).toEqual(['BODY', 'crane'])
    expect(stops()).toEqual(['crane'])
    has.mockReturnValue(false) // the person writes in the app's chat, and an AI turns the page
    expect(await visits('lamp')).toEqual(['BODY', 'BODY'])
    has.mockRestore()
  })

  it('stays where a hand put it, whatever is marked or changes', async () => {
    const { studio, wall, at, cards, act } = await walled(['boat', 'crane', 'lamp'])
    const [first, second, third] = cards()
    const click = (i, more) => {
      wall.cards()[i].focus()
      hand(wall.cards()[i], more)
      studio.now()
    }
    click(0)
    click(1, { ctrlKey: true })
    click(1, { ctrlKey: true })
    expect([at(), [...studio.marked]]).toEqual([second, [`models/${first}`]])
    await act((on) => remove(on, [`models/${third}`], 'Modeller'))
    expect(at()).toBe(second)
    studio.mark(cards().map((name) => `models/${name}`)) // Ctrl A
    studio.now()
    expect(at()).toBe(second)
    // From a field outside the cards nothing pulls it in.
    document.getElementById('other').focus()
    studio.mark([`models/${first}`])
    studio.now()
    expect(at()).toBe('BUTTON')
    wall.cards()[1].focus()
    studio.now()
    expect(at()).toBe(second)
  })
})

describe('the menu by keyboard', () => {
  it('is that of the model or the file that the keyboard is on, or of the page', async () => {
    const { studio, wall, el, asked } = await walled(['boat', 'crane'])
    const all = el.firstElementChild
    openMenuOf(wall.cards()[1], all)
    expect([...studio.marked]).toEqual(asked)
    openMenuOf(el.querySelector('.small .card'), all)
    openMenuOf(document.body, all)
    expect(asked).toEqual([wall.cards()[1].dataset.path, 'assets/crate.obj', null])
  })
})

describe('a browser that draws no 3D', () => {
  it('has a sign in place of every picture, says why, and shows the models all the same', async () => {
    const none = { none: true, count: 3, clips: 1 }
    const { el } = await walled(['boat', 'crane'], { problem: 'no WebGL', looks: { boat: none, crane: none, 'crate.obj': none } })
    expect(el.textContent).toContain('There are no pictures of them here. This browser has no WebGL.')
    expect([...el.querySelectorAll('.card')].map((one) => [one.querySelector('.shot fd-icon').getAttribute('name'), !!one.querySelector('.waits')])).toEqual([['box', false], ['box', false], ['box', false]])
    expect(el.querySelector('.card').textContent).toContain('3 objects')
    expect(el.querySelectorAll('.starter fd-icon').length).toBe(el.querySelectorAll('.starter').length)
  })

  it('says nothing of that where it does', async () => {
    const { el } = await walled(['boat'])
    expect(el.textContent).not.toContain('WebGL')
    expect(el.querySelectorAll('.waits').length).toBe(2)
  })
})

describe('the keyboard after one of the app’s own menus', () => {
  const page = `<div id="list" ><button id="a">A</button><span tabindex="0" id="b">B</span></div><input id="c">`
  const $ = (id) => document.getElementById(id)
  let time
  const later = (ms) => (time += ms)
  // away is what a browser tells when a menu of the page around it takes the keyboard, and back when that closes.
  const away = () => {
    document.activeElement.blur()
    window.dispatchEvent(new Event('blur'))
    later(500)
  }
  const back = () => window.dispatchEvent(new Event('focus'))
  let undo
  beforeEach(() => {
    time = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => time)
    document.body.innerHTML = page
    const heard = []
    for (const on of [document, window]) {
      const add = on.addEventListener.bind(on)
      vi.spyOn(on, 'addEventListener').mockImplementation((...how) => (heard.push([on, how]), add(...how)))
    }
    comesBack()
    undo = () => heard.forEach(([on, how]) => on.removeEventListener(...how))
  })
  afterEach(() => {
    undo()
    vi.restoreAllMocks()
  })

  it('is where it was', () => {
    $('a').focus()
    away()
    expect(document.activeElement).toBe(document.body)
    back()
    expect(document.activeElement).toBe($('a'))
  })

  it('is beside what the menu took away', () => {
    $('a').focus()
    away()
    $('a').remove()
    back()
    expect(document.activeElement).toBe($('b'))
    away()
    $('list').remove()
    back()
    expect(document.activeElement).toBe(document.body)
  })

  it('is left alone where a person pressed, where something has it already, and where it was nowhere', () => {
    $('a').focus()
    away()
    document.dispatchEvent(new Event('pointerdown'))
    back()
    expect(document.activeElement).toBe(document.body)
    $('a').focus()
    away()
    $('c').focus()
    back()
    expect(document.activeElement).toBe($('c'))
    $('c').blur() // with Escape, and long before the window goes
    later(4000)
    window.dispatchEvent(new Event('blur'))
    back()
    expect(document.activeElement).toBe(document.body)
  })
})
