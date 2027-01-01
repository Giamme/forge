// paint.js: the tools that give materials a texture of layers, paint on one body, and write down as files what was made
// so (paint/coats.js makes them).
import { filled, readStrictly } from '../doc/fields.js'
import * as acts from '../doc/acts.js'
import * as edit from '../doc/edit.js'
import { MATERIAL, readyFor } from '../doc/looks.js'
import { BAKED, TEXTURES } from '../doc/library.js'
import { EMPTY, find, kindOf, lookOf, walk } from '../doc/scene.js'
import { adriftIn, aged } from '../doc/check.js'
import { forGame, highsIn, lightsOut } from '../doc/pair.js'
import { wayOf } from '../geo/select.js'
import { boxCentre, boxSize, cross, dot, inverse, isNothing, moved, sub, unit } from '../geo/vec.js'
import { looksOf } from '../out/glb.js'
import { apartIn, bakedFrom, wornOf } from '../out/onto.js'
import { PRESETS, bakedOn, dressedIn, texturesFor } from '../out/textures.js'
import { Sheet, bodiesOf } from '../paint/coats.js'
import { PAINTED, PAINTS, coatedWith, readPaint, unlinked } from '../paint/fields.js'
import { PLACED } from '../paint/masks.js'
import { layerFrom, maskFrom } from '../paint/shelf.js'
import { followed, parametersOf, turned } from '../paint/smart.js'
import * as stack from '../paint/stack.js'
import { LAYERS } from '../paint/patterns.js'
import { shapeOf } from '../paint/label.js'
import { letteredBy, without } from '../paint/letters.js'
import { Tree } from '../paint/tree.js'
import { Eye, START } from '../view/eye.js'
import { picturesOf } from '../view/pictures.js'
import { frozenIn } from './frozen.js'
import { aloneIn, bared, hidSay } from './look.js'
import { frameOf, intoBody } from './within.js'
import { clip, count, listed, lookSay, plain, point, turnsSay } from './words.js'

const { PRESSED, alongWith, at, pathOf, put, rowsOf, saidOf } = stack

const NOTHING = 1e-6 // of a body: a layer that is on less of it shows nowhere
const PLACED_ONES = new Set([...PRESSED, 'stroke', 'strokes', 'clone', 'smudge', 'blur', 'sharpen'])
const sized = (n) => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const percent = (part) => (part >= 0.995 ? 'all of it' : part < 0.001 ? 'less than 0.1 %' : `${Number((part * 100).toPrecision(part < 0.1 ? 1 : 2))} %`)

// maskSay is a mask as it is told: one with parameters by its name and what these are, as somebody may say it too (maskSaid).
const maskSay = (one) => (one.parameters ? { from: one.name ?? one.from, turn: Object.fromEntries(parametersOf(one).map(({ name, value, wrong }) => [name, wrong ? `broken: ${wrong}` : value])), ...(one.how ? { how: one.how } : {}), ...(one.invert ? { invert: true } : {}) } : one)

// layersSay is a line for each layer, those in groups after their group, with its number, which the tools take: 3, or 3.1 in the
// group that is the third. covers says how much of a body each is on, in this order.
export const layersSay = (layers, covers) => rowsOf(layers, { up: true }).map(({ said, depth, layer, group, hidden }, i) => {
  const { kind, name, layers: own, parameters, ...its } = layer
  const rest = its.mask ? { ...its, mask: [its.mask].flat().map(maskSay) } : its
  const words = [
    group ? `group of ${own.length}` : kind,
    ...(parameters ? [`turns ${turnsSay(layer)}`] : []),
    ...(Object.keys(rest).length ? [clip(JSON.stringify(rest).slice(1, -1).replaceAll('"', ''), 180)] : group || parameters ? [] : ['as it comes']),
  ]
  const on = hidden ? '; hidden' : covers?.[i] === undefined ? '' : `; on ${covers[i] < NOTHING ? 'none of it' : percent(covers[i])}`
  return `  ${'  '.repeat(depth)}${said}. ${name ? `${JSON.stringify(name)}, ` : ''}${words.join(': ')}${on}`
})

// pathsIn finds the layers of a list that somebody means, by numbers from 1, paths such as "3.1", or names.
export function pathsIn(layers, said, whose) {
  if (!layers.length) throw new Error(`${whose} has no layers yet: add gives it some`)
  return [said].flat().map((one) => {
    try {
      return pathOf(layers, typeof one === 'number' ? String(one) : one)
    } catch (error) {
      throw new Error(`${whose}: ${error.message}`, { cause: error })
    }
  })
}

// worked is a list of layers after some were changed, dropped and added, which all go by the numbers from before:
// { layers, fresh, names }, fresh being where those are that are new or others now, and names what some were called that are
// called otherwise now. whole takes the place of all of them.
function worked(before, { whole, change = [], drop = [], add = [], at: place }, whose) {
  if (whole) return { layers: whole, fresh: whole.map((_, i) => [i]), names: {} }
  let layers = before
  const names = {}
  const [changed, gone] = [change.length ? pathsIn(before, change.map((one) => one.at), whose) : [], drop.length ? pathsIn(before, drop, whose) : []]
  changed.forEach((path, i) => {
    const was = at(layers, path)
    layers = stack.change(layers, path, change[i].set ?? {}).layers
    const now = at(layers, path)
    if (was.name && now.name && was.name !== now.name) names[was.name] = now.name
  })
  const own = [...changed.map((path) => at(layers, path)), ...add]
  const less = gone.map((path) => at(layers, path))
  if (add.length) {
    const to = place === undefined ? [layers.length] : String(place).split('.').map((n) => Number(n) - 1)
    if (to.some((n) => !Number.isInteger(n) || n < 0)) throw new Error(`at is the number that what you add gets: 3, or 3.1 for the lowest in the group that is the third, and not ${place}`)
    layers = put(layers, add, { into: to.length > 1 ? to.slice(0, -1) : null, at: to.at(-1) }).layers
  }
  const where = (one) => rowsOf(layers).find(({ layer }) => layer === one)?.path
  for (const one of less) if (where(one)) layers = stack.drop(layers, where(one)).layers
  return { layers, fresh: own.map(where).filter(Boolean), names }
}

// paintKit is what the tools for textures share (paint.js, layers.js).
export function paintKit({ seen, taken, blind, tell }) {
  // ---- what is shown

  // near is one body as it looks from nearer, with a lamp at its side, which shows the bumps: all of it, and a part. spot is
  // the place of that part, { at, wide }, where somebody painted one. With maps the pictures of its texture lie under that.
  async function near(bench, scene, name, maps, spot, how = {}) {
    if (!bench.painter) return null
    const space = bench.space({ scene })
    const box = space.around([name])
    if (isNothing(box)) return null
    const [middle, long] = [boxCentre(box), Math.max(...boxSize(box))]
    const view = spot ? toward(spot.at, middle) : { turn: 34, lift: 24 }
    const eye = Eye.at({ target: middle, ...view, far: long * 4 })
    const at = spot?.at ?? pointBefore(space.parts(name), eye, middle)
    const part = Math.min(long, spot ? spot.wide * 1.4 : long * 0.3)
    const lamp = Eye.at({ target: middle, turn: view.turn - 78, lift: 16, far: long * 5 })
    const lit = { ...scene, objects: [...scene.objects, { name: '\u00b7 lamp', light: 'sun', intensity: 1.8, position: lamp, look: middle }], world: { ...scene.world, light: 'studio', strength: 0.55, ground: 'none', background: 'plain' } }
    const shots = [{ caption: name, view, fit: [name] }, { caption: 'from nearer', view: { ...view, target: at, far: part / (2 * Math.tan((START.fov * Math.PI) / 360)) } }]
    const canvas = await taken(bench, lit, shots, { fit: [name], only: true, ...how })
    const sheets = maps ? sheetsOn(bench, scene, name) : []
    return sheets.length ? under(canvas, sheets) : canvas
  }

  // sample is a scene with a ball and a block of a material that nothing is made of yet.
  const sample = (materials, name) => ({
    ...EMPTY,
    materials: { [name]: materials[name] },
    objects: [{ name: 'Sample', children: [{ name: 'Ball', shape: 'sphere', radius: 0.25, position: [-0.3, 0.25, 0], material: name }, { name: 'Block', shape: 'box', size: [0.45, 0.45, 0.45], bevel: 0.015, position: [0.3, 0.225, 0], material: name }] }],
  })

  // tellNear answers a change with its words, and how the body looks from nearer.
  async function tellNear(bench, doc, done, { head, look, maps, name, spot, scene = doc.scene }) {
    const text = await tell(bench, doc, done, { head: [head, look && bench.painter && name ? hidSay(bared(scene, [name]).hid) : []].flat(), look: false })
    if (!look) return text
    if (!bench.painter) return `${text}\n${blind(bench)}`
    return seen([text], name ? await near(bench, scene, name, maps, spot) : null)
  }

  // ---- what of it does not come out

  // finds fails where one of some layers, by their paths, is on nothing at all. With some it does so only where none of them
  // shows, and gives a line for each that does not: of a ready material changed in six places, its rust may well find nowhere to sit.
  // bodies are those that have them, each { name, covers }, whose covers are in the order of rowsOf from below.
  function finds(paths, layers, bodies, why, { some = false } = {}) {
    const rows = rowsOf(layers, { up: true })
    const lost = paths.flatMap((path) => {
      const i = rows.findIndex((row) => row.said === saidOf(path))
      const { said, layer, hidden } = rows[i]
      const all = bodies.map(({ covers }) => covers?.[i]).filter((one) => one !== undefined)
      if (hidden || !all.length || all.some((one) => one >= NOTHING)) return []
      return [[`ayer ${said} (${layer.name ?? layer.kind})`, `nowhere on ${listed(bodies.map((one) => one.name), 4)}: ${why(layer)}`]]
    })
    if (lost.length && (!some || lost.length === paths.length)) throw new Error(`l${lost[0][0]} would show ${lost[0][1]}`)
    return lost.map(([which, where]) => `L${which} shows ${where}.`)
  }
  const whereNot = ({ mask }) => {
    const masks = [mask ?? []].flat()
    const by = masks.flatMap((one) => (one?.by === 'group' ? one.masks : [one])).map((one) => one?.by ?? one)
    // One of the shelf is turned by its parameters, and its numbers are not for whoever takes it.
    const smart = masks.find((one) => one?.by === 'group' && one.parameters)
    const turns = smart && `turn may take more: ${Object.keys(smart.parameters).join(', ')} of ${smart.name ?? 'that mask'}`
    if (by.includes('edges')) return `its mask by edges finds none that is sharp enough: ${turns ?? 'from 0.1 takes soft ones too, and width says how far from an edge'}`
    if (by.includes('hollows')) return `its mask by hollows finds none: ${turns ?? 'from 0.05 takes shallow ones too'}`
    if (by.includes('layer')) return `its mask goes by where another layer is, and comes to nothing: that layer has to lie further down and to show somewhere, and a strip along its border (band, torn, down) needs to be wider than the smallest thing that the texture can show`
    if (smart) return `what its mask ${smart.name ?? 'from the shelf'} leaves is nothing: ${turns}`
    return by.length ? `what its mask by ${by.join(' and ')} leaves is nothing: look at from, to and invert` : 'opacity is 0, or it is below what the texture can show'
  }

  // sizesSay tells of patterns that are too large or too fine for the bodies that have them.
  function sizesSay(look, layers, bodies) {
    const l = filled(MATERIAL, look)
    const out = []
    rowsOf(layers, { up: true }).forEach(({ said, layer: { kind, scale } }) => {
      if (kind === 'group' || kind === 'formula') return
      const own = (scale ?? LAYERS[kind]?.fields.scale?.of ?? 0) * l.scale
      if (!own || !bodies.length) return
      const large = bodies.filter(({ long }) => own > long * 1.5)
      const fine = bodies.filter(({ long, size }) => (l.tile ? l.tile / (l.size ?? 1024) : (long * 2.2) / size) > own * 0.7)
      if (large.length) out.push(`Layer ${said} (${kind}) is ${plain(own)} m from one to the next, larger than ${listed(large.map((one) => one.name), 3)}: it hardly shows. scale on the material, such as ${plain(Number(((large[0].long / own) * 0.2 * l.scale).toPrecision(1)))}, makes all layers smaller at once.`)
      else if (fine.length) out.push(`Layer ${said} (${kind}) is ${plain(own)} m from one to the next, finer than the texture of ${listed(fine.map((one) => one.name), 3)} can show: a larger size, a tile, or a larger scale brings it out.`)
    })
    return out.slice(0, 4)
  }

  // seenWith has all of a scene seen, some bodies too that are hidden in it, and gives the scene in which these show.
  async function seenWith(bench, scene, names) {
    const { scene: shows } = bared(scene, names)
    await bench.seen(shows)
    return shows
  }

  // seenIn does so with the bodies on which a material is looked at: those that a call is about, and where none that shows has
  // it all that do.
  async function seenIn(bench, scene, look, names = []) {
    await bench.made(scene)
    const all = []
    walk(scene, (object) => (all.push(object.name), !object.join))
    const wears = (of) => bodiesOf(of, bench.builder).flatMap(({ object, made, over }) => (made?.mesh.index.length && looksOf(of, object, made, over).some((one) => one.name === look) ? [object.name] : []))
    return seenWith(bench, scene, [...names, ...(wears(scene).length ? [] : wears(bared(scene, all).scene))])
  }

  // wearing are the bodies of a scene that have a material somewhere: [{ name, object, covers, long, size }]. The scene was seen.
  function wearing(bench, scene, name) {
    const { builder, coats } = bench
    const space = bench.space({ scene })
    return bodiesOf(scene, builder).flatMap(({ object, made, over }) => {
      if (!made?.mesh.index.length || !looksOf(scene, object, made, over).some((one) => one.name === name)) return []
      const { size = 1024 } = coats.plan(object, made, over, scene) ?? {}
      return [{ name: object.name, object, covers: coats.coversOf(object).materials[name], long: Math.max(...boxSize(space.around([object.name]))), size: size || 1024 }]
    })
  }

  // must fails where a texture could not be made.
  const must = (bench, names) => {
    for (const name of names) if (bench.coats.wrongs.has(name)) throw new Error(`${name}: ${bench.coats.wrongs.get(name)}`)
  }

  // ---- a recipe

  // recipe gives the layer that one entry of add stands for: a layer; the name of a kind; the name of a material of the scene, of
  // the shelf or of the ready ones, all of which is one group then; or { "from": such a name, "turn": its parameters, … } with what
  // the group says. told hears what of a material no layer can say.
  function recipe(scene, shelf, one, told = []) {
    const called = typeof one === 'string' ? one : one?.kind === undefined ? one?.from : undefined
    if (typeof called !== 'string' || (typeof one === 'string' && (PAINTS[called] || LAYERS[called]))) return whole(maskedBy(shelf, typeof one === 'string' ? { kind: called } : one))
    const own = Object.keys(scene.materials).find((name) => name.toLowerCase() === called.trim().toLowerCase())
    const { from: _, turn, ...more } = typeof one === 'string' ? {} : one
    let found
    try {
      found = own ? { name: own, kind: 'material', thing: scene.materials[own] } : shelf.find(called, 'material')
    } catch (error) {
      throw new Error(`${called} is no kind of layer and no material. ${error.message}. Kinds of layers: ${Object.keys(LAYERS).join(', ')}`, { cause: error })
    }
    const { layer, lost } = layerFrom(found, turn)
    if (lost.length) told.push(`Not in the group ${layer.name}, as it is of a whole material: ${lost.join(', ')}.`)
    return { ...layer, ...maskedBy(shelf, more) }
  }

  // given writes the textures of some bodies as another program takes them, with a .glb that has the places they go by, into a
  // folder of the model: the lines that say so. The model stays as it is. names are all bodies when left out.
  // onto is a step that this goes on with, so that one undo takes back both. High-poly bodies stay out unless high says so.
  async function given(bench, doc, names, { whom, size, occlusion, high = false, onto = null }) {
    const { folder, name } = doc
    const all = highsIn(doc.scene)
    const heavy = high ? [] : (names ?? []).filter((one) => all.has(one))
    if (heavy.length) throw new Error(`${listed(heavy)} ${heavy.length === 1 ? 'is' : 'are'} high-poly, to bake from and not for the game: light makes the version for it, and export with for and high true takes ${heavy.length === 1 ? 'it' : 'them'} as ${heavy.length === 1 ? 'it is' : 'they are'}`)
    const { scene, left, back } = forGame(doc.scene, { high })
    await bench.seen(scene)
    const pictures = await picturesOf(scene, (one) => bench.library.bytes(one))
    const { files, use, notes } = await texturesFor(bench.coats, bench.builder, scene, names, { for: whom, size, occlusion, glb: name, title: scene.title, pictures })
    await bench.seen(doc.scene)
    const { label } = PRESETS[whom]
    const to = `${folder}/${TEXTURES}/${whom}`
    const written = files.map((one) => [`${to}/${one.name}`, one.bytes])
    await bench.act((on, by) => acts.put(on, written, by, `Textures of ${name} for ${label}`, onto))
    bench.tell(`Textures of ${name} for ${label}`, { path: folder })
    return [`For ${label}, in ${to}/, and ${name} itself stays as it is:`, ...files.map((one) => `- ${one.name}, ${one.across ? `${one.across} by ${one.across}, ` : ''}${sized(one.bytes.length)}${one.object ? `, of ${one.object}` : ''}: ${one.about}`), use, ...notes, ...gameSay(left, back, aged(doc.scene, lightsOut(scene, names), bench.library.sign))]
  }

  return { near, sample, tellNear, finds, whereNot, sizesSay, seenWith, seenIn, wearing, must, recipe, given }
}

// maskSaid is a mask as somebody says it: by the name of one on the shelf, by a kind alone, or whole. into has a place on a body in
// the body's own frame.
export function maskSaid(own, shelf, into = (_, value) => value) {
  const named = typeof own === 'string' ? own : own.by === undefined ? own.from : null
  if (named === null) return into(own.by, own)
  if (typeof named !== 'string') throw new Error('a mask is the name of one on the shelf, or { "by", … }: guide textures has them')
  if (PLACED[named] && !shelf.list('mask').some((one) => one.name.toLowerCase() === named.toLowerCase())) return { by: named }
  const { from: _, turn, ...more } = typeof own === 'string' ? {} : own
  return { ...maskFrom(shelf.find(named, 'mask'), turn), ...more }
}

// whole fails for a group that has no layers, also one in another: whatever works on a stack counts on them.
function whole(layer) {
  if (layer?.kind !== 'group') return layer
  if (!Array.isArray(layer.layers)) throw new Error('a group has layers, those in it from below up: { "kind": "group", "layers": [{ "kind": "wood" }, …] }')
  layer.layers.forEach(whole)
  return layer
}

// maskedBy is a layer, or what is said of one, whose masks may be named as those of the shelf are, also in the layers of a group.
function maskedBy(shelf, layer) {
  if (!layer || typeof layer !== 'object') return layer
  const isNamed = (one) => typeof one === 'string' || (typeof one?.from === 'string' && one.by === undefined)
  const { mask, layers } = layer
  return { ...layer, ...([mask].flat().some(isNamed) ? { mask: [mask].flat().map((one) => (isNamed(one) ? maskSaid(one, shelf) : one)) } : {}), ...(Array.isArray(layers) ? { layers: layers.map((one) => maskedBy(shelf, one)) } : {}) }
}

export function paintTools({ desk, tell, known, nothing, called }, { tellNear, sample, finds, whereNot, sizesSay, seenWith, seenIn, wearing, must, recipe, given }) {
  return {
    texture({ model, material, base, layers: whole, add = [], at: place, change, drop, set = {}, turn, objects = [], maps = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const shelf = await bench.smart()
        const users = known(doc.scene, objects)
        const adds = [add].flat()
        const lost = []
        let none = []
        let own = null
        const done = await bench.change(doc, users.length ? `Texture ${material} on ${called(users)}` : `Texture ${material}`, async (scene) => {
          own = Object.keys(scene.materials).find((one) => one.toLowerCase() === material.trim().toLowerCase()) ?? null
          let next = scene
          if (base !== undefined) ({ scene: next, name: own } = edit.made(scene, { name: own ?? material, base }))
          else if (!own) {
            const isNew = !readyFor(material) && (whole || adds.length || Object.keys(set).length)
            ;({ scene: next, name: own } = edit.made(scene, isNew ? { name: material } : material))
          }
          let fresh = []
          if (whole || adds.length || change || drop) {
            const some = (list) => list.map((one) => recipe(next, shelf, one, lost))
            const now = worked(next.materials[own].layers ?? [], { whole: whole && some([whole].flat()), add: some(adds), at: place, change: change?.map((one) => ({ ...one, set: maskedBy(shelf, one.set) })), drop }, own)
            fresh = now.fresh
            // Read first: what goes by the names of layers has to find them as they will be.
            next = edit.relayered(next, own, now.layers.length ? readStrictly({ layers: MATERIAL.layers }, { layers: now.layers }).layers : [], now.names)
          }
          if (Object.keys(set).length) next = edit.relook(next, own, set)
          if (turn) next = edit.withLook(next, own, turned(next.materials[own], turn, MATERIAL))
          if (users.length) next = edit.paint(next, users, own)
          const bodies = wearing(bench, await seenIn(bench, next, own, users), own)
          must(bench, bodies.map((one) => one.name))
          none = finds(fresh, next.materials[own].layers ?? [], bodies, whereNot, { some: !whole && !adds.length })
          return next
        }, { names: () => users }) // prettier-ignore
        if (!done && !look) return nothing
        const { scene } = doc
        const its = scene.materials[own]
        const bodies = wearing(bench, await seenIn(bench, scene, own, users), own)
        const covers = rowsOf(its.layers ?? [], { up: true }).map((_, i) => Math.max(0, ...bodies.map((one) => one.covers?.[i] ?? 0)))
        const head = [
          ...(done ? [] : [nothing]),
          `Material ${lookSay(scene, own)}`,
          ...(its.layers?.length ? ['Its layers, from the lowest up:', ...layersSay(its.layers, bodies.length ? covers : null)] : ['It has no layers.']),
          ...lost,
          ...none,
          ...adriftIn(scene).filter((one) => one.material === own).map((one) => one.say),
          ...sizesSay(its, its.layers ?? [], bodies),
          ...(bodies.length ? [] : ['Nothing is made of it yet: objects puts it on some.']),
        ]
        if (bodies.length || !look || !bench.painter) return tellNear(bench, doc, done, { head, look, maps, name: largest(bodies.some((one) => users.includes(one.name)) ? bodies.filter((one) => users.includes(one.name)) : bodies)?.name })
        const other = sample(scene.materials, own)
        await bench.seen(other)
        const answer = await tellNear(bench, doc, done, { head, look, maps, name: 'Sample', scene: other })
        await bench.made(scene)
        return answer
      })
    },

    paint({ model, object, layers: whole, add = [], at: place, change, drop, size, places = 'scene', maps = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const shelf = await bench.smart()
        const [name] = known(doc.scene, [object])
        const lost = []
        const went = new Set()
        let spot = null
        let off = []
        const done = await bench.change(doc, `Paint ${name}`, async (scene) => {
          const frame = frameOf(bench.space({ scene }), name)
          const { paint: was } = find(scene, name).object
          const before = was?.layers ?? []
          // A place is told in the scene, and kept in the body's own place.
          const into = (kind, value) => (places === 'body' ? value : intoBody({ ...PAINTS[kind]?.fields, ...PAINTED }, value, frame))
          const { object: body, path: about } = find(scene, name)
          const coats = lookOf(scene, body.material ?? about.findLast((one) => one.material)?.material)?.layers ?? []
          const along = (one) => {
            const own = alongWith(one, coats)
            if (own !== one) went.add(own.on)
            return own
          }
          const read = (one) => recipe(scene, shelf, typeof one === 'string' ? one : along(into(one?.kind ?? 'group', one)), lost)
          const others = change?.map((one) => ({ ...one, set: maskedBy(shelf, into(one.set?.kind ?? at(before, pathsIn(before, one.at, name)[0]).kind, one.set ?? {})) }))
          const { layers, fresh, names } = worked(before, { whole: whole && [whole].flat().map(read), add: [add].flat().map(read), at: place, change: others, drop }, name)
          const all = { ...(size ?? was?.size ? { size: size ?? was.size } : {}), ...(was?.masks ? { masks: was.masks } : {}) }
          const paint = layers.length ? readPaint({ ...all, layers: followed({ layers }, names).layers }) : was?.masks ? all : null
          const next = edit.change(scene, name, { paint })
          if (!layers.length) return next
          const own = fresh.map((path) => [saidOf(path), at(paint.layers, path)])
          reached(frame, own)
          const files = [...new Set(own.flatMap(([, layer]) => (layer?.kind === 'decal' ? [layer.file] : [])))]
          const shapes = new Map(await Promise.all(files.map(async (file) => [file, await bench.coats.picture(file, file).then(({ width, height }) => height / width, () => 1)])))
          off = [...overrun(frame, own, shapes), ...[...went].map((coat) => `It lies on the layer ${coat} of the material (on), so it chips off along with that, and what comes over that goes over it too. on: null would have it on top of all, whole.`), ...unwritten(own)]
          spot = spotOf(frame, own.map(([, layer]) => layer))
          const shows = await seenWith(bench, next, [name])
          must(bench, [name])
          const { paint: covers } = bench.coats.coversOf(find(shows, name).object)
          finds(fresh, paint.layers, [{ name, covers }], (layer) => {
            if (layer.on && unlinked([layer], coats).length) return `on names the layer ${layer.on}, and the material of ${name} ${coats.length ? `has none of that name: it has ${listed(rowsOf(coats).map((row) => row.layer.name).filter(Boolean), 20)}` : 'has no layers'}`
            return PLACED_ONES.has(layer.kind) ? 'nothing of the body lies there and looks that way' : whereNot(layer)
          })
          return next
        }, { names: () => [name] }) // prettier-ignore
        if (!done && !look) return nothing
        const { scene } = doc
        const own = find(await seenWith(bench, scene, [name]), name).object
        const { paint: covers } = bench.coats.coversOf(own)
        const head = [...(done ? [] : [nothing]), ...(own.paint?.layers ? [`On ${name}, from the lowest up, with places in the body's own place:`, ...layersSay(own.paint.layers, covers)] : [`There is no paint on ${name}.`]), ...lost, ...off, ...adriftIn(scene).filter((one) => one.object === name).map((one) => one.say)]
        return tellNear(bench, doc, done, { head, look, maps, name, spot })
      })
    },

    bake({ model, object, what = 'maps', for: whom, from, size, occlusion, reach, material, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const [name] = known(doc.scene, [object])
        const kind = kindOf(find(doc.scene, name).object)
        if (!['shape', 'join', 'file'].includes(kind)) throw new Error(`${name} is a ${kind}: bake takes one body, a shape, a join or a file`)
        if (whom !== undefined) {
          if (what === 'form' || [from, reach, material].some((one) => one !== undefined)) throw new Error('for writes the maps of the body as they are, and leaves the model alone: what form, from, reach and material are for a bake without it')
          return (await given(bench, doc, [name], { whom, size, occlusion })).join('\n')
        }
        if (what === 'form') {
          if ([from, size, occlusion, reach, material].some((one) => one !== undefined)) throw new Error('what form freezes the body as it is: from, size, occlusion, reach and material are for what maps')
          return frozen(bench, doc, name, look)
        }
        // A light version is baked from its sculpts, in the way it was last time where nothing else is said.
        const { object: light } = find(doc.scene, name)
        const { looksOf: its = [], baked } = light
        const own = from === undefined ? its.filter((one) => one !== name && find(doc.scene, one)) : known(doc.scene, [from].flat())
        const was = own.length && baked ? { ...baked, material: wornOf(doc.scene, light, doc.folder) } : {}
        return mapped(bench, doc, name, { from: own, size: size ?? was.size, occlusion: occlusion ?? was.occlusion, reach: reach ?? was.reach, material: material ?? was.material, look })
      })
    },
  }

  // ---- baking

  // mapped writes the texture of an object as pictures, and has a plain material use them: of its own, or of the bodies in from.
  async function mapped(bench, doc, name, { from, size, occlusion = 0, reach = null, material, look }) {
    const files = []
    const notes = []
    let own = null
    const done = await bench.change(doc, from.length ? `Bake ${called(from)} onto ${name}` : `Bake the texture of ${name}`, async (scene) => {
      const ready = async (next) => {
        await bench.seen(next)
        must(bench, [name, ...from])
      }
      const how = { size, occlusion, material: material?.trim() || `${name} baked`, folder: `${doc.folder}/${TEXTURES}` }
      let got
      if (from.length) got = await bakedFrom({ builder: bench.builder, coats: bench.coats, ready, signed: bench.library.signed }, scene, name, from, { ...how, reach })
      else {
        got = await bakedOn(bench.coats, bench.builder, scene, name, { size, occlusion, ready })
        got = { ...got, ...(await dressedIn(got, how)) }
      }
      own = got.material
      files.push(...got.files)
      if (!files.length) throw new Error(`${name} looks the same everywhere, so there is nothing to put on a picture: texture and paint give it something, and occlusion darkens its hollows`)
      notes.push(...bakedSay(name, from, got))
      return got.scene
    }, { names: () => [name], files }) // prettier-ignore
    if (!done) return nothing
    await bench.seen(doc.scene)
    const stays = from.filter((one) => !find(doc.scene, one).object.hidden)
    const asked = material?.trim()
    if (asked && asked !== own) notes.unshift(`There is a material ${asked} already, with other pictures, so this one has a name of its own: two bodies are made of one only where they have one picture between them.`)
    return tellNear(bench, doc, done, { head: [`${name} is made of ${own} now.`, ...notes, ...(stays.length ? [`${listed(stays)} ${stays.length === 1 ? 'is' : 'are'} still there: hide or remove what is not wanted any more.`] : [])], look, name })
  }

  // frozen writes an object with all that is done to it as a file, and has it stand for that.
  async function frozen(bench, doc, name, look) {
    const files = []
    let told = ''
    const done = await bench.change(doc, `Freeze ${name}`, async (scene) => {
      const got = frozenIn(bench, scene, name, { folder: `${doc.folder}/${BAKED}`, taken: (path) => bench.library.now.has(path) })
      files.push(got.file)
      const { path, was: { modifiers, children }, faces, marks, tags, triangles } = got
      const kept = [marks.length ? `the marks ${listed(marks)}` : '', tags.length ? `the names ${listed(tags)}` : ''].filter(Boolean)
      told = `${name} stands for ${path} now, ${sized(got.file[1].length)}, with ${count(triangles, 'triangle')}${kept.length ? `, ${kept.join(' and ')}` : ''}. ${modifiers || children ? `${modifiers ? `What was done to it, in ${count(modifiers.length, 'step')},` : 'What it is made of'} is in the file and cannot be changed one by one any more: undo brings that back.` : 'It is no shape with fields any more: undo brings that back.'} ${faces.some((face) => face.length === 4) ? 'Its faces of four corners stay so here, all others' : 'Its faces'} are triangles.`
      return got.scene
    }, { names: () => [name], files }) // prettier-ignore
    if (!done) return nothing
    return tell(bench, doc, done, { head: told, look, shots: aloneIn(doc.scene, name, null) })
  }
}

// ---- parts of the above ----------------------------------------------------------------------------------------

// gameSay tells what of a model is not in what was written for a game, what is though it does not show (doc/pair.js), and what is in it
// as it was baked and not as it is now (aged in doc/check.js).
export const gameSay = (left, back, old = []) => [
  ...(old.length ? [`Look at it again: ${old.map(({ say }) => say).join(' ')} Then export once more: what is written is not up to date.`] : []),
  ...(left.length ? [`Left out, as ${left.length === 1 ? 'it is' : 'they are'} high-poly: ${listed(left)}. export with high true takes ${left.length === 1 ? 'it' : 'them'} along.`] : []),
  ...(back.length ? [`${listed(back)} ${back.length === 1 ? 'is' : 'are'} in it though hidden just now, as the light version of what shows.`] : []),
]

// bakedSay tells of the pictures that were made for a body (out/onto.js).
export function bakedSay(name, from, { files, look: { baked }, across, missed, unseen = [], unwrapped, several, body, stands = {}, lacks = [] }) {
  const apart = apartIn(body.made)
  const middles = unseen.slice(0, 4).map((i) => point([0, 1, 2].map((k) => (apart[i][k] + apart[i][3 + k]) / 2)))
  return [
    `${files.length === 1 ? 'A picture' : `${files.length} pictures`} of ${across} by ${across}: ${files.map(([path, bytes]) => `${path} (${sized(bytes.length)})`).join(', ')}.${baked.rough ? ' That of its surface has occlusion in red, roughness in green and metalness in blue, as games take it.' : ''}`,
    ...(unwrapped ? [`${name} got places for a picture, by an unwrap as its last change: what you do to its faces after that takes a new bake.`] : []),
    ...(Object.keys(stands).length ? [`It was baked as ${listed(from)} ${from.length === 1 ? 'stands' : 'stand'}, with ${listed(Object.entries(stands).map(([form, much]) => `the form ${form} at ${plain(much)}`))}: what opens there is seen into.`] : []),
    ...(lacks.length ? [`${listed(from)} ${from.length === 1 ? 'stands' : 'stand'} with ${lacks.length === 1 ? 'the form' : 'the forms'} ${listed(lacks)}, which ${name} does not have: what ${lacks.length === 1 ? 'it moves' : 'they move'} lies elsewhere than on ${name}. Set ${lacks.length === 1 ? 'its value' : 'their values'} to 0 and bake again, or give ${name} ${lacks.length === 1 ? 'it' : 'them'} too, as light does.`] : []),
    ...(missed > 0.02 ? [`${percent(missed)} of ${name} has nothing of ${listed(from)} before it, and takes what is nearest: reach says how far to look.`] : []),
    ...(unseen.length ? [`${count(unseen.length, 'part')} of ${listed(from)} that ${unseen.length === 1 ? 'is' : 'are'} not in the form of ${name} ${unseen.length === 1 ? 'is' : 'are'} in no picture either, such as at ${listed(middles)} in its own place: what lies inside of something, hangs in the air beside it or is smaller than a dot of the picture does not come onto it.`] : []),
    ...(several ? ['Its materials shine in several ways: varnish, sheen and glass are now those of the first for all of it.'] : []),
  ]
}

// spotOf is where in the scene some layers of paint have their places, null where none has any: { at, wide }.
export function spotOf({ toScene, size }, layers) {
  const places = layers.flatMap(({ strokes = [], points = strokes.flatMap((one) => one.points), at, radius = strokes[0]?.radius, size: wide, mask = [] }) => [...(at ? [[at, wide ?? 0.1]] : []), ...points.map((p) => [p, (radius ?? 0.03) * 4]), ...mask.flatMap((one) => (one.at ? [[one.at, (one.radius ?? 0.1) * 2]] : []))])
  if (!places.length) return null
  const all = places.map(([p]) => toScene(p))
  const [min, max] = ['min', 'max'].map((which) => [0, 1, 2].map((k) => Math[which](...all.map((p) => p[k]))))
  return { at: min.map((n, k) => (n + max[k]) / 2), wide: Math.hypot(...min.map((n, k) => max[k] - n)) + Math.max(...places.map(([, wide]) => wide)) * size }
}

// toward is a view from the side on which a place of a body lies, a little beside it.
function toward(at, middle) {
  const [x, y, z] = at.map((n, k) => n - middle[k])
  const flat = Math.hypot(x, z)
  if (Math.hypot(flat, y) < 1e-6) return { turn: 34, lift: 24 }
  return { turn: (flat > Math.abs(y) * 0.1 ? (Math.atan2(x, z) * 180) / Math.PI : 0) + 14, lift: Math.max(-75, Math.min(75, (Math.atan2(y, flat) * 180) / Math.PI + 12)) }
}

// reached fails where a place that paint names lies far from the body.
export function reached({ made }, layers) {
  const { positions, index } = made.mesh
  const shift = made.shift ?? [0, 0, 0]
  const at = positions.map((n, i) => n - shift[i % 3])
  const long = Math.max(...boxSize(made.box))
  let tree = null
  for (const [n, layer] of layers) {
    const places = [...(layer.points ?? layer.strokes?.flatMap((one) => one.points) ?? []), ...(layer.at ? [layer.at] : []), ...(layer.kind === 'clone' && layer.from ? [layer.from] : [])]
    const most = Math.max(layer.radius ?? layer.size ?? layer.strokes?.[0]?.radius ?? 0, long * 0.1)
    places.forEach((p, i) => {
      tree ??= new Tree(at, index)
      tree.nearest(...p)
      if (tree.far > most) throw new Error(`layer ${n} (${layer.kind}): ${places.length > 1 ? `its ${i + 1}. place` : 'its place'} lies ${plain(tree.far)} m from the body, and has to be on it. Places are in the scene, or with places "body" in the body's own place; probe finds some.`)
    })
  }
}

// unwritten tells of letters that no face has: an empty box stands for each.
function unwritten(layers) {
  return layers.flatMap(([n, layer]) => {
    const words = layer?.kind === 'text' ? [[layer.text, layer.font]] : layer?.kind === 'label' ? layer.rows.flatMap((row) => (row.text ? [[row.text, row.font ?? layer.font ?? 'block']] : [])) : []
    const gone = [...new Set(words.flatMap(([text, font]) => without(text, font)))]
    return gone.length ? [`Layer ${n}: nothing here has the ${gone.length > 1 ? 'letters' : 'letter'} ${gone.join(' ')}, and a box stands in ${gone.length > 1 ? 'their' : 'its'} place.${layer.kind === 'text' && layer.font === 'round' ? ' Another font may have it.' : ''}`] : []
  })
}

// overrun says of words and pictures that are pressed on where they run off the side of the body that they are on, and how
// large they are: whoever writes a word seldom knows how wide it comes out. shapes says of a picture how high it is against its width.
function overrun({ made, size: scale }, layers, shapes = new Map()) {
  const { positions, index } = made.mesh
  const shift = made.shift ?? [0, 0, 0]
  let tree = null
  return layers.flatMap(([n, layer]) => {
    if (!layer?.at || !PRESSED.has(layer.kind)) return []
    const { size, turn = 0, facing } = { size: PAINTS[layer.kind].fields.size.of, ...layer }
    const letters = layer.kind === 'text' ? letteredBy(layer) : null
    const wide = letters ? (size * letters.width) / letters.em : size
    const high = letters ? (wide * letters.height) / letters.width : size * (layer.kind === 'label' ? shapeOf(coatedWith(layer)).high : (shapes.get(layer.file) ?? 1))
    tree ??= new Tree(positions.map((one, i) => one - shift[i % 3]), index)
    const nearest = (p) => {
      const t = tree.nearest(...p)
      const corners = [0, 1, 2].map((k) => [0, 1, 2].map((c) => positions[index[t * 3 + k] * 3 + c] - shift[c]))
      const [u, v] = [tree.hitU, tree.hitV]
      return { at: corners[0].map((one, c) => one * (1 - u - v) + corners[1][c] * u + corners[2][c] * v), look: unit(cross(sub(corners[1], corners[0]), sub(corners[2], corners[0]))) }
    }
    const middle = nearest(layer.at)
    const look = facing ? wayOf(facing) : middle.look
    const flat = Math.hypot(look[0], look[2])
    const right = flat > 0.05 ? [look[2] / flat, 0, -look[0] / flat] : [1, 0, 0]
    const above = cross(look, right)
    const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
    const [across, along] = [right.map((k, i) => k * cos + above[i] * sin), above.map((k, i) => k * cos - right[i] * sin)]
    const deep = layer.depth ?? Math.max(wide, high) / 2
    // from is how far out one begins: on a thin plate what is nearest may be its other side, and then one comes from in front of it.
    const isOffFrom = (u, v, from) => {
      const p = middle.at.map((one, k) => one + across[k] * u * wide + along[k] * v * high)
      // On what is round the nearest place lies to the side: it goes on from there until it is on the line that it is pressed along.
      let [there, out] = [null, from]
      for (let n = 0; n < 8; n++) {
        there = nearest(p.map((one, k) => one + look[k] * out))
        out = dot(sub(there.at, p), look)
      }
      const off = sub(there.at, p)
      return Math.abs(out) > deep || dot(there.look, look) < 0.1 || Math.hypot(...off.map((one, k) => one - look[k] * out)) > Math.max(wide, high) * 0.03
    }
    const isOff = (u, v) => isOffFrom(u, v, 0) && isOffFrom(u, v, deep)
    const [a, b] = letters?.inner ?? [1, 1]
    const [x, y] = [a * 0.485, b * 0.485]
    const ends = Object.entries({ left: [[-x, 0]], right: [[x, 0]], top: [[-x / 2, y], [0, y], [x / 2, y]], bottom: [[-x / 2, -y], [0, -y], [x / 2, -y]] }).filter(([, places]) => places.some(([u, v]) => isOff(u, v))).map(([word]) => word)
    if (!ends.length) return []
    return [`Layer ${n}, ${layer.kind === 'text' ? `the words ${JSON.stringify(clip(layer.text, 30))}` : layer.kind === 'label' ? 'the label' : layer.file}, is ${plain(wide * a * scale)} m wide and ${plain(high * b * scale)} m high, more than fits there: its ${ends.join(' and ')} ${ends.length > 1 ? 'run' : 'runs'} off the side of the body that it is on. A smaller size, or another place for its middle, mends that.`]
  })
}

const largest = (bodies) => bodies.reduce((a, b) => (a && a.long >= b.long ? a : b), null)

// pointBefore is the place of some bodies that is first met on the way from an eye to a place in them.
function pointBefore(parts, eye, middle) {
  let best = [Infinity, middle]
  const way = middle.map((n, k) => n - eye[k])
  const long = Math.hypot(...way)
  for (const { made, matrix } of parts) {
    if (!made?.mesh.index.length) continue
    const back = inverse(matrix)
    if (!back) continue
    const { positions, index } = made.mesh
    const tree = new Tree(positions, index)
    const [a, b] = [moved(back, eye), moved(back, middle)]
    const go = b.map((n, k) => n - a[k])
    const far = Math.hypot(...go)
    const t = tree.ray(...a, ...go.map((n) => n / far), Infinity)
    let p = null
    if (t < Infinity) p = a.map((n, k) => n + (go[k] / far) * t)
    else if (best[0] === Infinity && tree.nearest(...b) >= 0) {
      const i = tree.hit * 3
      const [u, v] = [tree.hitU, tree.hitV]
      p = [0, 1, 2].map((k) => positions[index[i] * 3 + k] * (1 - u - v) + positions[index[i + 1] * 3 + k] * u + positions[index[i + 2] * 3 + k] * v)
    }
    if (!p) continue
    const at = moved(matrix, p)
    const off = t < Infinity ? Math.hypot(...at.map((n, k) => n - eye[k])) : long * 1e3
    if (off < best[0]) best = [off, at]
  }
  return best[1]
}

// sheetsOn are the pictures of an object's texture, for a sheet of them: [[word, sheet, channel]].
function sheetsOn(bench, scene, name) {
  const out = []
  for (const { object, material, made } of bench.space({ scene }).parts(name)) {
    const worn = bench.coats.of(object, made, material, scene)?.worn ?? []
    for (const { look } of worn) {
      const { colour, normal, rough, shade, glow } = look.baked ?? {}
      const rows = [['colour', colour], ['bumps', normal], ['roughness', rough, 1], ['metalness', rough, 2], ['occlusion', shade, 0], ['glow', glow]]
      for (const [word, sheet, channel] of rows) if (sheet instanceof Sheet && !out.some((one) => one[1] === sheet && one[2] === channel)) out.push([word, sheet, channel])
    }
  }
  return out.slice(0, 12)
}

// under gives a picture with the pictures of a texture below it.
function under(canvas, sheets) {
  const wide = canvas.width
  const across = Math.min(6, Math.max(3, sheets.length))
  const side = Math.floor(wide / across)
  const rows = Math.ceil(sheets.length / across)
  const out = Object.assign(document.createElement('canvas'), { width: wide, height: canvas.height + rows * side })
  const paper = out.getContext('2d')
  paper.fillStyle = '#141a16'
  paper.fillRect(0, 0, out.width, out.height)
  paper.drawImage(canvas, 0, 0)
  sheets.forEach(([word, { data, size }, channel], n) => {
    const inner = side - 4
    const picture = new ImageData(inner, inner)
    for (let y = 0; y < inner; y++) {
      for (let x = 0; x < inner; x++) {
        const from = (Math.floor(((inner - 1 - y) / inner) * size) * size + Math.floor((x / inner) * size)) * 4
        const to = (y * inner + x) * 4
        for (let k = 0; k < 3; k++) picture.data[to + k] = data[from + (channel ?? k)]
        picture.data[to + 3] = 255
      }
    }
    const [x, y] = [(n % across) * side + 2, canvas.height + Math.floor(n / across) * side + 2]
    paper.putImageData(picture, x, y)
    paper.font = '600 13px Inter, system-ui, sans-serif'
    paper.fillStyle = '#141a16'
    paper.fillRect(x, y, paper.measureText(word).width + 12, 20)
    paper.fillStyle = '#ffffff'
    paper.fillText(word, x + 6, y + 14)
  })
  return out
}
