// The SVG studio's wall of tiles, and the page that puts icons of the set into a project.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import { LICENCE } from '../../../internal/extensions/kit/lucide.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { linesFor, OWN, shownAs, styleOf, writtenAs } from '../../../internal/extensions/builtin/svg/doc/icon.js'
import { boxOf } from '../../../internal/extensions/builtin/svg/doc/measure.js'
import { FromIcons } from '../../../internal/extensions/builtin/svg/view/make-icons.js'
import { Studio } from '../../../internal/extensions/builtin/svg/view/studio.js'
import { Marks, Wall } from '../../../internal/extensions/builtin/svg/view/wall.js'
import { fakeBridge } from './fake-bridge.js'

const all = new Map(Object.entries(JSON.parse(readFileSync('../internal/extensions/kit/lucide.json', 'utf8'))))
const root = (text) => Object.fromEntries(new Drawing(text).root.attrs.map((one) => [one.name, one.value]))

// jsdom lays nothing out: the wall is as large as it is told.
const sized = (el, width, height) => {
  Object.defineProperty(el, 'clientWidth', { value: width })
  Object.defineProperty(el, 'clientHeight', { value: height })
}
beforeEach(() => {
  document.body.innerHTML = '<div id="make"></div>'
  vi.stubGlobal('ResizeObserver', class { observe() {} })
})

describe('a wall', () => {
  let marks
  let wall
  let opened
  let items
  const host = () => document.getElementById('make')
  const put = (width = 324, height = 200) => {
    render(wall.view({ label: 'Things', ground: 'light' }), host())
    if (!Object.hasOwn(wall.el, 'clientWidth')) sized(wall.el, width, height)
    wall.lay()
  }
  const tiles = () => [...wall.el.querySelectorAll('.tile')].map((el) => el.getAttribute('aria-label'))
  const key = (name, more = {}) => wall.list.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...more }))
  const press = (name, more = {}) => {
    const el = [...wall.el.querySelectorAll('.tile')].find((one) => one.getAttribute('aria-label') === name)
    for (const type of ['pointerdown', 'click']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, ...more }))
  }
  beforeEach(() => {
    opened = []
    items = Array.from({ length: 100 }, (_, i) => ({ id: `t${i}`, name: `t${i}`, group: i < 4 ? 'first' : 'rest' }))
    marks = new Marks(() => put())
    wall = new Wall(host(), marks, { items: () => items, size: () => 68, look: ({ name }) => ({ ground: '', name, label: name }), open: ({ id }) => opened.push(id), menu: vi.fn(), groupOf: ({ group }) => group, head: (group, n) => `${group} ${n}`, empty: () => 'Nothing' })
    put()
  })

  it('has the rows in view only, each group under its head', () => {
    // Four in a row: 300 px between the edges.
    expect(wall.per).toBe(4)
    expect([...wall.el.querySelectorAll('.head')].map((el) => el.textContent.trim())).toEqual(['first 4', 'rest 96'])
    expect(tiles().length).toBeLessThan(30)
    wall.el.scrollTop = 1200
    wall.lay()
    expect(tiles()).not.toContain('t0')
    items = []
    wall.lay()
    expect(wall.el.textContent.trim()).toBe('Nothing')
  })

  it('is a list of options, with the lines over the groups beside it, and says which one the keys are at', () => {
    expect(wall.list.getAttribute('role')).toBe('listbox')
    expect([...wall.list.querySelectorAll('.head, button')]).toEqual([])
    expect(wall.list.hasAttribute('aria-activedescendant')).toBe(false)
    press('t1')
    expect(document.activeElement).toBe(wall.list)
    const at = () => document.getElementById(wall.list.getAttribute('aria-activedescendant'))
    expect(at().getAttribute('aria-label')).toBe('t1')
    // One that is out of view is not in the page: nothing is said of it then.
    wall.el.scrollTop = 1200
    wall.lay()
    expect(wall.list.hasAttribute('aria-activedescendant')).toBe(false)
  })

  it('is walked through with the keys, a row at a time over the groups’ ends', () => {
    key('ArrowRight')
    expect(marks.lead).toBe('t0')
    key('ArrowRight')
    key('ArrowDown')
    expect(marks.lead).toBe('t5')
    key('ArrowUp')
    expect(marks.lead).toBe('t1')
    key('ArrowDown', { shiftKey: true })
    expect([...marks.marked]).toEqual(['t1', 't2', 't3', 't4', 't5'])
    key('End')
    expect(marks.lead).toBe('t99')
    expect(tiles()).toContain('t99')
    key('Enter')
    expect(opened).toEqual(['t99'])
  })

  it('is marked with the mouse: one, one more, all between, and none', () => {
    press('t1')
    press('t6', { ctrlKey: true })
    expect([...marks.marked]).toEqual(['t1', 't6'])
    press('t1', { ctrlKey: true })
    expect([...marks.marked]).toEqual(['t6'])
    press('t6')
    press('t8', { shiftKey: true })
    expect([...marks.marked]).toEqual(['t6', 't7', 't8'])
    // A press on one of many leaves them marked for a drag, and marks that one when it is let go.
    const el = [...wall.el.querySelectorAll('.tile')].find((one) => one.getAttribute('aria-label') === 't7')
    el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(marks.marked.size).toBe(3)
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
    expect([...marks.marked]).toEqual(['t7'])
    // The next stretch begins at the last press without Shift.
    press('t2')
    press('t4', { shiftKey: true })
    press('t3', { shiftKey: true })
    expect([...marks.marked]).toEqual(['t2', 't3'])
    wall.el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
    expect(marks.marked.size).toBe(0)
  })

  it('can have a press do something else than mark, and a tile with a ground of its own', () => {
    const pressed = []
    Object.assign(wall.on, { press: ({ id }) => pressed.push(id), look: ({ name }) => ({ ground: '', name, label: name, on: name === 't1' ? 'dark' : undefined }) })
    put()
    press('t1')
    expect(pressed).toEqual(['t1'])
    expect(marks.marked.size).toBe(0)
    const el = wall.el.querySelector('[aria-label="t1"]')
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(opened).toEqual([])
    press('t2', { ctrlKey: true })
    press('t4', { shiftKey: true })
    expect([...marks.marked]).toEqual(['t2', 't3', 't4'])
    expect(pressed).toEqual(['t1'])
    expect(el.querySelector('.ground').dataset.ground).toBe('dark')
    expect(wall.el.querySelector('[aria-label="t2"] .ground').hasAttribute('data-ground')).toBe(false)
  })

  it('gives names a second line where many are long', () => {
    expect(wall.el.dataset.lines).toBe('1')
    items = items.map((one, i) => ({ ...one, name: i % 3 ? one.name : `a-long-name-${i}` }))
    wall.lay()
    expect(wall.el.dataset.lines).toBe('2')
  })
})

describe('an icon of the set', () => {
  const bell = all.get('bell')[1]

  it('is written in a folder’s style, in the numbers of its size, and says whose it is', () => {
    const style = styleOf({ shared: { size: { value: '16 × 16' }, lines: { value: '1.5' }, ends: { value: 'butt' }, corners: { value: 'miter' }, paint: { value: '#111111' } } })
    expect(style).toEqual({ width: 16, height: 16, lines: 1.5, ends: 'butt', corners: 'miter', paint: '#111111' })
    const text = writtenAs(bell, style, LICENCE)
    expect(text.split('\n')[0]).toBe('<!-- @license lucide 1.94.0 - ISC -->')
    expect(root(text)).toMatchObject({ viewBox: '0 0 16 16', width: '16', height: '16', stroke: '#111111', 'stroke-width': '1.5', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', fill: 'none' })
    const box = boxOf(new Drawing(text), new Drawing(text).root)
    expect(box.x).toBeGreaterThan(0)
    expect(box.x + box.width).toBeLessThan(16)
  })

  it('has its own style where a folder says nothing, or holds something larger than icons', () => {
    expect(styleOf(null)).toEqual(OWN)
    expect(styleOf({ shared: { size: { value: '800 × 600' }, lines: { value: 'none' } } })).toEqual(OWN)
    expect(linesFor({ width: 48, height: 48 })).toBe('4')
    // What shows on the wall has the lines of its size, in the box that it was drawn in.
    expect(shownAs(bell, { ...OWN, width: 48, height: 48 })).toContain('stroke-width="1"')
  })
})

describe('icons for a project', () => {
  const icon = (d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`
  const files = { 'ui/ChevronDown.svg': icon('M4 8l6 6l6 -6'), 'ui/ChevronUp.svg': icon('M4 14l6 -6l6 6'), 'ui/Minus.svg': icon('M4 10h12'), 'ui/Bell.svg': icon('M10 4v12') }
  let disk
  let studio
  let way
  beforeEach(async () => {
    const { bridge } = (disk = fakeBridge(files))
    studio = new Studio({ ...bridge, ui: { toast: vi.fn(async () => {}), copy: vi.fn(async () => {}) } })
    await studio.start({ id: 'p', name: 'Shop', root: '/' })
    await Promise.all(studio.library.entries.map((entry) => studio.library.facts(entry)))
    way = new FromIcons(studio, { pack: vi.fn() })
    way.all = all
    way.where.to = 'ui'
  })

  it('come as those there are, under names written as theirs', async () => {
    way.marks.mark(['shopping-cart', 'bell'])
    expect(way.has('bell')).toBe(true)
    expect(way.has('shopping-cart')).toBe(false)
    expect(way.becomes('bell')).toBe('Bell2')
    await way.put(false)
    expect(disk.paths().filter((path) => !files[path])).toEqual(['ui/Bell2.svg', 'ui/ShoppingCart.svg'])
    expect(root(disk.text('ui/ShoppingCart.svg'))).toMatchObject({ viewBox: '0 0 20 20', 'stroke-width': '1.5' })
    // It stays on the page, for the next.
    expect(studio.bridge.ui.toast).toHaveBeenCalledWith(expect.objectContaining({ title: '2 drawings added' }))
    expect(way.marked).toEqual(['shopping-cart', 'bell'])
  })

  it('take a style of one’s own, and the lines grow with the size until somebody says', () => {
    way.set({ width: 40, height: 40 })
    expect(way.style).toMatchObject({ width: 40, lines: 3.33, ends: 'round' })
    way.set({ lines: 2 })
    expect(way.style.lines).toBe(2)
    way.own = {}
    expect(way.style).toMatchObject({ width: 20, lines: 1.5 })
  })

  it('are found, the usual ones first, and called what a person calls them', async () => {
    expect(way.items).toHaveLength(all.size)
    expect(way.items[0]).toEqual({ id: 'house', name: 'house', group: 'The ones most screens use' })
    way.wall.top = vi.fn()
    way.seek('trolley')
    expect(way.items.slice(0, 2).map((one) => one.id)).toContain('shopping-cart')
    way.marks.mark(['shopping-cart'])
    way.names.set('shopping-cart', 'Cart')
    await way.put(false)
    expect(disk.has('ui/Cart.svg')).toBe(true)
  })
})
