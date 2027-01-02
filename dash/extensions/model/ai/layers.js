// layers.js: the tools with which an AI works on textures as somebody does in the Texture workspace: the layers of a material
// or of the paint on one body as a stack, masks, the brush in a hand, and the shelf of smart materials and masks. What they
// write is what the page writes.
import { adriftIn } from '../doc/check.js'
import * as edit from '../doc/edit.js'
import { readStrictly } from '../doc/fields.js'
import { MATERIAL, READY } from '../doc/looks.js'
import { EMPTY, find, kindOf } from '../doc/scene.js'
import { MASK, PAINTED, PAINTS, readPaint } from '../paint/fields.js'
import { fullAs, isStroked, strokesAt, withStrokes } from '../paint/hand.js'
import { PLACED } from '../paint/masks.js'
import { KINDS, layerFrom, maskFrom, materialFrom, partIn, partOf, stencilFrom, tipFrom } from '../paint/shelf.js'
import { followed, letGo, parameterOf, parametersOf, turned } from '../paint/smart.js'
import * as stack from '../paint/stack.js'
import { STROKE } from '../paint/strokes.js'
import { bared, hidSay } from './look.js'
import { readOnto, setOnto } from './onto.js'
import { layersSay, maskSaid, pathsIn, reached, spotOf } from './paint.js'
import { frameOf, intoBody } from './within.js'
import { clip, count, listed, lookSay, turnsSay } from './words.js'

const { at, rowsOf, saidOf, titleOf } = stack

const listOf = (value) => (value === undefined || value === null ? [] : [value].flat())
const without = (value, ...keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))
const said_ = (value) => Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const rowsSay = (layers) => rowsOf(layers, { up: true }).map((row) => `${row.said} ${titleOf(row.layer)}`).join(', ') || 'it has none yet'
const TITLES = { move: 'Move', group: 'Group', ungroup: 'Ungroup', hide: 'Hide', show: 'Show', rename: 'Rename', duplicate: 'Double', drop: 'Drop' }
const STROKING = { paint: 'Paint', erase: 'Rub out', clone: 'Clone', smudge: 'Smudge', blur: 'Blur', sharpen: 'Sharpen' }

export function layerTools({ desk, seen, taken, tell, known, nothing, called }, { near, tellNear, finds, whereNot, seenWith, seenIn, wearing, must }) {
  // ---- which layers are meant

  // stackOn is the stack of layers that a call is about: of a material, of the paint on one object, or, where it says neither,
  // the one that the person has before them: { look, object, user, whose, layers(scene), write(scene, layers, names) }. user is
  // what they have picked in it, as Studio.sayPicked writes it down.
  function stackOn(bench, scene, { material, object }) {
    let user = null
    if (material === undefined && object === undefined) {
      user = bench.picked?.texture
      if (!user) throw new Error('say whose layers: material, or object for the paint on one body')
      if (user.look && scene.materials[user.look]) material = user.look
      else object = user.object
    }
    if (material !== undefined && object !== undefined) throw new Error('material and object are two stacks of layers: say one of them')
    if (material !== undefined) {
      const look = Object.keys(scene.materials).find((one) => one.toLowerCase() === String(material).trim().toLowerCase())
      if (!look) throw new Error(`there is no material called ${material}: the scene has ${Object.keys(scene.materials).join(', ') || 'none'}`)
      return { look, object: null, user, whose: `the material ${look}`, layers: (of) => of.materials[look].layers ?? [], write: (of, layers, names) => edit.relayered(of, look, layers, names) }
    }
    const [name] = known(scene, [object])
    return {
      look: null,
      object: name,
      user,
      whose: `the paint on ${name}`,
      layers: (of) => find(of, name).object.paint?.layers ?? [],
      write(of, layers, names = {}) {
        const next = { ...without(find(of, name).object.paint ?? {}, 'layers'), ...(layers.length ? { layers: followed({ layers }, names).layers } : {}) }
        return edit.change(of, name, { paint: next.layers || next.masks ? next : null })
      },
    }
  }

  // layerOf is the path of the layer that a call means, or of the one that the person has picked.
  function layerOf(of, layers, said = of.user?.layer) {
    if (said === undefined) throw new Error(`say which layer of ${of.whose}: ${rowsSay(layers)}`)
    return pathsIn(layers, said, of.whose)[0]
  }

  // shownOn is the body on which a stack is looked at, and how much of it each layer is on.
  async function shownOn(bench, scene, of) {
    if (of.object) {
      const shows = await seenWith(bench, scene, [of.object])
      must(bench, [of.object])
      return { name: of.object, covers: bench.coats.coversOf(find(shows, of.object).object).paint }
    }
    const bodies = wearing(bench, await seenIn(bench, scene, of.look), of.look)
    must(bench, bodies.map((one) => one.name))
    const own = bodies.find(({ name }) => name === of.user?.object) ?? bodies.reduce((a, b) => (a && a.long >= b.long ? a : b), null)
    return { name: own?.name ?? null, covers: own?.covers ?? null }
  }

  // told answers a change of a stack: its layers as they are now, and how the body looks.
  async function told(bench, doc, done, of, { head = [], look = true } = {}) {
    const layers = of.layers(doc.scene)
    const { name, covers } = await shownOn(bench, doc.scene, of)
    const lines = [...(done ? [] : [nothing]), ...head, ...(layers.length ? [`The layers of ${of.whose}, from the lowest up:`, ...layersSay(layers, covers)] : [`There are no layers on ${of.whose}.`]), ...adriftIn(doc.scene).filter((one) => (of.look ? one.material === of.look : one.object === of.object)).map((one) => one.say), ...(name ? [] : ['Nothing is made of it yet.'])]
    return tellNear(bench, doc, done, { head: lines, look: look && Boolean(done), name })
  }

  // maskShown is a body in black and white, white being where the mask of a layer lets it through: a canvas or null.
  async function maskShown(bench, scene, of, path, name) {
    if (!name || !bench.painter) return null
    const only = (layers, [i, ...rest]) => {
      const [below, own] = [layers.slice(0, i), layers[i]]
      if (rest.length) return [...below, { kind: 'group', ...(own.scale ? { scale: own.scale } : {}), layers: only(own.layers, rest) }]
      const { mask, select } = own
      return [...below, { kind: 'fill', color: '#000000', height: 0, alpha: 1 }, { kind: 'fill', color: '#ffffff', height: 0, ...(mask ? { mask } : {}), ...(select ? { select } : {}) }]
    }
    const list = only(of.layers(scene), path)
    const paint = find(scene, name).object.paint ?? {}
    // Paint of the body itself lies over its material.
    const other = of.look
      ? edit.withLook(edit.change(scene, name, { paint: null }), of.look, { ...without(scene.materials[of.look], 'parameters'), layers: list })
      : edit.change(scene, name, { paint: { ...paint, layers: list } })
    await bench.seen(other)
    const canvas = await near(bench, other, name, false, null, { map: 'colour' })
    await bench.seen(scene)
    return canvas
  }

  // ---- the shelf

  // thingFrom is what somebody wants to keep: a material of the scene, layers as a material of their own, the mask or the stencil
  // of a layer, or what they write down.
  function thingFrom(bench, scene, kind, { material, object, layer, thing }) {
    if (thing !== undefined) return thing
    if (kind === 'tip') throw new Error('a tip is written down: thing { "form": "bristle", "scatter": 0.3 }')
    if (kind === 'part') {
      if (object === undefined) throw new Error('object says what is kept: an object, or a group with all in it')
      return partOf(scene, known(scene, [object])[0])
    }
    const of = stackOn(bench, scene, { material, object })
    if (kind === 'material' && of.look && layer === undefined) return without(scene.materials[of.look], 'from')
    const layers = of.layers(scene)
    if (kind === 'material' && layer === undefined) return { layers }
    const own = at(layers, layerOf(of, layers, layer))
    if (kind === 'stencil') {
      if (!own.stencil) throw new Error(`the layer ${titleOf(own)} has no stencil`)
      return own.stencil
    }
    if (kind === 'material') return own.kind === 'group' ? without(own, 'kind', 'name', 'from', 'opacity', 'blend', 'mask', 'only', 'hidden') : { layers: [without(own, 'hidden')] }
    const masks = listOf(own.mask)
    if (!masks.length) throw new Error(`the layer ${titleOf(own)} has no mask`)
    return masks.length === 1 && masks[0].by === 'group' ? without(masks[0], 'by', 'how', 'name', 'from') : { masks }
  }

  // linked has the part of a model that somebody kept be the thing on the shelf, so that it says where it is from and has the
  // parameters which it got there.
  async function linked(bench, doc, own, { material, object, layer }) {
    const of = stackOn(bench, doc.scene, { material, object })
    const done = await bench.change(doc, `${of.look ?? of.object}: ${own.name} of the shelf`, (scene) => {
      if (own.kind === 'material' && of.look && layer === undefined) return edit.withLook(scene, of.look, materialFrom(own))
      const layers = of.layers(scene)
      if (layer === undefined && !of.user?.layer) return scene
      const path = layerOf(of, layers, layer)
      const { parameters } = own.thing
      if (own.kind === 'mask') return of.write(scene, stack.change(layers, path, { mask: [maskFrom(own)] }).layers)
      return at(layers, path).kind === 'group' ? of.write(scene, stack.change(layers, path, { from: own.name, ...(parameters ? { parameters } : {}) }).layers) : scene
    })
    if (!done) return null
    const whole = own.kind === 'material' && of.look && layer === undefined
    return `${whole ? of.whose[0].toUpperCase() + of.whose.slice(1) : `${own.kind === 'mask' ? 'The mask of layer' : 'Layer'} ${saidOf(layerOf(of, of.layers(doc.scene), layer))} of ${of.whose}`} of the model is that one from now on, with its parameters.`
  }

  // sampled is a scene that shows a thing of the shelf by itself: on a ball, a block and a cup, which have edges and hollows, or
  // on a board.
  function sampled(own, values) {
    const body = (name, more) => ({ name, material: 'Shown', ...more })
    const bodies = [body('Ball', { shape: 'sphere', radius: 0.25, position: [-0.58, 0.25, 0] }), body('Block', { shape: 'box', size: [0.42, 0.42, 0.42], bevel: 0.012, position: [0, 0.21, 0] }), body('Cup', { shape: 'lathe', profile: [[0, 0], [0.25, 0], [0.25, 0.09], [0.19, 0.12], [0.19, 0.3], [0.25, 0.33], [0.25, 0.42], [0.2, 0.42], [0.17, 0.34], [0.13, 0.2], [0, 0.18]], position: [0.6, 0, 0] })]
    const paper = { color: '#e9e6de', roughness: 0.8 }
    const board = (stroke, more) => [body('Board', { shape: 'box', size: [1.2, 0.8, 0.02], position: [0, 0.4, 0], paint: { size: 2048, layers: [{ kind: 'strokes', color: '#22313d', ...more, strokes: [stroke] }] } })]
    if (own.kind === 'part') return partIn(EMPTY, own).scene
    const { look, objects = bodies } = {
      material: () => ({ look: materialFrom(own, values) }),
      mask: () => ({ look: { color: '#9aa1a6', roughness: 0.55, layers: [{ kind: 'fill', color: '#b3402a', roughness: 0.8, mask: [maskFrom(own, values)] }] } }),
      tip: () => ({ look: paper, objects: board({ points: Array.from({ length: 13 }, (_, i) => [-0.45 + i * 0.075, 0.16 * Math.sin(i * 0.8), 0.01]), radius: 0.09, tip: tipFrom(own) }) }),
      stencil: () => ({ look: paper, objects: board({ points: [[-0.35, 0, 0.01], [0.35, 0, 0.01]], radius: 0.36, soft: 0.1 }, { stencil: stencilFrom(own) }) }),
    }[own.kind]()
    return { ...EMPTY, materials: { Shown: look }, objects: [{ name: 'Sample', children: objects }] }
  }

  const PLACED_AT = { project: 'of this project', mine: 'the user’s own', ready: 'ready' }
  const lineSay = (own) => `- ${own.name} (${PLACED_AT[own.place]})${own.about ? `: ${own.about}` : ''}${own.wrong ? `; cannot be used: ${own.wrong}` : own.parameters.length ? `; turns ${turnsSay(own.thing, own.kind === 'material' ? MATERIAL : undefined)}` : ''}`

  // ---- what can be done with the shelf, a function each. They take what the tool was called with, the bench and the shelf.

  const namedOf = ({ shelf, name, kind }) => {
    if (!name) throw new Error('name says which one: list has them all')
    return shelf.find(name, kind ?? null)
  }
  const pictureOf = async ({ bench, look }, own, values) => {
    if (!look || !bench.painter) return null
    const scene = sampled(own, values)
    await bench.seen(scene)
    const flat = ['tip', 'stencil'].includes(own.kind)
    const [{ name }] = scene.objects
    return taken(bench, scene, [{ caption: own.name, view: flat ? { turn: 0, lift: 0 } : { turn: 16, lift: 24 }, fit: [name] }], { fit: [name], only: true })
  }
  const TURNS = ['material', 'mask'] // the kinds that have parameters

  // turnedOn turns the parameters of a material, or of a group of layers, or lets it go from the shelf.
  async function turnedOn(input) {
    const { does, bench, model, material, object, layer, turn, look } = input
    if (does === 'turn' && !turn) throw new Error('turn says what: { "Wear": 0.7 }')
    const doc = await bench.doc(model)
    const of = stackOn(bench, doc.scene, { material, object })
    const whole = Boolean(of.look) && layer === undefined && !of.user?.layer
    const change = (own, table) => (does === 'turn' ? turned(own, turn, table) : letGo(own))
    const itsPath = (scene) => {
      const layers = of.layers(scene)
      const path = layerOf(of, layers, layer)
      if (at(layers, path).kind !== 'group') throw new Error(`layer ${saidOf(path)} (${titleOf(at(layers, path))}) has no parameters: a material has, and a group from the shelf; the tool mask turns those of a mask`)
      return path
    }
    const done = await bench.change(doc, does === 'turn' ? `Turn ${Object.keys(turn).join(', ')} of ${of.look ?? of.object}` : `Let ${of.look ?? of.object} go`, (scene) => {
      if (whole) {
        const next = change(scene.materials[of.look], MATERIAL)
        return same(next, scene.materials[of.look]) ? scene : edit.withLook(scene, of.look, next)
      }
      const [layers, path] = [of.layers(scene), itsPath(scene)]
      const next = stack.change(layers, path, { from: null, parameters: null, ...change(at(layers, path)) }).layers
      return same(next, layers) ? scene : of.write(scene, next)
    }, { names: () => (of.object ? [of.object] : []) }) // prettier-ignore
    const now = whole ? doc.scene.materials[of.look] : at(of.layers(doc.scene), itsPath(doc.scene))
    return told(bench, doc, done, of, { head: [does === 'turn' ? `Its parameters: ${turnsSay(now, whole ? MATERIAL : undefined)}.` : 'It says no more where it came from, and has no parameters: its layers are its own.'], look })
  }

  // givenTo makes objects of a material of the shelf, laidOver puts it as a group of layers over what is there.
  async function givenTo(users, own, { bench, doc, turn, look }) {
    let label = own.name
    const done = await bench.change(doc, `${own.name} on ${called(users)}`, (scene) => {
      const its = materialFrom(own, turn)
      // One of that name may be there and be something else by now.
      for (let i = 2; scene.materials[label] && !same(scene.materials[label], its); i++) label = `${own.name} ${i}`
      return edit.paint(scene.materials[label] ? scene : edit.withLook(scene, label, its), users, label)
    }, { names: () => users }) // prettier-ignore
    return told(bench, doc, done, stackOn(bench, doc.scene, { material: label }), { head: [`Material ${lookSay(doc.scene, label)}`], look })
  }
  async function laidOver(own, { bench, doc, material, object, turn, look }) {
    const of = stackOn(bench, doc.scene, { material, object })
    const { layer: group, lost } = layerFrom(own, turn)
    const done = await bench.change(doc, `${own.name} over ${of.look ?? of.object}`, (scene) => of.write(scene, stack.put(of.layers(scene), readPaint({ layers: [group] }).layers).layers), { names: () => (of.object ? [of.object] : []) })
    return told(bench, doc, done, of, { head: [`${own.name} lies over it as one group, all over until it gets a mask.`, ...(lost.length ? [`Not in it, as it is of a whole material: ${lost.join(', ')}.`] : [])], look })
  }

  // partTo puts a part into a model: on the surface of something, or at the middle of the model.
  async function partTo(own, { bench, doc, onto, look }) {
    let names = []
    let notes = []
    const how = onto === undefined ? null : readOnto(typeof onto === 'string' ? { object: onto } : onto, own.name)
    if (how) how.object = known(doc.scene, [how.object])[0]
    const done = await bench.change(doc, `Add ${own.name}`, async (scene) => {
      const made = partIn(scene, own, { strict: true })
      names = made.objects.map(({ name }) => name)
      notes = made.notes
      if (!how) return made.scene
      await bench.made(made.scene)
      const set = setOnto(made.scene, bench.builder, names, how)
      notes = [...notes, ...set.notes]
      return set.scene
    }, { names: () => names }) // prettier-ignore
    return done ? tell(bench, doc, done, { head: [`${names[0]} is in the model${how ? '' : ', at [0, 0, 0]: the tool attach sets it on something, once or many times'}.`, ...notes], look }) : nothing
  }

  const SHELVING = {
    list({ shelf, kind, find: words }) {
      const has = (own) => !words || words.toLowerCase().split(/\s+/).some((word) => `${own.name} ${own.about} ${own.tags.join(' ')}`.toLowerCase().includes(word))
      const out = (kind ? [kind] : Object.keys(KINDS)).flatMap((each) => {
        const all = shelf.list(each).filter(has)
        const plain = each === 'material' ? Object.keys(READY).filter((name) => !READY[name].layers && has({ name, about: '', tags: [] })) : []
        // Of everything at once only the names: of a kind alone, what each is and turns.
        return [
          ...(all.length ? [`${KINDS[each].label}:`, ...(kind || words ? all.map(lineSay) : [`  ${listed(all.map((own) => own.name), 60)}`])] : []),
          ...(plain.length ? [`${all.length ? 'And plain' : 'Plain'} materials, of one look all over, with nothing to turn:`, `  ${listed(plain, 60)}`] : []),
        ]
      })
      if (kind === 'part' || (!kind && !(words && out.length))) out.push('Ready parts (bolts, hinges, latches, lamps and more) are shapes: guide parts lists them.')
      return out.length ? [...out, ...(kind || words ? [] : ['kind or find tells more of some; do look shows one.'])].join('\n') : `The shelf has nothing ${words ? `for ${words}` : 'of that kind'}.`
    },

    async look(input) {
      const own = namedOf(input)
      return seen([lineSay(own), `kind ${own.kind}, id ${own.id}${own.tags.length ? `, tags ${own.tags.join(', ')}` : ''}. What it is:`, clip(JSON.stringify(own.thing), 6000)], await pictureOf(input, own, input.turn))
    },

    async save(input) {
      const { bench, shelf, kind, name, model, material, object, layer, thing, parameters, about, tags, place, replace } = input
      if (!kind || !name) throw new Error('save takes kind (material, mask, tip, stencil or part) and name')
      if (parameters && !TURNS.includes(kind)) throw new Error(`a ${kind} has no parameters: materials and masks have`)
      const scene = thing === undefined ? (await bench.doc(model, { reads: true })).scene : EMPTY
      let value = thingFrom(bench, scene, kind, { material, object, layer, thing })
      if (parameters) value = { ...(kind === 'mask' && (Array.isArray(value) || (value.by && value.by !== 'group')) ? { masks: value } : value), parameters }
      const there = replace ? shelf.list(kind).find((own) => own.place === place && own.name.toLowerCase() === name.trim().toLowerCase()) : null
      const { one: own } = await shelf.save(kind, { name, about: about ?? there?.about, tags: tags ?? there?.tags, thing: value }, { place, replace, by: bench.by })
      bench.tell(`Keep ${own.name} on the shelf`, {})
      // What it was made from is that thing of the shelf from now on, with its parameters.
      const is = thing === undefined && !['stencil', 'part'].includes(kind) ? await linked(bench, await bench.doc(model), own, { material, object, layer }) : null
      const said = JSON.stringify(own.name)
      const use = { material: `material ${said} gives it to any object, in any model${place === 'mine' ? ' of any project' : ''}`, mask: `the tool mask with mask ${said} puts it on a layer`, tip: `brush with tip ${said} paints with it`, stencil: `brush with stencil ${said} paints through it`, part: `shelf with do put, kind part and name ${said} puts it into any model, and with onto on the surface of something` }[kind]
      const bare = TURNS.includes(kind) && !own.parameters.length
      return seen([`${own.name} is on the shelf, ${PLACED_AT[place]}: ${use}.`, lineSay(own), ...(is ? [is] : []), ...(bare ? ['It turns nothing yet: save it again with replace and parameters { "Wear": { "sets": "Paint/mask/1/from" } }, and the user gets a slider for each.'] : [])], await pictureOf(input, own))
    },

    async remove(input) {
      const { bench, shelf } = input
      const own = namedOf(input)
      await shelf.remove(own.id, { by: bench.by })
      bench.tell(`Take ${own.name} off the shelf`, {})
      return `${own.name} is off the shelf. Models that use it keep what they have. undo brings it back.`
    },

    async rename(input) {
      const { bench, shelf, to, about, tags } = input
      const own = namedOf(input)
      const more = said_({ name: to, about, tags })
      if (!Object.keys(more).length) throw new Error('rename takes to, its new name, or about, or tags')
      const { one: next } = await shelf.rename(own.id, more, { by: bench.by })
      bench.tell(`Rename ${own.name} on the shelf`, {})
      return `It is there as:\n${lineSay(next)}`
    },

    async put(input) {
      const { bench, model, material, object, objects, onto } = input
      const doc = await bench.doc(model)
      const own = namedOf(input)
      const said = JSON.stringify(own.name)
      if (own.kind === 'part') return partTo(own, { ...input, doc })
      if (onto !== undefined) throw new Error('onto is for a part: a material goes on objects')
      if (own.kind !== 'material') throw new Error({ mask: `a mask goes on a layer: the tool mask, with layer and mask ${said}`, tip: `a tip goes into the hand: the tool brush, with tip ${said}`, stencil: `a stencil goes before the brush: the tool brush, with stencil ${said}` }[own.kind])
      const users = known(doc.scene, objects)
      if (users.length) return givenTo(users, own, { ...input, doc })
      if (material === undefined && object === undefined) throw new Error('put says where it goes: objects, which are made of it then; or material or object, over whose layers it goes as one group')
      return laidOver(own, { ...input, doc })
    },

    turn: turnedOn,
    free: turnedOn,
  }

  return {
    layers({ model, material, object, do: does = 'list', at: said, to, into, name, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, does === 'list' ? { reads: true } : {})
        const of = stackOn(bench, doc.scene, { material, object })
        if (does === 'list') {
          const layers = of.layers(doc.scene)
          const { covers } = await shownOn(bench, doc.scene, of)
          return [`The layers of ${of.whose}, from the lowest up${layers.length ? ':' : ': none yet.'}`, ...layersSay(layers, covers), ...(of.user?.layer ? [`The user has ${of.user.mask ? 'the mask of ' : ''}layer ${of.user.layer} picked.`] : [])].join('\n')
        }
        let about = ''
        const done = await bench.change(doc, `${TITLES[does]} layers of ${of.look ?? of.object}`, (scene) => {
          const layers = of.layers(scene)
          if (said === undefined && !of.user?.layer) throw new Error(`at says which layers of ${of.whose}: ${rowsSay(layers)}`)
          const paths = pathsIn(layers, said ?? of.user.layer, of.whose)
          const names = listed(paths.map((path) => titleOf(at(layers, path))))
          const alone = () => {
            if (paths.length > 1) throw new Error(`${does} is for one layer at a time`)
            return paths[0]
          }
          const work = {
            move() {
              if ((to === undefined) === (into === undefined)) throw new Error('move goes to a place: to, as "2" or "3.1", counted before they go; or into a group, on top of what is in it')
              if (into === undefined) return stack.move(layers, paths, String(to).trim().toLowerCase() === 'top' ? [layers.length] : String(to))
              const [group] = pathsIn(layers, into, of.whose)
              if (at(layers, group).kind !== 'group') throw new Error(`${titleOf(at(layers, group))} is no group: do group makes one`)
              return stack.move(layers, paths, [...group, at(layers, group).layers.length])
            },
            group: () => stack.group(layers, paths, { name: stack.freeName(new Set(rowsOf(layers).map((row) => row.layer.name)), name ?? 'Group') }),
            ungroup: () => stack.ungroup(layers, alone()),
            hide: () => stack.hide(layers, paths),
            show: () => stack.hide(layers, paths, false),
            rename() {
              if (!name) throw new Error('name says what it is called from now on')
              return stack.rename(layers, alone(), name)
            },
            duplicate: () => stack.duplicate(layers, paths),
            drop: () => stack.drop(layers, paths),
          }[does]
          const next = work()
          const was = does === 'rename' && at(layers, paths[0]).name
          about = { move: `${names} moved.`, group: `${names}: in one group now.`, ungroup: `${names} is no group any more.`, hide: `${names}: hidden.`, show: `${names}: shown.`, rename: `${names} is called ${name} now.`, duplicate: `${names}: there twice.`, drop: `${names}: gone.` }[does]
          return same(next.layers, layers) ? scene : of.write(scene, next.layers, was ? { [was]: at(next.layers, paths[0]).name } : {})
        }, { names: () => (of.object ? [of.object] : []) }) // prettier-ignore
        return told(bench, doc, done, of, { head: done ? [about] : [], look })
      })
    },

    mask({ model, material, object, layer, mask, how, turn, change: other, drop, look = true }, call) {
      return desk.on(call, async (bench) => {
        const changes = [mask, other, drop, turn].some((one) => one !== undefined)
        const doc = await bench.doc(model, changes ? {} : { reads: true })
        const shelf = await bench.smart()
        const of = stackOn(bench, doc.scene, { material, object })
        const path = layerOf(of, of.layers(doc.scene), layer)
        const title = titleOf(at(of.layers(doc.scene), path))
        const done = !changes ? null : await bench.change(doc, `Mask of ${title}`, async (scene) => {
          const layers = of.layers(scene)
          // Places on one body are told in the scene.
          const frame = of.object && frameOf(bench.space({ scene }), of.object)
          const into = (by, value) => (frame ? intoBody({ ...PLACED[by]?.fields, ...MASK }, value, frame) : value)
          const masks = masksAfter(listOf(at(layers, path).mask), { mask, how, turn, change: other, drop }, { shelf, title, into })
          const table = of.look ? MATERIAL.layers.common.mask : PAINTED.mask
          const read = masks.length ? readStrictly({ mask: table }, { mask: masks }).mask : null
          const next = stack.change(layers, path, { mask: read }).layers
          const after = of.write(scene, next)
          const { name, covers } = await shownOn(bench, after, of)
          if (name) finds([path], next, [{ name, covers }], whereNot)
          return after
        }, { names: () => (of.object ? [of.object] : []) }) // prettier-ignore
        const { scene } = doc
        const layers = of.layers(scene)
        const own = at(layers, path)
        const { name, covers } = await shownOn(bench, scene, of)
        const part = covers?.[rowsOf(layers, { up: true }).findIndex((row) => row.said === saidOf(path))]
        const masks = listOf(own.mask)
        const lines = [
          ...(changes && !done ? [nothing] : []),
          `Layer ${saidOf(path)} (${title}) of ${of.whose} has ${masks.length ? `${count(masks.length, 'mask')}${masks.length > 1 ? ', which work one after the other' : ''}:` : 'no mask.'}`,
          ...masks.map((one, i) => `  ${i + 1}. ${i ? `${one.how ?? 'times'}, ` : ''}${one.by}${one.name ? ` ${JSON.stringify(one.name)}` : ''}${one.parameters ? `, turns ${turnsSay(one)}` : ''}: ${clip(JSON.stringify(without(one, 'by', 'name', 'how', 'parameters')), 220)}`),
          ...(part === undefined ? [] : [`It is on ${(part * 100).toPrecision(2)} % of ${name}.`]),
          ...(name ? [] : ['Nothing is made of it yet, so there is nothing to see it on.']),
          ...(look && name && bench.painter ? ['The upper pictures have the body, the lower ones the mask alone: white is where the layer is.'] : []),
        ]
        const text = await tell(bench, doc, done, { head: [...lines, ...(look && name && bench.painter ? hidSay(bared(scene, [name]).hid) : [])], look: false })
        if (!look || !name) return text
        const [whole, alone] = [await near(bench, scene, name, false, null), await maskShown(bench, scene, of, path, name)]
        return seen([text], whole && alone ? above(whole, alone) : whole)
      })
    },

    brush({ model, object, does = 'paint', strokes, places = 'scene', material, layer, mask = false, name, look = true, radius, soft, strength, tip, mirror, stencil, ...fields }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const shelf = await bench.smart()
        const [own] = known(doc.scene, [object])
        const is = kindOf(find(doc.scene, own).object)
        if (!['shape', 'join', 'file'].includes(is)) throw new Error(`${own} is a ${is}: brush paints on one body, a shape, a join or a file`)
        const rubs = does === 'erase'
        const kind = does === 'paint' || rubs ? 'strokes' : does
        const onMask = mask || material !== undefined
        if (onMask && kind !== 'strokes') throw new Error(`${does} works on what a layer shows, and a mask is only there or not: does paint or erase`)
        if ((rubs || onMask) && layer === undefined) throw new Error(`${rubs ? 'erase rubs out on a layer that is there' : 'a mask is that of a layer that is there'}: say which, by layer`)
        const of = stackOn(bench, doc.scene, material === undefined ? { object: own } : { material })
        let spot = null
        let path = null
        const done = await bench.change(doc, `${STROKING[does]} on ${own}`, async (scene) => {
          const frame = frameOf(bench.space({ scene }), own)
          const into = (table, value) => (places === 'body' ? value : intoBody(table, value, frame))
          const all = said_({ radius, soft, strength, mirror, tip: tipped(shelf, tip), erase: rubs || undefined })
          const lines = strokes.map((one) => (Array.isArray(one) ? { points: one } : one)).map((one) => readStrictly(STROKE, into(STROKE, said_({ ...all, ...one, tip: tipped(shelf, one.tip ?? tip) }))))
          const from = kind === 'clone' && fields.from ? into(PAINTS.clone.fields, { from: fields.from }).from : null
          reached(frame, [[1, { kind: from ? 'clone' : does, strokes: lines, from }]])
          spot = spotOf(frame, [{ strokes: lines }])
          const more = into({ ...PAINTS[kind].fields, height: { kind: 'offset' } }, said_({ ...fields, stencil: stencilled(shelf, stencil) }))
          if (material !== undefined && Object.keys(more).length) throw new Error(`the mask of a layer takes only strokes, and no ${Object.keys(more).join(', ')}: texture changes the layer itself`)
          const layers = of.layers(scene)
          let next = scene
          let target
          if (layer === undefined) {
            const fresh = readPaint({ layers: [{ kind, ...(name ? { name } : {}), ...more, strokes: lines }] }).layers[0]
            path = [layers.length]
            target = { path, fresh: { ...fresh, strokes: [] } }
          } else {
            path = pathsIn(layers, layer, of.whose)[0]
            const there = at(layers, path)
            const said = `layer ${saidOf(path)} (${titleOf(there)})`
            if (!onMask && !isStroked(there.kind)) throw new Error(`${said} is no layer of strokes: leave layer out for a new one over it, or say mask true to paint where it is`)
            if (!onMask && kind !== 'strokes' && there.kind !== kind) throw new Error(`${said} is of the kind ${there.kind}: leave layer out, and ${does} gets a layer of its own`)
            if (Object.keys(more).length || name) next = of.write(scene, stack.change(layers, path, { ...more, ...(name ? { name } : {}) }).layers, name && there.name ? { [there.name]: name } : {})
            target = { path, ...(of.look ? { look: of.look } : {}), ...(onMask ? { mask: true } : {}) }
          }
          const was = strokesAt(next, own, target)
          const wasOn = target.fresh ? null : await partOn(bench, scene, own, of, path)
          ;({ scene: next } = withStrokes(next, own, onMask && was.full === null ? { ...target, full: fullAs({ ...was, strokes: lines }) } : target, [...was.strokes, ...lines]))
          next = edit.change(next, own, { paint: readPaint(find(next, own).object.paint) })
          const isOn = await partOn(bench, next, own, of, path)
          must(bench, [own])
          if (target.fresh && isOn < 1e-6) throw new Error('it would show nowhere: nothing of the body lies under these strokes')
          if (wasOn !== null && Math.abs(isOn - wasOn) < 1e-7 && !Object.keys(more).length) throw new Error(rubs ? `there is nothing of layer ${saidOf(path)} to rub out there` : `layer ${saidOf(path)} covers all of that already`)
          return next
        }, { names: () => [own] }) // prettier-ignore
        if (!done) return nothing
        const part = await partOn(bench, doc.scene, own, of, path)
        const go = said_({ layer: saidOf(path), material: of.look ?? undefined, mask: (onMask && !of.look) || undefined })
        const head = `${count(strokes.length, 'stroke')} on ${onMask ? 'the mask of ' : ''}layer ${saidOf(path)} (${titleOf(at(of.layers(doc.scene), path))}) of ${of.whose}, which is on ${(part * 100).toPrecision(2)} % of ${own} now. To go on in it, say ${JSON.stringify(go).slice(1, -1)}.`
        return tellNear(bench, doc, done, { head: [head], look, name: own, spot })
      })
    },

    shelf({ do: does = 'list', place = 'project', replace = false, look = true, objects = [], ...input }, call) {
      return desk.on(call, async (bench) => {
        const said = { does, bench, shelf: await bench.smart(), place, replace, look, objects, ...input }
        return SHELVING[does](said)
      })
    },
  }
}

// masksAfter is the list of masks of a layer once some were changed, taken away, put on or turned. into has a place on a body
// in the body's own frame.
function masksAfter(was, { mask, how, turn, change: other, drop }, { shelf, title, into }) {
  const numbered = (n) => {
    if (!was[n - 1]) throw new Error(was.length ? `the layer ${title} has ${count(was.length, 'mask')}, 1 being the first, and no ${n}` : `the layer ${title} has no mask yet`)
    return n - 1
  }
  let masks = was
  for (const { at: n, set } of other ?? []) masks = masks.with(numbered(n), Object.fromEntries(Object.entries({ ...masks[numbered(n)], ...into(set.by ?? was[n - 1].by, set) }).filter(([, value]) => value !== null)))
  const gone = listOf(drop).map(numbered)
  masks = masks.filter((_, i) => !gone.includes(i))
  if (mask === null) masks = []
  else if (mask !== undefined) {
    const fresh = listOf(mask).map((own) => maskSaid(own, shelf, into))
    masks = how === undefined || !masks.length ? fresh : [...masks, ...fresh.map((own) => ({ ...own, how: own.how ?? how }))]
  }
  return turn ? masksTurned(masks, turn, title) : masks
}

// masksTurned turns the parameters of those masks that have them.
function masksTurned(masks, turn, title) {
  const names = Object.keys(turn)
  const lost = names.filter((name) => !masks.some((own) => own.by === 'group' && parameterOf(own, name)))
  if (lost.length) throw new Error(`no mask of ${title} has a parameter ${lost.join(', ')}: ${masks.flatMap((own) => (own.by === 'group' ? parametersOf(own).map(({ name }) => name) : [])).join(', ') || 'they have none'}`)
  return masks.map((own) => (own.by === 'group' ? turned(own, Object.fromEntries(names.filter((name) => parameterOf(own, name)).map((name) => [name, turn[name]]))) : own))
}

const tipped = (shelf, said) => (typeof said !== 'string' || STROKE.tip.fields.form.from.includes(said) ? said : tipFrom(shelf.find(said, 'tip')))
const stencilled = (shelf, said) => (typeof said === 'string' ? stencilFrom(shelf.find(said, 'stencil')) : said)

// partOn is how much of a body one layer is on.
async function partOn(bench, scene, name, of, path) {
  const { scene: shows } = bared(scene, [name])
  await bench.seen(shows)
  const { paint, materials } = bench.coats.coversOf(find(shows, name).object)
  const i = rowsOf(of.layers(scene), { up: true }).findIndex((row) => row.said === saidOf(path))
  return (of.look ? materials[of.look] : paint)?.[i] ?? 0
}

// above is two pictures, one over the other.
function above(a, b) {
  const out = Object.assign(document.createElement('canvas'), { width: Math.max(a.width, b.width), height: a.height + b.height })
  const paper = out.getContext('2d')
  paper.drawImage(a, 0, 0)
  paper.drawImage(b, 0, a.height)
  return out
}
