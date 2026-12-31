// flow-start.js: the way in to the edge flow of a light body: from the sculpt or from its light body, whichever is picked. Where
// there is no light one yet it begins one, as one step: a body of its own over the sculpt, in the same place, whose faces have
// four corners and are the same on both sides where the sculpt is; or an empty one, for who lays all of its faces by hand.
import { hasBody } from '../ai/within.js'
import { change } from '../doc/edit.js'
import { lightsIn, seenAs, withLight } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { Beneath, sculptOf, shows } from './beneath.js'
import { FACES } from './flowing.js'
import { worked } from './pairing.js'

const holdsBodies = (object) => hasBody(object) || Boolean(object.children?.some(holdsBodies))

// lightHere is the light body that is picked, or the first one of the sculpt that is; null where there is none.
export function lightHere(scene, name) {
  const { object } = find(scene, name)
  if (sculptOf(scene, object) && !object.high) return name
  return lightsIn(scene).find(({ of }) => of.includes(name))?.object.name ?? null
}

// canStart says whether what is picked is a sculpt or lies over one.
export const canStart = (studio) => studio.objects.length === 1 && holdsBodies(studio.objects[0]) && !studio.busy

// begun is a scene with a new light body over an object: { scene, name }. alike says that both its sides are to be the same.
export function begun(scene, high, { alike = false, empty = false } = {}) {
  const made = withLight(scene, high, { flow: { faces: FACES, ...(alike ? { mirror: ['x'] } : {}) } })
  const next = empty ? change(made.scene, made.name, { modifiers: null, points: [], faces: [] }) : made.scene
  return { scene: seenAs(next, [{ object: find(next, made.name).object, of: [high] }], 'both'), name: made.name }
}

// openFlow has the light body be worked on over its sculpt: with lines, or with empty by laying faces.
export async function openFlow(studio, { empty = false } = {}) {
  studio.must()
  const [picked] = studio.picked
  const part = empty ? 'lay' : 'flow'
  let light = lightHere(studio.scene, picked)
  if (!light) {
    const own = await worked(studio, `Lay a light mesh over ${picked}`, async (scene) => begun(scene, picked, { alike: (await new Beneath(studio, null, picked).whole()).isEven(0), empty }))
    if (!own) return
    light = own.name
  } else {
    const over = sculptOf(studio.scene, find(studio.scene, light).object)
    // Whoever hid one of the two sees both again.
    if (![light, over].every((name) => shows(studio.scene, name))) studio.edit('Show both', (scene) => seenAs(scene, [{ object: find(scene, light).object, of: [over] }], 'both'))
  }
  studio.pick([light])
  studio.ways.go('mesh')
  studio.ways.change({ part })
}

export const FLOW_COMMANDS = [
  { id: 'edge-flow', title: 'Draw the edge flow…', icon: 'way-flow', when: (s) => Boolean(s.doc) && !s.readOnly && canStart(s), run: (s) => openFlow(s) },
  { id: 'lay-light', title: 'Lay a light mesh by hand…', icon: 'lay-quad', when: (s) => Boolean(s.doc) && !s.readOnly && canStart(s) && !lightHere(s.scene, s.picked[0]), run: (s) => openFlow(s, { empty: true }) },
]
