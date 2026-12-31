// A model open in Model's view, with one body in a hand: what the tests of the ways to work begin with. The eye and the bodies
// are the real ones, only the painter is a stand-in: there is no WebGL here.
import { vi } from 'vitest'
import { press } from '../../../extensions/model/view/commands.js'
import { Stage } from '../../../extensions/model/view/stage.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { Ways } from '../../../extensions/model/view/ways.js'
import { project, serve, worker } from './model-kit.js'

// opened is a model in a view of 800 by 600, with its body picked and looked at from the front. frame() has the view come
// round once, and rest() until all is made that is wanted.
export async function opened(objects, { way = null, readOnly = false, ...more } = {}) {
  let [asked, now] = [[], 0]
  vi.stubGlobal('requestAnimationFrame', (run) => asked.push(run))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const path = 'models/thing/scene.json'
  const lab = project({ [path]: `${JSON.stringify({ forge_model: 1, objects, ...more }, null, 2)}\n` })
  serve(lab)
  Object.assign(lab.bridge, { worker })
  const toasts = []
  lab.bridge.ui.toast = async ({ title, description }) => void toasts.push([title, description].filter(Boolean).join('. '))
  const studio = new Studio(lab.bridge, { readOnly })
  const el = document.createElement('div')
  for (const [side, value] of [['clientWidth', 800], ['clientHeight', 600]]) Object.defineProperty(el, side, { value, configurable: true })
  const stage = new Stage(studio, el)
  // Drawing is what has three.js know where all stands.
  const show = ({ three }) => (three.updateMatrixWorld(), stage.camera().updateMatrixWorld())
  const painter = { soft: false, programs: 0, pace: { each: 0 }, patch() {}, size() {}, show, mark: () => true, settle: (_world, _eye, _options, _budget, most) => most, warming: () => [] }
  Object.assign(stage, { painter, problem: null })
  studio.stage = stage
  studio.ways = new Ways(studio)
  await studio.start({ id: 'shop', name: 'Shop', root: '/home/ada/shop' })
  await studio.open('models/thing')
  await studio.builder.ready(studio.scene)
  stage.fitTo()
  const frame = () => {
    const all = asked
    asked = []
    now += 16
    all.forEach((run) => run(now))
  }
  const rest = async () => {
    await studio.ways.hand?.ending
    for (let i = 0; i < 200; i++) {
      await Promise.all(studio.builder.waiting.values())
      await Promise.resolve()
      frame()
      if (!studio.builder.waiting.size && !stage.frame && i > 2) return
    }
    throw new Error('the view never rests')
  }
  await rest()
  stage.turnTo?.({ turn: 0, lift: 0 })
  studio.pick([objects[0].name])
  Object.assign(studio.ways.set.sculpt, { size: 90 })
  if (way) studio.ways.go(way)
  await rest()
  studio.ways.held?.ready(true)
  const { ways } = studio
  const event = (keys = {}) => ({ pointerType: 'mouse', pressure: 0.5, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...keys })
  // drag goes from place to place in the view with a button down; without `up` it stays down.
  const drag = (places, { up = true, ...keys } = {}) => {
    ways.press({ x: places[0][0], y: places[0][1] }, event(keys), 0)
    for (const [x, y] of places.slice(1)) {
      ways.move(null, event(keys), () => ({ x, y }))
      frame()
    }
    if (up) ways.release(false)
  }
  // paints is a drag with paint, until the stroke is written down: where the texture itself is under the brush that takes a
  // moment.
  const paints = async (places, keys) => {
    drag(places, keys)
    await ways.hand.ending
  }
  const key = (name, more_ = {}) => press(studio, { key: name, code: name.length === 1 ? `Key${name.toUpperCase()}` : name, ...event(), ...more_ })
  const kept = async () => (await studio.doc.settled?.(), await studio.doc.saved, lab.scene('thing').objects[0])
  return { ...lab, studio, stage, ways, drag, paints, key, rest, frame, toasts, kept, path, own: () => studio.doc.scene.objects[0] }
}
