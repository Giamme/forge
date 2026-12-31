// paint.js: the tools that give materials a texture of layers, paint on one body, and write down as files what was made
// so (paint/coats.js makes them).
import { filled } from '../doc/fields.js'
import * as edit from '../doc/edit.js'
import { MATERIAL, READY, readyFor } from '../doc/looks.js'
import { BAKED, slugOf } from '../doc/library.js'
import { EMPTY, find, kindOf } from '../doc/scene.js'
import { saidIn } from '../doc/refs.js'
import { bodyIn } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { wayOf } from '../geo/select.js'
import { STILL, boxCentre, boxSize, cross, dot, inverse, isNothing, matrixOf, moved, product, round, sub, unit } from '../geo/vec.js'
import { dressedAs, frozenOf, looksOf } from '../out/glb.js'
import { Sheet, bodiesOf, textured } from '../paint/coats.js'
import { PAINTED, PAINTS, readPaint, sizeFor } from '../paint/fields.js'
import { LAYERS } from '../paint/patterns.js'
import { letteredBy } from '../paint/letters.js'
import { Tree } from '../paint/tree.js'
import { SKIN } from '../rig/fields.js'
import { Eye, START } from '../view/eye.js'
import { frameOf, intoBody } from './within.js'
import { clip, count, listed, lookSay, plain } from './words.js'

const FROM = new WeakSet() // the layers that came with a whole material (recipe)
const STAYS = ['about', 'position', 'rotation', 'scale', 'mirror', 'repeat', 'look', 'material', 'hidden', 'locked'] // what a frozen object still says
const NOTHING = 1e-6 // of a body: a layer that is on less of it shows nowhere
const MAPS = [['colour', 'map', 'colour'], ['normal', 'normalMap', 'bumps'], ['rough', 'roughnessMap', 'surface'], ['glow', 'emissiveMap', 'glow']] // a sheet, the field that takes it, and what its file is called
const sized = (n) => (n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
const percent = (part) => (part >= 0.995 ? 'all of it' : part < 0.001 ? 'less than 0.1 %' : `${Number((part * 100).toPrecision(part < 0.1 ? 1 : 2))} %`)

// layersSay is a line for each layer, with its number, which the tools take. covers says how much of a body each is on.
const layersSay = (layers, covers) => layers.map(({ kind, ...rest }, i) => `  ${i + 1}. ${kind}: ${clip(JSON.stringify(rest).slice(1, -1).replaceAll('"', '') || 'as it comes', 180)}${covers?.[i] === undefined ? '' : `; on ${covers[i] < NOTHING ? 'none of it' : percent(covers[i])}`}`)

// numbered gives the layers of a list by their numbers, which begin at 1 with the lowest.
function numbered(layers, numbers, whose) {
  for (const n of numbers) if (!layers[n - 1]) throw new Error(layers.length ? `${whose} has no layer ${n}: it has ${count(layers.length, 'layer')}, and 1 is the lowest` : `${whose} has no layers yet: add gives it some`)
  return numbers.map((n) => n - 1)
}

// worked is a list of layers after some were changed, dropped and added, which all go by the numbers from before:
// { layers, fresh }, fresh being those that are new or others now. whole takes the place of all of them.
function worked(before, { whole, change = [], drop = [], add = [], at }, whose) {
  if (whole) return { layers: whole, fresh: whole }
  const fresh = []
  const next = before.slice()
  for (const [i, { at: _, set = {} }] of numbered(before, change.map((one) => one.at), whose).map((n, k) => [n, change[k]])) {
    const { kind = before[i].kind, ...others } = { ...before[i], ...set }
    next[i] = { kind, ...Object.fromEntries(Object.entries(others).filter(([, value]) => value !== null)) }
    fresh.push(next[i])
  }
  const gone = new Set(numbered(before, drop, whose))
  if (at !== undefined && (at < 1 || at > before.length + 1)) throw new Error(`at is the number that what you add gets: 1 to ${before.length + 1}`)
  const layers = next.map((one, i) => (gone.has(i) ? null : one))
  layers.splice(at === undefined ? layers.length : at - 1, 0, ...add)
  return { layers: layers.filter(Boolean), fresh: [...fresh, ...add].filter((one) => layers.includes(one)) }
}

export function paintTools({ desk, seen, taken, blind, tell, known, nothing, called }) {
  // ---- what is shown

  // near is one body as it looks from nearer, with a lamp at its side, which shows the bumps: all of it, and a part. spot is
  // the place of that part, { at, wide }, where somebody painted one. With maps the pictures of its texture lie under that.
  async function near(bench, scene, name, maps, spot) {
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
    const canvas = await taken(bench, lit, shots, { fit: [name], only: true })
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
    const text = await tell(bench, doc, done, { head, look: false })
    if (!look) return text
    if (!bench.painter) return `${text}\n${blind(bench)}`
    return seen([text], name ? await near(bench, scene, name, maps, spot) : null)
  }

  // ---- what of it does not come out

  // finds fails where one of some layers, by their places in the list, is on nothing at all. Of those that came with a
  // material (brought) some may be: it was not made for this body. bodies are those that have them, each { name, covers }.
  function finds(numbers, brought, layers, bodies, why) {
    const bare = (i) => {
      const all = bodies.map(({ covers }) => covers?.[i]).filter((one) => one !== undefined)
      return all.length > 0 && all.every((one) => one < NOTHING)
    }
    for (const i of numbers) {
      const layer = layers[i]
      if (bare(i) && !(brought.has(i) && [...brought].some((one) => !bare(one)))) throw new Error(`layer ${i + 1} (${layer.kind}) would show nowhere on ${listed(bodies.map((one) => one.name), 4)}: ${why(layer)}`)
    }
  }
  const whereNot = ({ mask }) => {
    const by = [mask ?? []].flat().map((one) => one?.by ?? one)
    if (by.includes('edges')) return 'its mask by edges finds none that is sharp enough: from 0.1 takes soft ones too, and width says how far from an edge'
    if (by.includes('hollows')) return 'its mask by hollows finds none: from 0.05 takes shallow ones too'
    return by.length ? `what its mask by ${by.join(' and ')} leaves is nothing: look at from, to and invert` : 'opacity is 0, or it is below what the texture can show'
  }

  // sizesSay tells of patterns that are too large or too fine for the bodies that have them.
  function sizesSay(look, layers, bodies) {
    const l = filled(MATERIAL, look)
    const out = []
    layers.forEach(({ kind, scale }, i) => {
      const own = (scale ?? LAYERS[kind]?.fields.scale?.of ?? 0) * l.scale
      if (!own || !bodies.length) return
      const large = bodies.filter(({ long }) => own > long * 1.5)
      const fine = bodies.filter(({ long, size }) => (l.tile ? l.tile / (l.size ?? 1024) : (long * 2.2) / size) > own * 0.7)
      if (large.length) out.push(`Layer ${i + 1} (${kind}) is ${plain(own)} m from one to the next, larger than ${listed(large.map((one) => one.name), 3)}: it hardly shows. scale on the material, such as ${plain(Number(((large[0].long / own) * 0.2 * l.scale).toPrecision(1)))}, makes all layers smaller at once.`)
      else if (fine.length) out.push(`Layer ${i + 1} (${kind}) is ${plain(own)} m from one to the next, finer than the texture of ${listed(fine.map((one) => one.name), 3)} can show: a larger size, a tile, or a larger scale brings it out.`)
    })
    return out.slice(0, 4)
  }

  // wearing are the bodies of a scene that have a material somewhere: [{ name, object, covers, long, size }].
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

  // recipe gives the layers that one entry of add stands for: a layer; the name of a kind; the name of a material, whose
  // layers it is then; or { "from": such a name, … }, with what each of them says besides.
  function recipe(scene, one) {
    const called = typeof one === 'string' ? one : one?.kind === undefined ? one?.from : undefined
    if (typeof called !== 'string') return [one]
    if (typeof one === 'string' && LAYERS[called]) return [{ kind: called }]
    const look = scene.materials[called] ?? readyFor(called)?.look
    if (!look) throw new Error(`${called} is no kind of layer and no material: layers are ${Object.keys(LAYERS).join(', ')}; ready materials with a texture are ${Object.keys(READY).filter((name) => READY[name].layers).join(', ')}`)
    const { from: _, mask, opacity = 1, ...more } = typeof one === 'string' ? {} : one
    const own = [mask ?? []].flat()
    if (own.some((each, i) => i && each?.how === 'plus')) throw new Error('a mask on a whole material narrows it down: give one, or several with how times or less')
    const { color = MATERIAL.color.of, roughness = MATERIAL.roughness.of, metalness = 0, layers = [] } = look
    const all = [{ kind: 'fill', color, roughness, metalness }, ...layers].map((layer) => ({
      ...layer,
      ...more,
      ...(opacity === 1 ? {} : { opacity: round((layer.opacity ?? 1) * opacity, 3) }),
      ...(own.length ? { mask: [...[layer.mask ?? []].flat(), ...own.map((each) => (typeof each === 'string' ? { by: each } : { ...each, how: each.how ?? 'times' }))] } : {}),
    }))
    for (const layer of all) FROM.add(layer)
    return all
  }

  return {
    texture({ model, material, base, layers: whole, add = [], at, change, drop, set = {}, objects = [], maps = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const users = known(doc.scene, objects)
        const adds = [add].flat()
        let own = null
        const done = await bench.change(doc, users.length ? `Texture ${material} on ${called(users)}` : `Texture ${material}`, async (scene) => {
          own = Object.keys(scene.materials).find((one) => one.toLowerCase() === material.trim().toLowerCase()) ?? null
          let next = scene
          if (base !== undefined) ({ scene: next, name: own } = edit.made(scene, { name: own ?? material, base }))
          else if (!own) {
            const isNew = !readyFor(material) && (whole || adds.length || Object.keys(set).length)
            ;({ scene: next, name: own } = edit.made(scene, isNew ? { name: material } : material))
          }
          const before = next.materials[own].layers ?? []
          const { layers, fresh } = worked(before, { whole: whole && [whole].flat().flatMap((one) => recipe(next, one)), add: adds.flatMap((one) => recipe(next, one)), at, change, drop }, own)
          const numbers = fresh.map((one) => layers.indexOf(one))
          const brought = new Set(numbers.filter((i) => FROM.has(layers[i])))
          const isOther = whole || adds.length || change || drop
          next = edit.relook(next, own, { ...set, ...(isOther ? { layers: layers.length ? layers : null } : {}) })
          if (users.length) next = edit.paint(next, users, own)
          await bench.seen(next)
          const bodies = wearing(bench, next, own)
          must(bench, bodies.map((one) => one.name))
          const now = next.materials[own].layers ?? []
          finds(numbers, brought, now, bodies, whereNot)
          return next
        }, { names: () => users }) // prettier-ignore
        if (!done && !look) return nothing
        const { scene } = doc
        const its = scene.materials[own]
        await bench.seen(scene)
        const bodies = wearing(bench, scene, own)
        const covers = (its.layers ?? []).map((_, i) => Math.max(0, ...bodies.map((one) => one.covers?.[i] ?? 0)))
        const head = [
          ...(done ? [] : [nothing]),
          `Material ${lookSay({ ...scene, materials: { ...scene.materials, [own]: Object.fromEntries(Object.entries(its).filter(([key]) => key !== 'layers')) } }, own)}`,
          ...(its.layers?.length ? ['Its layers, from the lowest up:', ...layersSay(its.layers, bodies.length ? covers : null)] : ['It has no layers.']),
          ...sizesSay(its, its.layers ?? [], bodies),
          ...(bodies.length ? [] : ['Nothing is made of it yet: objects puts it on some.']),
        ]
        if (bodies.length || !look || !bench.painter) return tellNear(bench, doc, done, { head, look, maps, name: (bodies.find((one) => users.includes(one.name)) ?? bodies.reduce((a, b) => (a && a.long >= b.long ? a : b), null))?.name })
        const other = sample(scene.materials, own)
        await bench.seen(other)
        const answer = await tellNear(bench, doc, done, { head, look, maps, name: 'Sample', scene: other })
        await bench.made(scene)
        return answer
      })
    },

    paint({ model, object, layers: whole, add = [], at, change, drop, size, places = 'scene', maps = false, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const [name] = known(doc.scene, [object])
        let spot = null
        let off = []
        const done = await bench.change(doc, `Paint ${name}`, async (scene) => {
          const frame = frameOf(bench.space({ scene }), name)
          const own = find(scene, name).object
          const before = own.paint?.layers ?? []
          // A place is told in the scene, and kept in the body's own place.
          const into = (kind, value) => (places === 'body' ? value : intoBody({ ...PAINTS[kind]?.fields, ...PAINTED }, value, frame))
          const read = (one) => recipe(scene, typeof one === 'string' ? one : into(one?.kind ?? 'fill', one))
          const { layers, fresh } = worked(before, { whole: whole && [whole].flat().flatMap(read), add: [add].flat().flatMap(read), at, change: change?.map((one) => ({ ...one, set: into(one.set?.kind ?? before[one.at - 1]?.kind, one.set ?? {}) })), drop }, name)
          const numbers = fresh.map((one) => layers.indexOf(one))
          const brought = new Set(numbers.filter((i) => FROM.has(layers[i])))
          const paint = layers.length ? readPaint({ layers, ...(size ?? own.paint?.size ? { size: size ?? own.paint.size } : {}) }) : null
          const next = edit.change(scene, name, { paint })
          if (!paint) return next
          reached(frame, numbers.map((n) => [n + 1, paint.layers[n]]))
          off = overrun(frame, numbers.map((n) => [n + 1, paint.layers[n]]))
          spot = spotOf(frame, numbers.map((n) => paint.layers[n]))
          await bench.seen(next)
          must(bench, [name])
          const { paint: covers } = bench.coats.coversOf(find(next, name).object)
          finds(numbers, brought, paint.layers, [{ name, covers }], (layer) => (['decal', 'text', 'stroke'].includes(layer.kind) ? 'nothing of the body lies there and looks that way' : whereNot(layer)))
          return next
        }, { names: () => [name] }) // prettier-ignore
        if (!done && !look) return nothing
        const { scene } = doc
        await bench.seen(scene)
        const own = find(scene, name).object
        const { paint: covers } = bench.coats.coversOf(own)
        const head = [...(done ? [] : [nothing]), ...(own.paint ? [`On ${name}, from the lowest up, with places in the body's own place:`, ...layersSay(own.paint.layers, covers)] : [`There is no paint on ${name}.`]), ...off]
        return tellNear(bench, doc, done, { head, look, maps, name, spot })
      })
    },

    bake({ model, object, what = 'maps', from, size, occlusion, reach, material, look = true }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model)
        const [name] = known(doc.scene, [object])
        const kind = kindOf(find(doc.scene, name).object)
        if (!['shape', 'join', 'file'].includes(kind)) throw new Error(`${name} is a ${kind}: bake takes one body, a shape, a join or a file`)
        if (what === 'form') {
          if ([from, size, occlusion, reach, material].some((one) => one !== undefined)) throw new Error('what form freezes the body as it is: from, size, occlusion, reach and material are for what maps')
          return frozen(bench, doc, name, look)
        }
        return mapped(bench, doc, name, { from: from === undefined ? [] : known(doc.scene, [from].flat()), size, occlusion, reach, material, look })
      })
    },
  }

  // ---- baking

  // mapped writes the texture of an object as pictures, and has a plain material use them.
  async function mapped(bench, doc, name, { from, size, occlusion = 0, reach = null, material, look }) {
    if (from.includes(name)) throw new Error(`${name} cannot be baked from itself: leave out from`)
    const files = []
    const notes = []
    let own = null
    const done = await bench.change(doc, from.length ? `Bake ${called(from)} onto ${name}` : `Bake the texture of ${name}`, async (scene) => {
      let next = scene
      let got = null
      for (let i = 0; !got; i++) {
        await bench.seen(next)
        must(bench, [name, ...from])
        const body = bodiesOf(next, bench.builder).find((one) => one.object.name === name)
        if (!body?.made?.mesh.index.length) throw new Error(body?.made?.error ?? `${name} cannot be seen: it is hidden, or lies in a join`)
        const across = sizeFor(size ?? body.object.paint?.size ?? 1024)
        got = from.length ? await ontoBody(bench, next, body, from, { size: across, occlusion, reach }) : await bench.coats.bake(body.object, body.made, body.over, next, { size: across, occlusion })
        if (got.fresh) {
          if (i) throw new Error(`${name} cannot be laid flat, so no picture fits on it: remesh it first`)
          // Its faces lie over one another on a picture: it gets places of its own.
          next = edit.change(next, name, { modifiers: [...(body.object.modifiers ?? []), { kind: 'unwrap' }] })
          notes.push(`${name} got places for a picture, by an unwrap as its last change: what you do to its faces after that takes a new bake.`)
          got = null
        } else Object.assign(got, { body, across })
      }
      const { maps, runs, missed, bright, body, across } = got
      if (missed > 0.9) throw new Error(`${listed(from)} ${from.length === 1 ? 'does' : 'do'} not lie over ${name}: both have to stand in the same place, or reach has to be larger`)
      if (missed > 0.02) notes.push(`${percent(missed)} of ${name} has nothing of ${listed(from)} before it, and takes what is nearest: reach says how far to look.`)
      const first = runs ? runs[0] : { look: {}, coat: { under: {} } }
      if (runs && new Set(runs.map(({ look: one }) => JSON.stringify([one.clearcoat, one.sheen, one.transmission, one.iridescence, one.anisotropy].map((n) => n ?? 0)))).size > 1) notes.push('Its materials shine in several ways: varnish, sheen and glass are now those of the first for all of it.')
      const { baked, clear, ...rest } = textured({ ...first, own: true }, maps)
      const its = { ...rest }
      if (clear && !its.cutout) its.cutout = 0.5
      const slug = slugOf(name) || 'object'
      for (const [slot, field, word] of MAPS) {
        if (!baked[slot]) continue
        const path = `${doc.folder}/textures/${slug}-${word}.png`
        its[field] = path
        await baked[slot].pack()
        files.push([path, baked[slot].bytes])
      }
      if (baked.rough) Object.assign(its, { metalnessMap: its.roughnessMap, ...(occlusion || baked.shade ? { occlusionMap: its.roughnessMap } : {}) })
      if (baked.colour) delete its.color
      if (baked.glow) delete its.emissive
      // One with a picture of its glow is not made brighter than 1: the view has all of such a material shine about it, and not
      // only what glows in the picture (view/painter.js, glowing).
      if (its.emissiveMap || its.emissive) its.emissiveIntensity = its.emissiveMap ? Math.min(bright, 1) : bright
      if (its.emissiveMap && bright > 1) notes.push(`What glows did so at a strength of ${plain(bright)}, and has 1 with its picture, or all of ${name} would shine in the view. For a game, set emissiveIntensity on the material before it is exported.`)
      if (body.made.mesh.colours) its.colours = false // they are in the picture
      const plainly = Object.fromEntries(Object.entries(its).filter(([key, value]) => key in MATERIAL && value !== MATERIAL[key].of))
      own = material?.trim() || `${name} baked`
      next = edit.made(next, { name: own, ...plainly }).scene
      own = Object.keys(next.materials).find((one) => one === own) ?? own
      const { object } = body
      const several = object.shape === undefined || object.shape === 'file' || saidIn({ ...object, material: undefined }, 'material').size > 0
      next = edit.change(next, name, { paint: null, ...(several ? { modifiers: [...(find(next, name).object.modifiers ?? []), { kind: 'dress', select: 'all', material: own }] } : { material: own }) })
      if (!files.length) throw new Error(`${name} looks the same everywhere, so there is nothing to put on a picture: texture and paint give it something, and occlusion darkens its hollows`)
      notes.unshift(`${files.length === 1 ? 'A picture' : `${files.length} pictures`} of ${across} by ${across}: ${files.map(([path, bytes]) => `${path} (${sized(bytes.length)})`).join(', ')}.${baked.rough ? ' That of its surface has occlusion in red, roughness in green and metalness in blue, as games take it.' : ''}`)
      return next
    }, { names: () => [name], files }) // prettier-ignore
    if (!done) return nothing
    await bench.seen(doc.scene)
    return tellNear(bench, doc, done, { head: [`${name} is made of ${own} now.`, ...notes, ...(from.length ? [`${listed(from)} ${from.length === 1 ? 'is' : 'are'} still there: hide or remove what is not wanted any more.`] : [])], look, name })
  }

  // ontoBody has a body wear what others look like that stand in the same place in the scene.
  async function ontoBody(bench, scene, { object, made }, from, how) {
    const space = bench.space({ scene })
    const { matrix, size } = frameOf(space, object.name)
    const back = inverse(matrix)
    const parts = from.flatMap((one) => space.parts(one)).flatMap(({ object: one, matrix: at, made: its, material }) => {
      if (!its?.mesh.index.length) return []
      const worn = bench.coats.of(one, its, material, scene)
      return [{ made: worn, matrix: product(back, at), looks: looksOf(scene, one, worn, material) }]
    })
    if (!parts.length) throw new Error(`${listed(from)} ${from.length === 1 ? 'has' : 'have'} no body to bake from`)
    return bench.coats.onto(object, made, parts, { ...how, reach: how.reach === null ? null : how.reach / size })
  }

  // frozen writes an object with all that is done to it as a file, and has it stand for that.
  async function frozen(bench, doc, name, look) {
    const files = []
    let told = ''
    const done = await bench.change(doc, `Freeze ${name}`, async (scene) => {
      const { object } = find(scene, name)
      const made = bench.builder.of(object, scene)
      if (!made?.mesh.index.length) throw new Error(made?.error ?? `${name} has no body to freeze`)
      const { shape, modifiers, forms, skin, paint, children } = object
      if (shape === 'file' && !modifiers) throw new Error(`${name} is a file already, with nothing done to it: there is nothing to freeze`)
      const lost = namesWithin(children)
      const held = holding(scene, name, lost)
      if (held) throw new Error(`${held} needs ${listed(lost)}, which ${lost.length === 1 ? 'is' : 'are'} gone once ${name} is one file: change that first`)
      const slug = slugOf(name) || 'object'
      const there = bench.library.now
      let path = `${doc.folder}/${BAKED}/${slug}.glb`
      for (let i = 2; there.has(path); i++) path = `${doc.folder}/${BAKED}/${slug}-${i}.glb`
      const { bytes, dressed } = frozenOf(scene, name, made)
      files.push([path, bytes])
      // In the file the body stands where its origin put it: places on it go along.
      const by = made.shift ?? [0, 0, 0]
      const frame = { matrix: matrixOf(by, STILL, [1, 1, 1]), size: 1, upright: true, toBody: (p) => p.map((n, k) => round(n + by[k], 6)), wayToBody: (v) => v }
      const goes = (fields, value) => (by.some((n) => n) ? intoBody(fields, value, frame) : value)
      const next = edit.update(scene, name, () => edit.ordered({
        name,
        shape: 'file',
        file: path,
        ...(dressed.length ? { modifiers: dressed.map((material) => ({ kind: 'dress', select: { tag: dressedAs(material) }, material })) } : {}),
        ...Object.fromEntries(STAYS.filter((key) => object[key] !== undefined).map((key) => [key, object[key]])),
        ...(forms ? { forms: Object.fromEntries(Object.entries(forms).map(([form, one]) => [form, one.from ? { ...(one.value === undefined ? {} : { value: one.value }), from: form } : { ...one, modifiers: one.modifiers?.map((change) => goes(CHANGES[change.kind].fields, change)) }])) } : {}),
        ...(skin ? { skin: skin.from ? skin : { ...skin, ...Object.fromEntries(['rigid', 'adjust'].filter((key) => skin[key]).map((key) => [key, skin[key].map((one) => goes(SKIN[key].item, one))])) } } : {}),
        ...(paint ? { paint: { ...paint, layers: paint.layers.map((layer) => goes({ ...PAINTS[layer.kind].fields, ...PAINTED }, layer)) } } : {}),
      }))
      const { marks, tags } = bodyIn(made)
      const kept = [marks && Object.keys(marks).length ? `the marks ${listed(Object.keys(marks))}` : '', tags?.some((one) => one?.length) ? `the names ${listed([...new Set(tags.flat().filter(Boolean))])}` : ''].filter(Boolean)
      told = `${name} stands for ${path} now, ${sized(bytes.length)}, with ${count(made.mesh.index.length / 3, 'triangle')}${kept.length ? `, ${kept.join(' and ')}` : ''}. ${modifiers || children ? `${modifiers ? `What was done to it, in ${count(modifiers.length, 'step')},` : 'What it is made of'} is in the file and cannot be changed one by one any more: undo brings that back.` : 'It is no shape with fields any more: undo brings that back.'} Its faces are triangles.`
      return next
    }, { names: () => [name], files }) // prettier-ignore
    if (!done) return nothing
    return tell(bench, doc, done, { head: told, look })
  }
}

// ---- parts of the above ----------------------------------------------------------------------------------------

const namesWithin = (list = []) => list.flatMap((one) => [one.name, ...namesWithin(one.children)])

// holding is what of a scene names one of some objects that lie in another: an object's name, or a clip's.
function holding(scene, name, lost) {
  if (!lost.length) return null
  const own = new Set(lost)
  const look = (list) => {
    for (const one of list) {
      if (one.name === name) continue
      if ([...saidIn(one, 'object'), one.look].some((each) => own.has(each))) return one.name
      const found = one.children && look(one.children)
      if (found) return found
    }
    return null
  }
  return look(scene.objects) ?? Object.entries(scene.clips).find(([, { tracks }]) => Object.keys(tracks).some((one) => own.has(one)))?.[0] ?? null
}

// spotOf is where in the scene some layers of paint have their places, null where none has any: { at, wide }.
function spotOf({ toScene, size }, layers) {
  const places = layers.flatMap(({ points = [], at, radius, size: wide, mask = [] }) => [...(at ? [[at, wide ?? 0.1]] : []), ...points.map((p) => [p, (radius ?? 0.03) * 4]), ...mask.flatMap((one) => (one.at ? [[one.at, (one.radius ?? 0.1) * 2]] : []))])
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
function reached({ made }, layers) {
  const { positions, index } = made.mesh
  const shift = made.shift ?? [0, 0, 0]
  const at = positions.map((n, i) => n - shift[i % 3])
  const long = Math.max(...boxSize(made.box))
  let tree = null
  for (const [n, layer] of layers) {
    const places = [...(layer.points ?? []), ...(layer.at ? [layer.at] : [])]
    const most = Math.max(layer.radius ?? layer.size ?? 0, long * 0.1)
    places.forEach((p, i) => {
      tree ??= new Tree(at, index)
      tree.nearest(...p)
      if (tree.far > most) throw new Error(`layer ${n} (${layer.kind}): ${places.length > 1 ? `its ${i + 1}. place` : 'its place'} lies ${plain(tree.far)} m from the body, and has to be on it. Places are in the scene, or with places "body" in the body's own place; probe finds some.`)
    })
  }
}

// overrun says of words and pictures that are pressed on where they run off the side of the body that they are on, and how
// large they are: whoever writes a word seldom knows how wide it comes out.
function overrun({ made, size: scale }, layers) {
  const { positions, index } = made.mesh
  const shift = made.shift ?? [0, 0, 0]
  let tree = null
  return layers.flatMap(([n, layer]) => {
    if (!layer?.at || !['text', 'decal'].includes(layer.kind)) return []
    const { size, turn = 0, facing } = { size: PAINTS[layer.kind].fields.size.of, ...layer }
    const letters = layer.kind === 'text' ? letteredBy(layer) : null
    const wide = letters ? (size * letters.width) / letters.em : size
    const high = letters ? (wide * letters.height) / letters.width : size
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
    const isOff = (u, v) => {
      const p = middle.at.map((one, k) => one + across[k] * u * wide + along[k] * v * high)
      // On what is round the nearest place lies to the side: it goes on from there until it is on the line that it is pressed along.
      let [there, out] = [null, 0]
      for (let n = 0; n < 8; n++) {
        there = nearest(p.map((one, k) => one + look[k] * out))
        out = dot(sub(there.at, p), look)
      }
      const off = sub(there.at, p)
      return Math.abs(out) > deep || dot(there.look, look) < 0.1 || Math.hypot(...off.map((one, k) => one - look[k] * out)) > Math.max(wide, high) * 0.03
    }
    const [a, b] = letters?.inner ?? [1, 1]
    const [x, y] = [a * 0.485, b * 0.485]
    const ends = Object.entries({ left: [[-x, 0]], right: [[x, 0]], top: [[-x / 2, y], [0, y], [x / 2, y]], bottom: [[-x / 2, -y], [0, -y], [x / 2, -y]] }).filter(([, places]) => places.some(([u, v]) => isOff(u, v))).map(([word]) => word)
    if (!ends.length) return []
    return [`Layer ${n}, ${layer.kind === 'text' ? `the words ${JSON.stringify(clip(layer.text, 30))}` : layer.file}, is ${plain(wide * a * scale)} m wide and ${plain(high * b * scale)} m high, more than fits there: its ${ends.join(' and ')} ${ends.length > 1 ? 'run' : 'runs'} off the side of the body that it is on. A smaller size, or another place for its middle, mends that.`]
  })
}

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
