// Ready parts in a person's hand and an AI's: taken off the shelf, set on the surface of something, once or in a pattern, and kept on
// the shelf; what stands in the pane for their fields; labels pressed on; and the plan with its ticks.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { readStrictly } from '../../../extensions/model/doc/fields.js'
import { READY_LABELS } from '../../../extensions/model/view/paint-tools.js'
import { command } from '../../../extensions/model/view/commands.js'
import { PAINTS } from '../../../extensions/model/paint/fields.js'
import { Inspector } from '../../../extensions/model/view/inspector.js'
import { ShelfPane } from '../../../extensions/model/view/shelf-pane.js'
import { Stock } from '../../../extensions/model/view/stock.js'
import { opened } from './model-hand-kit.js'
import { project, serve, worker } from './model-kit.js'

// There are no dialogs in jsdom.
Object.assign(HTMLDialogElement.prototype, {
  show() {
    this.open = true
  },
  close() {
    this.open = false
    this.dispatchEvent(new Event('close'))
  },
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const WALL = { name: 'Wall', shape: 'box', size: [1, 0.6, 0.2], position: [0, 0.3, 0], material: 'Steel' }
const LATCH = { name: 'Latch', shape: 'part', part: 'toggle latch', position: [2, 0, 0], material: 'Steel' }
const materials = { Steel: { color: '#888a8c', metalness: 1, roughness: 0.4 }, Brass: { color: '#b8902f', metalness: 1, roughness: 0.3 } }
const near = (list, others, digits = 3) => list.forEach((n, i) => expect(n, `${list} and ${others}`).toBeCloseTo(others[i], digits))

async function paned(objects, more = {}) {
  const lab = await opened(objects, { materials, ...more })
  const el = document.body.appendChild(document.createElement('div'))
  const pane = new Inspector(lab.studio, el, { of: () => null, shape: () => null }, { more() {}, rename() {} })
  lab.studio.draw = () => pane.draw()
  pane.draw()
  const labelled = (name) => el.querySelector(`[aria-label="${name}"], [label="${name}"]`)
  const change = (name, value) => {
    const one = labelled(name)
    one.value = value
    one.dispatchEvent(one.matches('input, textarea') ? new Event('change', { bubbles: true }) : new CustomEvent('change', { detail: { value }, bubbles: true }))
    pane.draw()
  }
  const press = (words) => {
    const one = [...el.querySelectorAll('button')].find((key) => key.textContent.trim() === words || key.getAttribute('aria-label') === words)
    one.click()
    pane.draw()
  }
  const find = (name) => {
    const go = (list) => list.reduce((found, one) => found ?? (one.name === name ? one : go(one.children ?? [])), undefined)
    return go(lab.studio.doc.scene.objects)
  }
  return { ...lab, el, labelled, change, press, find, draw: () => pane.draw() }
}

describe('a ready part off the shelf', () => {
  it('stands where it is let go of, in the metal that the model has, and is picked', async () => {
    const { studio, find, toasts } = await paned([WALL])
    const stock = new Stock(studio)
    const latch = stock.list('parts').find(({ name }) => name === 'Toggle latch')
    await stock.part(latch, { name: 'Wall', point: [0.1, 0.35, 0.1] })
    expect(find('Toggle latch')).toMatchObject({ shape: 'part', part: 'toggle latch', material: 'Steel' })
    near(find('Toggle latch').position, [0.1, 0.35, 0.1])
    expect(studio.picked).toEqual(['Toggle latch'])
    await stock.part(latch)
    expect(find('Toggle latch 2').position).not.toEqual(find('Toggle latch').position)
    expect(toasts).toEqual([])
  })

  it('goes beside the thing that it is set on, into the same group', async () => {
    const { studio } = await paned([{ name: 'Case', children: [WALL] }])
    const stock = new Stock(studio)
    await stock.part(stock.list('parts').find(({ name }) => name === 'Hex bolt'), { name: 'Wall', point: [0, 0.3, 0.1] })
    expect(studio.doc.scene.objects[0].children.map(({ name }) => name)).toEqual(['Wall', 'Hex bolt'])
  })
})

describe('the pane of the shelf', () => {
  // A hundred textures take a computer without a graphics card half a minute, while somebody works.
  it('has only those materials drawn whose group somebody has come to', async () => {
    let tell
    const watched = new Set()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(said) { tell = said }
      observe(one) { watched.add(one) }
      disconnect() { watched.clear() }
    }) // prettier-ignore
    const { studio } = await paned([WALL])
    studio.stock = new Stock(studio)
    const drawn = new Set()
    const pane = new ShelfPane(studio, document.body.appendChild(document.createElement('div')), (look, _, wanted) => void (wanted && drawn.add(look)), {})
    studio.draw = () => pane.draw()
    pane.draw()
    const groups = [...watched]
    expect(groups.length).toBeGreaterThan(5)
    const own = drawn.size // what the model is made of is always drawn
    const metal = groups.find((one) => one.dataset.group === 'materials Metal')
    // While the pane has no height yet all groups lie in one place.
    tell(groups.map((target) => ({ target, isIntersecting: true, boundingClientRect: { height: 0 } })))
    expect(drawn.size).toBe(own)
    tell(groups.map((target) => ({ target, isIntersecting: target === metal, boundingClientRect: { height: 200 } })))
    expect(drawn.size).toBe(own + metal.querySelectorAll('button').length)
    expect(watched.has(metal)).toBe(false)
    expect(watched.size).toBe(groups.length - 1)
  })
})

describe('the shelf keeps a part', () => {
  it('with all in it and what that is made of, for any model', async () => {
    const other = { objects: [WALL], materials: { Steel: { color: '#223344' } } }
    const pump = { name: 'Pump', position: [3, 0, 0], children: [{ name: 'Barrel', shape: 'cylinder', radius: 0.05, height: 0.1, material: 'Brass' }, { name: 'Ring', shape: 'torus', radius: 0.05, tube: 0.01, material: 'Steel' }] }
    const lab = project({ 'models/box/scene.json': JSON.stringify({ forge_model: 1, objects: [WALL, pump], materials }), 'models/other/scene.json': JSON.stringify({ forge_model: 1, ...other }) })
    serve(lab)
    const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: null, shown: null })
    const call = (name, input) => tools[name]({ look: false, model: 'box', ...input }, { ...lab.bridge, by: 'Claude Code' })
    await call('shelf', { do: 'save', kind: 'part', name: 'Brass pump', object: 'Pump', about: 'a hand pump' })
    expect(await call('shelf', { kind: 'part' })).toContain('Brass pump (of this project): a hand pump')
    await call('shelf', { do: 'put', model: 'other', name: 'Brass pump', onto: { object: 'Wall', side: 'top' } })
    const { objects, materials: has } = lab.scene('other')
    const made = objects.at(-1)
    expect(made.children.map(({ name }) => name)).toEqual(['Barrel', 'Ring'])
    near([made.position[0], made.position[1]], [0, 0.65])
    // The steel of the other model stays what it is, and that of the pump comes beside it.
    expect(has.Steel).toEqual(other.materials.Steel)
    expect(has.Brass).toMatchObject({ color: '#b8902f' })
    expect(has[made.children[1].material]).toMatchObject({ color: '#888a8c' })
    await expect(call('shelf', { do: 'put', model: 'other', name: 'Brass pump', onto: 'Roof' })).rejects.toThrow('Roof')
  })
})

describe('set on a side, in a pattern', () => {
  it('shows what comes of it while one chooses, and keeps nothing of that when it is cancelled', async () => {
    const { studio, find, rest } = await paned([LATCH, WALL])
    command('set-many').run(studio)
    await rest()
    const dialog = document.querySelector('.standing')
    expect(dialog.querySelector('[role=status]').textContent).toContain('4 places on the front of Wall')
    dialog.querySelector('footer button').click()
    expect(find('Latch')).toEqual(expect.objectContaining({ position: [2, 0, 0] }))
    expect(find('Latch').repeat).toBeUndefined()
    command('set-many').run(studio)
    const [, set] = document.querySelector('.standing:last-of-type').querySelectorAll('footer button')
    set.click()
    expect(find('Latch').repeat.places).toHaveLength(4)
    await studio.doc.undo()
    expect(find('Latch').repeat).toBeUndefined()
  })
})

describe('the pane', () => {
  it('has the fields of a ready part, a section along a line, sections and places for copies', async () => {
    const objects = [
      { ...LATCH, repeat: { places: [[0, 0, 0], [1, 0, 0]] } },
      { name: 'Rail', shape: 'sweep', section: 'channel', size: [0.04, 0.02], points: [[0, 0, 0], [1, 0, 0]] },
      { name: 'Blade', shape: 'loft', sections: [{ at: [0, 0, 0], size: [0.2, 0.05] }, { at: [0, 1, 0], size: [0.1, 0.02] }] },
    ] // prettier-ignore
    const { studio, labelled, change, find, draw, toasts } = await paned(objects)
    const bail = labelled('Bail is of')
    expect(bail).toBeTruthy()
    change('Bail is of', 'Brass')
    expect(find('Latch').pieces).toMatchObject({ bail: 'Brass' })
    studio.pick(['Rail'])
    draw()
    change('Section', 'I beam')
    expect(find('Rail').section).toBe('I beam')
    studio.pick(['Blade'])
    draw()
    expect(document.querySelectorAll('.items .item').length).toBeGreaterThan(1)
    expect(toasts).toEqual([])
  })
})

describe('labels', () => {
  it.each(Object.entries(READY_LABELS))('%s reads as a label does', (_, { rows, sign, own }) => {
    expect(() => readStrictly(PAINTS.label.fields, { rows, size: 0.1, at: [0, 0, 0], ...(sign ? { sign } : {}), ...own })).not.toThrow()
  })

  it('are pressed on where one clicks, twice the brush wide', async () => {
    const { paints, own, ways, toasts } = await opened([{ ...WALL, paint: { size: 256, layers: [] } }], { way: 'paint', materials })
    ways.change({ tool: 'label', label: 'plate' })
    await paints([[400, 300]])
    expect(toasts).toEqual([])
    const [label] = own().paint.layers
    expect(label).toMatchObject({ kind: 'label', paper: '#b9bcc0', rows: READY_LABELS.plate.rows })
    expect(label.size).toBeGreaterThan(0)
  })
})

describe('the plan in the page', () => {
  it('is begun, filled, ticked by what is there, and taken apart again', async () => {
    const { studio, el, press, change, labelled } = await paned([LATCH, WALL])
    studio.pick([])
    press('Begin a plan')
    change('Add a part', 'Latches, Hinges')
    expect(studio.doc.scene.plan).toEqual({ parts: { Latches: [], Hinges: [] } })
    expect(labelled('Latches: it is there')).toBeTruthy()
    press('Hinges: still to be made')
    change('What Hinges became', 'Wall')
    expect(studio.doc.scene.plan.parts.Hinges).toEqual(['Wall'])
    expect(el.textContent).toContain('2 of 2 there')
    press('Take Hinges out of the plan')
    change('What it is meant for', 'game')
    expect(studio.doc.scene.plan).toEqual({ level: 'game', parts: { Latches: [] } })
    expect(el.textContent).toContain('7 more for such a thing')
  })

  it('tells what the model still wants, and picks what that is about', async () => {
    const { studio, el, press, draw } = await paned([LATCH, WALL])
    studio.pick([])
    press('Begin a plan')
    press('What does it still want?')
    await vi.waitFor(() => (draw(), expect(el.textContent).toContain('What it still wants')))
    expect(el.textContent).toMatch(/even colour/i)
  })
})
