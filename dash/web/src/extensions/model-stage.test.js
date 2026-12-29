// What Model's view draws, and when. A picture takes long where there is no graphics card, so nothing is drawn anew that is
// there already, and what moves is drawn smaller once a machine shows that it is slow. The painter, which needs WebGL, is a
// stand-in that writes down what it is told to draw, and the frames of the browser come when a test says so.
import { afterEach, expect, it, vi } from 'vitest'
import { change, remove } from '../../../extensions/model/doc/edit.js'
import { addShape } from '../../../extensions/model/view/add.js'
import { newSize } from '../../../extensions/model/view/spot.js'
import { Stage } from '../../../extensions/model/view/stage.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { project, serve, worker } from './model-kit.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const LAMP = {
  forge_model: 1,
  objects: [
    { name: 'Foot', shape: 'box' },
    { name: 'Shade', shape: 'sphere', position: [0, 1, 0] },
    { name: 'Cut', join: 'subtract', position: [3, 0, 0], children: [{ name: 'Block', shape: 'box' }, { name: 'Hole', shape: 'cylinder', radius: 0.2, height: 3 }] },
  ],
  clips: { nod: { length: 1, tracks: { Shade: { rotation: [[0, [0, 0, 0]], [1, [0, 0, 30]]] } } } },
}

afterEach(() => vi.unstubAllGlobals())

// opened is a model in the view of a machine: frame(ms) has the browser come round after so long, still(ms) lets it come
// round until the view asks for no more, drew() is what was drawn since it was asked last, and size() gives the page
// another size.
async function opened({ soft = false, webgl = true, files = {} } = {}) {
  let [now, asked, log] = [0, [], []]
  vi.stubGlobal('requestAnimationFrame', (run) => asked.push(run))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const lab = project({ 'models/lamp/scene.json': JSON.stringify(LAMP), ...files })
  serve(lab)
  Object.assign(lab.bridge, { worker })
  const studio = new Studio(lab.bridge)
  const el = document.createElement('div')
  const sized = (clientWidth, clientHeight) => {
    for (const [side, value] of Object.entries({ clientWidth, clientHeight })) Object.defineProperty(el, side, { value, configurable: true })
  }
  sized(800, 600)
  const stage = new Stage(studio, el)
  let taken = 0
  const painter = {
    soft,
    programs: 0,
    pace: { each: 0 },
    size() {},
    show(world, _eye, { small }, moved) {
      Object.assign(painter, { programs: 5, last: world })
      taken = 0
      log.push(`${small ? 'small' : 'whole'}${moved ? '' : ', turned'}`)
    },
    mark(world, { picked, pointed }) {
      if (painter.last !== world) return false
      log.push(`marks ${[picked, pointed].map((names) => names.join('+') || 'none').join(' and ')}`)
      return true
    },
    settle: (_world, _eye, _options, _budget, most) => (log.push('finer'), (taken = Math.min(taken + 4, most))),
    warming: () => ['light', 'programs', 'picture'].map((what) => async () => void log.push(`warm: ${what}`)),
  }
  if (webgl) Object.assign(stage, { painter, problem: null })
  studio.stage = stage
  await studio.start(SHOP)
  await studio.open('models/lamp')
  await studio.builder.ready(studio.scene)
  stage.fitTo()
  const frame = (ms = 16) => {
    now += ms
    const all = asked
    asked = []
    for (const run of all) run(now)
  }
  const still = (ms = 16) => {
    for (let i = 0; stage.frame; i++) {
      if (i > 500) throw new Error('the view never rests')
      frame(ms)
    }
  }
  const drew = () => {
    const was = log
    log = []
    return was
  }
  const size = (...sides) => {
    sized(...sides)
    stage.fitTo()
    still()
  }
  return { studio, stage, painter, lab, frame, still, drew, size }
}
const finer = (list) => list.filter((one) => one === 'finer').length

it('lets a model be worked on where there is no WebGL: only the picture is missing', async () => {
  const { studio, stage, frame, still, drew } = await opened({ webgl: false })
  expect(stage.problem).toBeTruthy() // jsdom has none
  still()
  expect(stage.told.far).toBeGreaterThan(2) // the eye is where all of it would be seen
  studio.pick(['Shade'])
  still()
  studio.commit(change(studio.doc.scene, 'Shade', { position: [0, 2, 0] }), 'Move it up')
  still()
  expect(stage.world.matrixOf('Shade')[13]).toBe(2)
  studio.play(true)
  for (let i = 0; i < 6; i++) frame(200)
  studio.play(false)
  still()
  expect(drew()).toEqual([])
})

it('has something new fit where the view will be in a moment: in a model that opens, and while the eye flies', async () => {
  const { studio, stage, still } = await opened()
  const how = () => [newSize(studio), stage.middle(), stage.told.far]
  const soon = how() // before the model was drawn for the first time
  still()
  expect([soon, stage.fresh]).toEqual([how(), null])
  expect(soon[0]).toBe(2) // and not one metre, as in an empty model
  stage.go({ far: stage.eye.state.far / 10, target: [3, 0, 0] })
  const then = how()
  expect([!!stage.flight, stage.eye.state.far > 5]).toEqual([true, true])
  still()
  expect([then, stage.flight]).toEqual([how(), null])
  expect(then.slice(0, 2)).toEqual([0.2, [3, 0, 0]])
})

// room is how much of the view is free beside the objects, on the side where that is least: below 0 they are cut.
function room(stage, names = null) {
  const points = stage.world.pointsOf(names)
  const camera = stage.camera()
  let least = Infinity
  for (let i = 0; i < points.length; i += 3) {
    const [x, y] = stage.spot(points.slice(i, i + 3), camera)
    least = Math.min(least, x / stage.width, 1 - x / stage.width, y / stage.height, 1 - y / stage.height)
  }
  return least
}

it('shows all of a model in a page of another shape too, until somebody comes nearer', async () => {
  const { stage, still, size } = await opened()
  still()
  const { far } = stage.eye.state
  expect(room(stage)).toBeGreaterThan(0.05)
  size(260, 600)
  expect([room(stage) > 0.05, stage.eye.state.far > far * 1.5]).toEqual([true, true])
  stage.turn(200, 30) // who turns it still looks at all of it
  const { turn, lift } = stage.eye.state
  size(500, 200)
  expect(room(stage)).toBeGreaterThan(0.05)
  expect(stage.eye.state).toMatchObject({ turn, lift })
  stage.view('front')
  size(200, 500) // while the eye is on its way there
  expect([room(stage) > 0.05, stage.eye.state.turn]).toEqual([true, 0])
  for (const by of [() => stage.zoom(0.5), () => (stage.fit(), still(), stage.pan(40, 0))]) {
    by()
    const as = stage.eye.state
    size(600, 500)
    expect(stage.eye.state).toEqual(as)
    size(200, 500)
  }
})

it('goes on showing what the view was fitted to, in the model that one comes back to as well', async () => {
  const { studio, stage, still, size } = await opened()
  still()
  stage.fit(['Shade'])
  still()
  size(300, 600)
  const near = room(stage, ['Shade'])
  expect([near > 0.1, near < 0.2, room(stage) < 0]).toEqual([true, true, true])
  studio.turnTo('wall')
  await studio.open('models/lamp')
  await studio.builder.ready(studio.scene)
  size(600, 300)
  expect(room(stage, ['Shade'])).toBeGreaterThan(0.1)
  expect(room(stage)).toBeLessThan(0)
  studio.commit(remove(studio.doc.scene, ['Shade']), 'Delete Shade') // what is no longer there moves nothing
  still()
  const as = stage.eye.state
  size(300, 600)
  expect(stage.eye.state).toEqual(as)
})

it('leaves the view of an empty model where it was once the first thing is in it', async () => {
  const { studio, stage, still, size } = await opened({ files: { 'models/lamp/scene.json': JSON.stringify({ forge_model: 1, objects: [] }) } })
  still()
  addShape(studio, 'box')
  await studio.builder.ready(studio.scene)
  still()
  const as = stage.eye.state
  size(300, 600)
  expect(stage.eye.state).toEqual(as)
})

it('draws what is pointed at and picked over the picture that is there, which stays as fine as it was', async () => {
  const { studio, stage, still, drew } = await opened()
  still()
  expect(drew().slice(0, 2)).toEqual(['whole', 'finer'])
  const { done } = stage
  studio.over = 'Foot'
  stage.changed('picked')
  still()
  expect(drew()).toEqual(['marks none and Foot'])
  studio.pick(['Foot'])
  stage.see() // as the page does once it has drawn its lists
  still()
  expect(drew()).toEqual(['marks Foot and none'])
  expect(stage.done).toBe(done)
})

it('goes on getting finer from where it was when something is pointed at meanwhile', async () => {
  const { studio, stage, frame, still, drew } = await opened()
  for (let i = 0; finer(drew()) === 0 && i < 50; i++) frame()
  const { done } = stage
  studio.over = 'Shade'
  stage.changed('picked')
  frame()
  expect([stage.done, drew()]).toEqual([done, ['marks none and Shade']])
  still()
  expect(drew().every((one) => one === 'finer')).toBe(true)
})

it('draws the model anew for all that is another in it', async () => {
  const { studio, stage, still, drew } = await opened()
  const after = (change) => {
    still()
    drew()
    change()
    stage.see()
    still()
    return drew()[0]
  }
  expect(after(() => (studio.grid = !studio.grid))).toBe('whole, turned') // the shadows are as they were
  expect(after(() => (studio.mode = 'clay'))).toBe('whole')
  expect(after(() => studio.showClip('nod'))).toBe('whole')
  expect(after(() => (studio.time = 0.4))).toMatch(/^whole/)
  expect(after(() => stage.turn(20, 0))).toBe('whole, turned')
  expect(after(() => {})).toBe('marks none and none')
})

it('has a part of a join in the picture itself while it is picked', async () => {
  const { studio, stage, still, drew } = await opened()
  still()
  drew()
  studio.pick(['Hole'])
  still()
  expect(drew()[0]).toMatch(/^whole/)
  studio.pick(['Foot'])
  still()
  expect(drew()[0]).toMatch(/^whole/) // without it
  studio.pick(['Shade'])
  still()
  expect(drew()).toEqual(['marks Shade and none'])
  expect(stage.world.ghosts.children).toHaveLength(0)
})

it('draws the model anew when the last picture was one for somebody else', async () => {
  const { studio, painter, still, drew } = await opened()
  still()
  drew()
  painter.last = null
  studio.pick(['Foot'])
  still()
  expect(drew()[0]).toMatch(/^whole/)
})

it('draws what moves at half the size where that takes long, and whole once it stands still', async () => {
  const { stage, frame, still, drew } = await opened({ soft: true })
  still()
  drew()
  expect(stage.slow).toBe(false) // the first picture had its programs to make, and says nothing
  stage.turn(9, 0)
  frame()
  frame(130)
  expect(stage.slow).toBe(true)
  for (let i = 0; i < 3; i++) {
    stage.turn(9, 0)
    frame(40)
  }
  expect(drew()).toEqual(['whole, turned', 'small, turned', 'small, turned', 'small, turned'])
  still()
  expect(drew()).toEqual(['whole, turned', 'finer', 'finer', 'finer'])
  expect(stage.slow).toBe(false) // whole pictures are quick again
})

it('learns nothing from the first picture of a model, which has all of it to hand to the card', async () => {
  const { stage, painter, frame, still, drew } = await opened({ soft: true })
  painter.programs = 5 // those that it needs were made for the wall's small pictures
  frame()
  expect(drew()).toEqual(['whole'])
  frame(900)
  expect([stage.slow, stage.heavy]).toEqual([false, false])
  still()
  expect(drew()).toEqual(['finer', 'finer', 'finer'])
  stage.turn(9, 0)
  frame()
  frame(900)
  expect([stage.slow, stage.heavy]).toEqual([true, true])
})

it('gets no finer where one picture takes a quarter of a second', async () => {
  const slow = await opened({ soft: true })
  slow.still()
  slow.stage.turn(9, 0)
  slow.frame()
  slow.drew()
  slow.still(300)
  expect(slow.stage.heavy).toBe(true)
  expect(slow.drew()).toEqual([])
  // It was only busy with something else for a while.
  for (let i = 0; i < 6; i++) {
    slow.stage.turn(9, 0)
    slow.frame()
  }
  slow.still()
  expect(slow.stage.heavy).toBe(false)
  expect(slow.drew()).toContain('finer')
})

it('takes a graphics card for slow once three pictures in a row were late, for one may be late for any reason', async () => {
  const { stage, painter, frame, still, drew } = await opened()
  const turns = (...times) => {
    for (const ms of times) {
      stage.turn(9, 0)
      frame(ms)
    }
    return drew().map((one) => one.slice(0, 5))
  }
  still()
  drew()
  expect(turns(16, 300, 16, 300, 300, 16)).toEqual(Array(6).fill('whole'))
  expect(turns(90, 90, 90, 90)).toEqual(['whole', 'whole', 'small', 'small'])
  still()
  expect(drew().slice(0, 2)).toEqual(['whole, turned', 'finer'])
  expect(stage.slow).toBe(false)
  // One that draws at each picture for so long gets no finer, and tries again the next time.
  painter.pace.each = 300
  expect(turns(16)).toEqual(['whole'])
  still()
  expect([drew(), stage.heavy]).toEqual([['finer'], true])
  painter.pace.each = 2
  turns(16)
  still()
  expect([drew().length > 9, stage.heavy]).toEqual([true, false])
})

it('has the card made ready while the wall shows, step by step, and leaves it when a model is opened or it is ready', async () => {
  vi.stubGlobal('requestIdleCallback', (run) => run())
  const { studio, stage, painter, frame, drew } = await opened()
  const step = async () => {
    frame()
    await new Promise((done) => setTimeout(done))
  }
  studio.go('wall')
  frame()
  drew()
  let done = stage.warm()
  for (let i = 0; i < 3; i++) await step()
  await done
  expect(drew()).toEqual(['warm: light', 'warm: programs', 'warm: picture'])
  done = stage.warm()
  await step()
  await studio.open('models/lamp')
  await step()
  await done
  expect(drew().filter((one) => one.startsWith('warm'))).toEqual(['warm: light'])
  studio.go('wall')
  painter.programs = 7
  await stage.warm()
  await step()
  expect(drew().filter((one) => one.startsWith('warm'))).toEqual([])
})

it('stands still while the painter has other pictures to take, and is as the model is after that', async () => {
  const { studio, stage, still, drew } = await opened()
  still()
  drew()
  stage.rest(true)
  studio.commit(change(studio.doc.scene, 'Shade', { position: [0, 2, 0] }), 'Move it up')
  stage.changed()
  still()
  expect(drew()).toEqual([])
  stage.rest(false)
  still()
  expect(drew().slice(0, 2)).toEqual(['whole', 'finer'])
})

it('shows a picture on all that is made of its material once it has come, and another once its file has changed', async () => {
  vi.stubGlobal('createImageBitmap', async ({ size }) => ({ width: size }))
  const crate = { forge_model: 1, materials: { Oak: { map: 'art/oak.png' } }, objects: [{ name: 'Lid', shape: 'box', material: 'Oak' }, { name: 'Side', shape: 'box', material: 'Oak' }] }
  const { studio, stage, lab, still } = await opened({ files: { 'models/crate/scene.json': JSON.stringify(crate), 'art/oak.png': 'one', 'art/ash.png': 'one' } })
  await studio.open('models/crate')
  await studio.builder.ready(studio.scene)
  const look = (name) => stage.world.nodes.get(name)[0].mesh.material
  const shows = () => (still(), ['Lid', 'Side'].map((name) => look(name).map?.image.width ?? null))
  // comes waits until the view has something new to draw, by itself.
  const comes = () => vi.waitFor(() => expect(stage.frame).toBeTruthy())
  expect(shows()).toEqual([null, null])
  const { version } = look('Lid')
  await comes()
  expect(shows()).toEqual([3, 3])
  expect(look('Lid').version).toBeGreaterThan(version) // it is drawn by another program now
  lab.put('art/ash.png', 'of nothing here')
  await studio.reload()
  expect(stage.dirty).toBe(false)
  // The one before stands until the new one is there, so that nothing goes white for a moment.
  lab.put('art/oak.png', 'another')
  await studio.reload()
  expect(shows()).toEqual([3, 3])
  await comes()
  expect(shows()).toEqual([7, 7])
  await lab.bridge.files.remove({ folder: '.', path: 'art/oak.png' })
  await studio.reload()
  still()
  await comes()
  expect(shows()).toEqual([null, null])
  lab.put('art/oak.png', 'it is back')
  await studio.reload()
  still()
  await comes()
  expect(shows()).toEqual([10, 10])
})

it('shows a picture as it was saved last, though it was saved again while it was read', async () => {
  vi.stubGlobal('createImageBitmap', async ({ size }) => ({ width: size }))
  const crate = { forge_model: 1, materials: { Oak: { map: 'art/oak.png' } }, objects: [{ name: 'Lid', shape: 'box', material: 'Oak' }] }
  const { studio, stage, lab, still } = await opened({ files: { 'models/crate/scene.json': JSON.stringify(crate), 'art/oak.png': 'one' } })
  const { pictures } = studio
  const { bytesOf } = pictures
  let late = null
  pictures.bytesOf = async (path) => {
    const bytes = await bytesOf(path)
    if (!late) await (late = (lab.put('art/oak.png', 'another'), studio.reload()))
    return bytes
  }
  await studio.open('models/crate')
  await vi.waitFor(() => {
    still()
    expect(stage.world.nodes.get('Lid')[0].mesh.material.map?.image.width).toBe(7)
  })
})
