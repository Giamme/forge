// What a person does to the texture of one body in Model's page: which layer or mask a stroke goes to, and what they do with
// the tree of its layers. Each is one step in the file that can be read, and one to undo.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { partOf } from '../../../extensions/model/view/flat.js'
import { Inspector } from '../../../extensions/model/view/inspector.js'
import { html, render } from '../../../internal/extensions/kit/html.js'
import { LayerTree } from '../../../extensions/model/view/layer-tree.js'
import { fieldsOfLayer } from '../../../extensions/model/view/layers.js'
import { readThing } from '../../../extensions/model/paint/shelf.js'
import { Theirs } from '../../../extensions/model/view/theirs.js'
import { Stock } from '../../../extensions/model/view/stock.js'
import { opened } from './model-hand-kit.js'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const RUST = { kind: 'noise', name: 'Rust', color: '#8a4a22' }
const FILL = { kind: 'fill', color: '#112233' }
const plate = (more) => ({ name: 'Plate', shape: 'box', size: [1, 0.2, 1], ...more })
const HERE = [[380, 300], [420, 300]]

// textured is a body in the way for its texture, with the pane beside it.
async function textured(layers, { material = [RUST] } = {}) {
  const lab = await opened([plate({ material: 'steel', ...(layers ? { paint: { size: 256, layers } } : {}) }), { name: 'Twin', shape: 'box', material: 'steel' }], { way: 'paint', materials: { steel: { color: '#8899aa', size: 256, layers: material } } })
  const { studio } = lab
  const works = studio.texturing
  const el = document.body.appendChild(document.createElement('div'))
  const pane = new Inspector(studio, el, { of: () => null, shape: () => null }, { more() {}, rename() {} })
  pane.draw()
  return { ...lab, works, el, draw: () => pane.draw(), pick: (look, path, how) => works.pick([{ look, path }], how), paint: () => lab.own().paint, steel: () => studio.doc.scene.materials.steel, rows: () => (pane.draw(), el.querySelector('fd-tree').rows.map(({ id, title, depth, dim }) => [id, title, depth, ...(dim ? ['hidden'] : [])].join(' '))) }
}

describe('a stroke', () => {
  it('goes into the layer that looks as the brush does, and else into a new one over what is picked', async () => {
    const { paints, paint, ways, pick, rest } = await textured()
    await paints(HERE)
    await rest()
    await paints(HERE)
    ways.change({ color: '#00ff00' })
    await rest()
    await paints(HERE)
    expect(paint().layers.map(({ color, strokes }) => [color, strokes.length])).toEqual([['#c7382c', 2], ['#00ff00', 1]])
    // With the lower one picked the brush looks as that does, and goes on in it.
    pick(null, [0])
    expect(ways.set.paint.color).toBe('#c7382c')
    await rest()
    await paints(HERE)
    expect(paint().layers.map(({ strokes }) => strokes.length)).toEqual([3, 1])
    ways.change({ color: '#0000ff' })
    await rest()
    await paints(HERE)
    expect(paint().layers.map(({ color }) => color)).toEqual(['#c7382c', '#0000ff', '#00ff00'])
  })

  it('rubs out of the strokes that are picked, and of any other layer by a mask that begins with all of it', async () => {
    const { paints, paint, pick, rest, ways } = await textured([FILL])
    ways.change({ tool: 'erase' })
    pick(null, [0])
    await paints(HERE)
    expect(paint().layers).toEqual([{ ...FILL, mask: [{ by: 'strokes', full: true, strokes: [{ points: expect.any(Array), radius: expect.any(Number), erase: true }] }] }])
    ways.change({ tool: 'brush' })
    await rest()
    // The mask is picked now, so the brush puts some of the layer back.
    await paints(HERE)
    expect(paint().layers[0].mask[0].strokes.map(({ erase = false }) => erase)).toEqual([true, false])
  })

  it('on the mask of a layer of the material is of this body alone', async () => {
    const { paints, paint, pick, steel, studio } = await textured()
    pick('steel', [0], { masks: true })
    await paints(HERE)
    expect(steel().layers).toEqual([RUST])
    expect(paint()).toEqual({ masks: [{ layer: 'Rust', strokes: [{ points: expect.any(Array), radius: expect.any(Number) }] }] })
    await studio.back()
    expect(paint()).toBeUndefined()
  })

  it('with Shift goes on in a straight line from where the last one ended', async () => {
    const { paints, paint, rest } = await textured()
    await paints([[360, 300], [380, 300]])
    await rest()
    await paints([[440, 300]], { shiftKey: true })
    const [first, second] = paint().layers[0].strokes
    expect(second.points).toHaveLength(2)
    expect(second.points[0]).toEqual(first.points.at(-1))
  })

  it('breaks where it goes over a cut of the flat texture to somewhere else on the body, and is one step all the same', async () => {
    const { paint, ways, rest, studio } = await textured()
    const { hand, held } = ways
    // A square whose left half has the left of the body, and whose right half has what lies further on.
    const flat = { meet: (x, y) => ({ ...held.meet(x < 400 ? x - 20 : x + 60, y), flat: true, piece: x < 400 ? 0 : 1 }), metre: () => 0.0005, changed: () => {} }
    studio.flat = flat
    const sweep = () => {
      expect(hand.press({ x: 385, y: 300, flat }, {})).toBe(true)
      for (let x = 385; x <= 415; x += 5) hand.move(x, 300)
      hand.work()
    }
    sweep()
    hand.release()
    await hand.ending
    const { strokes } = paint().layers[0]
    expect(strokes).toHaveLength(2)
    const wide = ({ points }) => points.at(-1)[0] - points[0][0]
    const gap = strokes[1].points[0][0] - strokes[0].points.at(-1)[0]
    expect(Math.max(...strokes.map(wide))).toBeLessThan(gap)
    await rest()
    sweep()
    hand.release(true) // Escape takes both parts of it
    await vi.waitFor(() => expect(paint().layers[0].strokes).toHaveLength(2))
    await rest()
    await studio.back()
    expect(paint()).toBeUndefined()
  })

  it('is taken back by Escape while it is under way, and an undo right behind it takes it and not the one before', async () => {
    const { drag, paints, paint, key, ways, studio, rest } = await textured()
    await paints(HERE)
    await rest()
    drag(HERE, { up: false })
    expect(ways.busy).toBe(true)
    key('Escape')
    await ways.hand.ending
    expect([ways.busy, ways.way, paint().layers[0].strokes.length]).toEqual([false, 'paint', 1])
    await rest()
    drag(HERE)
    await studio.back()
    expect(paint().layers[0].strokes).toHaveLength(1)
  })

  it('is printed with the tip that the brush has, through a stencil, and a fill goes through that as well', async () => {
    const { studio, paints, paint, ways, rest } = await textured()
    const stock = new Stock(studio)
    const take = (kind, name) => stock.use(stock.list(kind).find((one) => one.name === name))
    take('tips', 'chalk')
    take('stencils', 'dots')
    await paints(HERE)
    const [{ stencil, strokes }] = paint().layers
    expect([stencil.kind, strokes[0].tip]).toEqual(['dots', { form: 'chalk', from: 'chalk' }])
    expect([stock.has({ kind: 'tips', one: { name: 'chalk', thing: { form: 'chalk' } } }), stock.keeps('stencils').thing.kind]).toEqual([true, 'dots'])
    await rest()
    ways.change({ tool: 'fill', scope: 'all' })
    await paints([[400, 300]])
    expect(paint().layers.at(-1)).toMatchObject({ kind: 'fill', mask: [{ by: 'pattern', pattern: { kind: 'dots' } }] })
    // The round tip is none, and a stencil is taken away by the press that gave it.
    take('tips', 'Round')
    take('stencils', 'dots')
    expect([ways.set.paint.tip, ways.set.paint.stencil]).toEqual([null, null])
  })

  it('says what to do where there is nothing to rub out', async () => {
    const { paints, ways, paint } = await textured()
    ways.change({ tool: 'erase' })
    await paints(HERE)
    expect([ways.told, paint()]).toEqual(['There is no paint on it yet to rub out', undefined])
  })
})

describe('the tree of layers', () => {
  const GROUP = { kind: 'group', name: 'Dirt', layers: [FILL, { ...FILL, color: '#445566' }] }

  it('has the paint on the body over its material, groups with what is in them, the uppermost first', async () => {
    const { rows, works } = await textured([GROUP, { ...FILL, name: 'Top', hidden: true }])
    expect(rows()).toEqual(['paint/1 Top 0 hidden', 'paint/0 Dirt 0', 'paint/0.1 All over 1', 'paint/0.0 All over 1', 'look0 steel 0', 'look0/0 Rust 1'])
    works.folded.add('paint/0')
    expect(rows()).toEqual(['paint/1 Top 0 hidden', 'paint/0 Dirt 0', 'look0 steel 0', 'look0/0 Rust 1'])
  })

  it('puts a layer where it is dropped, also into a group and from the material into the paint', async () => {
    const { works, paint, steel } = await textured([GROUP, { ...FILL, name: 'Top' }])
    works.moveTo({ ids: ['paint/1'], to: 'paint/0', where: 'into' })
    expect(paint().layers.map(({ name, layers }) => [name, layers.map((one) => one.name ?? one.color)])).toEqual([['Dirt', ['#112233', '#445566', 'Top']]])
    works.moveTo({ ids: ['paint/0.2'], to: 'paint/0.0', where: 'after' })
    expect(paint().layers[0].layers.map((one) => one.name ?? one.color)).toEqual(['Top', '#112233', '#445566'])
    works.moveTo({ ids: ['look0/0'], to: 'paint/0', where: 'before' })
    expect(paint().layers.map(({ name }) => name)).toEqual(['Dirt', 'Rust'])
    expect(steel().layers).toBeUndefined()
    expect(works.one).toMatchObject({ look: null, path: [1] })
  })

  it('has what is painted on a layer of the material for one body, and what one turns, go along with its name', async () => {
    const smart = { kind: 'group', name: 'Old', parameters: { Rust: { sets: 'Spots/opacity' } }, layers: [{ ...FILL, name: 'Spots' }] }
    const { works, paint, steel, pick, paints } = await textured([smart])
    pick('steel', [0], { masks: true })
    await paints(HERE)
    works.rename('look0/0', 'Old rust')
    expect([steel().layers[0].name, paint().masks[0].layer]).toEqual(['Old rust', 'Old rust'])
    works.rename('paint/0.0', 'Dots')
    expect(paint().layers[0].parameters).toEqual({ Rust: { sets: 'Dots/opacity' } })
    pick('steel', [0])
    works.drop()
    expect([steel().layers, paint().masks]).toEqual([undefined, undefined])
  })

  it('masks a layer by where another one is, which gets a name by it, and has those below to choose from', async () => {
    const { studio, works, paint, steel, pick, el, draw } = await textured([FILL, { ...FILL, name: 'Chips' }, { ...FILL, name: 'Over' }], { material: [{ kind: 'fill', color: '#aabbcc' }, RUST] })
    const tree = new LayerTree(studio, { ball: () => null })
    const offered = () => tree.menuToMask().find((one) => one?.title === 'By another layer')
    pick(null, [0])
    expect(offered().items.map(({ title }) => title)).toEqual(['Rust of steel', 'All over of steel'])
    pick(null, [1])
    expect(offered().items.map(({ title }) => title)).toEqual(['All over', 'Rust of steel', 'All over of steel'])
    await offered().items[0].run()
    expect(paint().layers.map(({ name, mask }) => [name, mask])).toEqual([['All over', undefined], ['Chips', [{ by: 'layer', name: 'All over' }]], ['Over', undefined]])
    await offered().items[2].run()
    expect([steel().layers[0].name, paint().layers[1].mask.at(-1).name]).toEqual(['All over', 'All over'])
    // Called otherwise it is still found, and the field offers what lies below.
    works.rename('paint/0', 'Coat')
    expect(paint().layers[1].mask[0].name).toBe('Coat')
    pick(null, [1], { masks: true })
    draw()
    el.querySelector('.of-layer .item .folder').click()
    draw()
    expect(el.querySelector('.of-layer fd-select[label="Name"]').options.map(({ value }) => value)).toEqual(['Coat', 'Rust', 'All over'])
    pick('steel', [0])
    expect(offered()).toBeUndefined() // nothing lies below the lowest
  })

  it('keeps what has its place on this body out of a material that others have as well', async () => {
    const { works, steel, paint } = await textured([{ kind: 'strokes', color: '#ff0000', strokes: [{ points: [[0, 0.1, 0]], radius: 0.1 }] }])
    expect(() => works.moveTo({ ids: ['paint/0'], to: 'look0', where: 'into' })).toThrow('has its place on this body alone')
    expect([steel().layers, paint().layers.length]).toEqual([[RUST], 1])
  })

  it('takes away, copies, groups, raises and hides what is picked, each as one step, and finds it again after an undo', async () => {
    const { works, paint, key, studio, pick } = await textured([{ ...FILL, name: 'A' }, { ...FILL, name: 'B' }, { ...FILL, name: 'C' }])
    const names = (list = paint().layers) => list.map((one) => (one.layers ? names(one.layers) : one.name))
    pick(null, [0])
    expect(key('ArrowUp', { altKey: true, code: 'ArrowUp' })).toBe(true)
    expect(names()).toEqual(['B', 'A', 'C'])
    expect(key('d', { ctrlKey: true })).toBe(true)
    expect([names(), works.one.path]).toEqual([['B', 'A', 'A 2', 'C'], [2]])
    works.pick([{ look: null, path: [1] }, { look: null, path: [2] }])
    works.group()
    expect([names(), works.one.path]).toEqual([['B', ['A', 'A 2'], 'C'], [1]])
    works.hide('paint/1')
    expect(paint().layers[1].hidden).toBe(true)
    expect(key('Delete')).toBe(true)
    expect(names()).toEqual(['B', 'C'])
    for (let i = 0; i < 5; i++) await studio.back()
    works.follow()
    expect([names(), works.places.map(({ path }) => path)]).toEqual([['A', 'B', 'C'], [[1]]])
  })
})

describe('what an AI shows of a texture', () => {
  it('is open before the person: the body, its layer or the mask of that, whatever was closed, and one map alone', async () => {
    const { studio, works, ways } = await textured([{ kind: 'group', name: 'Dirt', layers: [FILL, { ...FILL, name: 'Dust', mask: { by: 'edges' } }] }])
    studio.showMap = (map) => (studio.map = map)
    works.folded.add('paint/0')
    ways.go('objects')
    const theirs = new Theirs(studio)
    theirs.texture({ object: 'Plate', look: null, layer: '1.2', mask: true }, 'roughness')
    expect([ways.way, works.layer.name, works.masks, works.folded.size, studio.map]).toEqual(['paint', 'Dust', true, 0, 'roughness'])
    theirs.texture({ object: 'Plate', look: 'steel' }, null)
    expect([works.one, studio.map]).toEqual([expect.objectContaining({ look: 'steel', path: null }), null])
    // A layer that somebody took away meanwhile is none to pick, and a body that is gone opens nothing.
    theirs.texture({ object: 'Plate', look: null, layer: '4' }, null)
    expect(works.one).toBeNull()
    ways.go('objects')
    theirs.texture({ object: 'Nobody', look: null }, null)
    expect(ways.way).toBe('objects')
  })

  it('stays picked on a body that was not open for its texture until then', async () => {
    const { studio, works, draw } = await textured([FILL])
    studio.ways.go('objects')
    new Theirs(studio).texture({ object: 'Twin', look: 'steel', layer: '1', mask: true }, null)
    draw()
    expect(works.told).toEqual({ object: 'Twin', look: 'steel', layer: '1', name: 'Rust', mask: true })
  })
})

describe('a texture that takes its time', () => {
  it('is told of in the view until a small one is there, and not where it comes at once', async () => {
    const { studio, stage, rest } = await textured([FILL])
    const said = () => (stage.over.draw(), stage.over.el.querySelector('.making')?.textContent ?? null)
    await rest()
    let done
    studio.coats.make = () => new Promise((_, wrong) => (done = () => wrong(new Error('it went wrong'))))
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] })
    try {
      await studio.edit('Rust', (scene) => ({ ...scene, materials: { steel: { ...scene.materials.steel, layers: [RUST, { ...FILL, opacity: 0.5 }] } } }))
      stage.bring()
      expect(said()).toBeNull()
      vi.advanceTimersByTime(800)
      expect(said()).toBe('Making the texture of 2 objects…')
      studio.coats.waiting.clear()
      expect(said()).toBeNull()
    } finally {
      vi.useRealTimers()
      done?.()
    }
  })
})

describe('what is taken off the shelf', () => {
  const find = (stock, kind, name) => stock.list(kind).find((one) => one.name === name)

  it('comes between the layers where it is dropped, as one group that is folded, or takes the place of the material', async () => {
    const { studio, works, paint, own } = await textured([FILL])
    const stock = new Stock(studio)
    const concrete = find(stock, 'materials', 'bare concrete')
    stock.onRow(concrete, { to: 'paint/0', where: 'after' })
    expect(paint().layers.map(({ kind, name }) => name ?? kind)).toEqual(['bare concrete', 'fill'])
    expect(paint().layers[0].layers[0]).toMatchObject({ kind: 'fill', name: 'Base', color: concrete.look.color })
    expect([...works.folded]).toEqual(['paint/0'])
    stock.onRow(concrete, { to: 'look0', where: 'into' })
    expect(own().material).toBe('bare concrete')
  })

  it('comes into the model once, however often somebody takes it', async () => {
    const { studio } = await textured()
    const stock = new Stock(studio)
    const planks = find(stock, 'materials', 'old planks')
    for (const name of ['Plate', 'Twin', 'Plate']) stock.onBody(planks, name)
    expect(studio.doc.scene.objects.map(({ material }) => material)).toEqual(['old planks', 'old planks'])
    expect(Object.keys(studio.doc.scene.materials)).toEqual(['steel', 'old planks'])
    // One that somebody has changed in the model is theirs, and the other comes beside it.
    studio.edit('Darker', (scene) => ({ ...scene, materials: { ...scene.materials, 'old planks': { ...scene.materials['old planks'], roughness: 0.5 } } }))
    stock.onBody(planks, 'Twin')
    expect(studio.doc.scene.objects.map(({ material }) => material)).toEqual(['old planks', 'old planks 2'])
  })

  it('masks the layer that it is let go of on, and says what to do where none is picked', async () => {
    const { studio, paint, pick } = await textured([FILL])
    const stock = new Stock(studio)
    const edges = find(stock, 'masks', 'Edges')
    expect(() => stock.use(edges)).toThrow('Pick the layer first')
    stock.onRow(edges, { to: 'paint/0', where: 'on' })
    expect(paint().layers[0].mask).toMatchObject([{ by: 'edges' }])
    pick(null, [0])
    stock.use(find(stock, 'masks', 'Hollows'))
    expect(paint().layers[0].mask.map(({ by }) => by)).toEqual(['edges', 'hollows'])
  })

  it('is a tip for the brush wherever it is let go of, and a stencil for the layer that it is let go of on', async () => {
    const { studio, paint, ways, paints } = await textured([FILL])
    const stock = new Stock(studio)
    await paints(HERE)
    stock.onRow(find(stock, 'tips', 'chalk'), { to: 'paint/0', where: 'on' })
    expect([ways.set.paint.tip.form, paint().layers[0]]).toEqual(['chalk', FILL])
    for (const to of ['paint/0', 'paint/1']) stock.onRow(find(stock, 'stencils', 'dots'), { to, where: 'on' })
    const [fill, strokes] = paint().layers
    expect([fill.mask, strokes.stencil?.kind, strokes.mask]).toEqual([[{ by: 'pattern', pattern: expect.objectContaining({ kind: 'dots' }) }], 'dots', undefined])
  })

  it('goes to the body that it is dropped on, whichever is painted', async () => {
    const { studio } = await textured()
    const stock = new Stock(studio)
    stock.onBody(find(stock, 'materials', 'brass'), 'Twin')
    expect(studio.doc.scene.objects.map(({ material }) => material)).toEqual(['steel', 'brass'])
    expect(() => stock.onBody(find(stock, 'masks', 'Edges'), 'Twin')).toThrow('Twin is not the body that is painted')
  })
})

describe('a formula', () => {
  it('begins with one that reads, says below it why another does not, and keeps what was typed', async () => {
    const { studio, works, paint, pick } = await textured([FILL])
    const tree = new LayerTree(studio, { ball: () => null })
    await tree.add('formula', 'Formula')
    expect(paint().layers[1]).toMatchObject({ kind: 'formula' })
    const begun = paint().layers[1].formula
    pick(null, [1])
    const el = document.createElement('div')
    const draw = () => render(html`${fieldsOfLayer(works.layer, { own: works.placeOf('paint/1'), of: 'f', studio, put: (layer) => works.write(null, 'Formula', (list) => ({ layers: list.with(1, layer), paths: [[1]] })) })}`, el)
    const type = (words) => {
      draw()
      const area = el.querySelector('.formula textarea')
      area.value = words
      area.dispatchEvent(new Event('change'))
      draw()
      return area
    }
    expect([type('noise(x').value, el.querySelector('.formula .wrong').textContent]).toEqual(['noise(x', expect.stringContaining('does not read')])
    expect(paint().layers[1].formula).toBe(begun)
    type('wave(x * 4)')
    expect([paint().layers[1].formula, el.querySelector('.formula .wrong')]).toEqual(['wave(x * 4)', null])
  })

  it('and any other layer that the menu offers can be put on as it is', async () => {
    const { studio, paint } = await textured()
    const tree = new LayerTree(studio, { ball: () => null })
    const titles = (menu) => menu.flatMap((one) => (one?.items ? titles(one.items) : one ? [one.title] : []))
    const all = titles(tree.menuToAdd())
    expect(all).toEqual(expect.arrayContaining(['Formula', 'Blur', 'Sharpen', 'Adjust']))
    expect(all.filter((title) => ['Clone', 'Smudge'].includes(title))).toEqual([])
    for (const kind of ['blur', 'sharpen', 'adjust', 'dots']) await tree.add(kind, kind)
    expect(paint().layers.map(({ kind }) => kind)).toEqual(['blur', 'sharpen', 'adjust', 'dots'])
  })
})

describe('what is put on the shelf', () => {
  const smart = { kind: 'group', name: 'Dirt', parameters: { Much: { sets: 'Dust/opacity' }, Red: { sets: 'Marks/opacity' } }, layers: [{ ...FILL, name: 'Dust', opacity: 0.5, mask: [{ by: 'hollows' }, { by: 'strokes', strokes: [{ points: [[0, 0, 0.5]], radius: 0.1 }] }] }, { kind: 'strokes', name: 'Marks', color: '#ff0000', strokes: [{ points: [[0, 0, 0.5]], radius: 0.1 }] }] }

  it('is a group as a material, without what has its place on this body and what turned that', async () => {
    const { studio, pick } = await textured([smart])
    const stock = new Stock(studio)
    pick(null, [0])
    const { name, thing, less } = stock.keeps('materials')
    expect([name, less, Object.keys(thing.parameters)]).toEqual(['Dirt', true, ['Much']])
    expect(thing.layers).toMatchObject([{ name: 'Dust', mask: [{ by: 'hollows' }] }])
    expect(() => readThing('material', { name, thing })).not.toThrow()
  })

  it('is the whole look of a body where nothing is picked, or its material alone, and the mask of a layer', async () => {
    const { studio, pick } = await textured([{ ...FILL, name: 'Dust', mask: { by: 'edges' } }], { material: [{ ...FILL, name: 'Rust' }] })
    const stock = new Stock(studio)
    const names = () => stock.keeps('materials').thing.layers.map(({ name }) => name)
    expect([names(), stock.keeps('masks')]).toEqual([['Rust', 'Dust'], null])
    pick('steel', [])
    expect(names()).toEqual(['Rust'])
    pick(null, [0])
    expect(stock.keeps('masks')).toMatchObject({ name: 'Dust mask', thing: [{ by: 'edges' }], less: false })
  })
})

describe('the fields of a layer that adjusts', () => {
  it('have a curve that stays within its square and never goes back, and colours each with its place', async () => {
    const { studio, works, paint, pick } = await textured([FILL, { kind: 'adjust', curve: [[0, 0], [0.5, 0.5], [1, 1]], gradient: [[0, '#000000'], [1, '#ffffff']] }])
    pick(null, [1])
    const el = document.createElement('div')
    const draw = () => render(html`${fieldsOfLayer(works.layer, { own: works.placeOf('paint/1'), of: 'x', studio, put: (layer, live) => works.write(null, 'Tones', (list) => ({ layers: list.with(1, layer), paths: [[1]] }), { live }) })}`, el)
    draw()
    const [, middle] = el.querySelectorAll('.outline .point')
    middle.dispatchEvent(new Event('focus'))
    for (let i = 0; i < 9; i++) {
      draw()
      el.querySelectorAll('.outline .point')[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }))
    }
    expect(paint().layers[1].curve[1]).toEqual([1, 0.5])
    draw()
    el.querySelector('.ramp .fd-key').click()
    expect(paint().layers[1].gradient).toEqual([[0, '#000000'], [0.5, '#808080'], [1, '#ffffff']])
  })
})

describe('the flat texture', () => {
  it('has the rows of a sheet from above, all of it or one of its bytes as a grey', () => {
    const size = 2
    const data = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
    expect([...partOf({ data, size }, [0, 0, 2, 2])]).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 1, 2, 3, 4, 5, 6, 7, 8])
    expect([...partOf({ data, size }, [1, 0, 1, 2], 1)]).toEqual([14, 14, 14, 255, 6, 6, 6, 255])
  })
})
