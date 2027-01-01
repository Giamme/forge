// sight.js: what an AI sees and is told, to judge its own work by: pictures of a model (look), how large, heavy and thick
// things are (measure), and what is at a place, behind a dot of a picture, or meant by a choice (probe).
import { titleOf } from '../paint/stack.js'
import { poseOf } from '../anim/pose.js'
import { find, kindOf, readScene, walk } from '../doc/scene.js'
import { before } from '../doc/steps.js'
import { bodyIn, boxAround, placed } from '../geo/build.js'
import { pointOf } from '../geo/body.js'
import { netOf } from '../geo/net.js'
import { WAYS, readChoice, way as wayOf, wayOf as unitOf } from '../geo/select.js'
import { Reach, aboutMeant, massOf, meant, placeAt, sharesOf, standing, surfaceOf, wallsOf } from '../geo/reach.js'
import { RAD, STILL, add, aimed, boxCentre, boxOf, boxSize, clamp, distance, dot, isNothing, matrixOf, moved, mul, product, round, sub, unit } from '../geo/vec.js'
import { bodiesOf } from '../paint/coats.js'
import { flatOf } from '../paint/flat.js'
import { START, Eye } from '../view/eye.js'
import { mimeOf } from '../view/pictures.js'
import { bared, hidSay, nearer, shownWith, sideFor, sidesFor, sidesOf, squares, tileFor, timesOf, widthOf } from './look.js'
import { rayOf } from './notes.js'
import { Space } from './place.js'
import { choiceIntoBody, frameOf } from './within.js'
import { boxSay, clipSay, count, headOf, lineOf, listed, plain, point, quoted, sizeSay, unreadSay } from './words.js'

const IMAGES = ['png', 'jpg', 'jpeg', 'webp']

// ---- numbers and views in words

// fine says numbers as closely as a thing of that size needs them: a place on an eyelid as well as one on a tower.
const fine = (size) => {
  const places = clamp(Math.ceil(3.3 - Math.log10(Math.max(size, 1e-6))), 1, 7)
  const one = (n) => String(round(n, places))
  return Object.assign((p) => `[${p.map(one).join(', ')}]`, { one, places })
}
const wayPoint = (v) => `[${v.map((n) => round(n, 3)).join(', ')}]`
const measured = (n, units) => {
  const [size, name] = units.find(([least]) => Math.abs(n) >= least * 0.1) ?? units.at(-1)
  return `${Number((n / size).toPrecision(3))} ${name}`
}
const volumeSay = (n) => measured(n, [[1, 'm³'], [1e-3, 'litres'], [1e-6, 'cm³'], [1e-9, 'mm³']])
const areaSay = (n) => measured(n, [[1, 'm²'], [1e-4, 'cm²'], [1e-6, 'mm²']])
const weightSay = (n) => measured(n, [[1, 'kg'], [1e-3, 'g'], [1e-6, 'mg']])

// viewOf is where the eye was for a picture as look and probe take it: { turn, lift, at, wide }, with the angle of the
// lens where that is not the usual one.
export function viewOf({ state, w, h }) {
  const say = fine(widthOf(state, w / h))
  return { turn: round(state.turn, 1), lift: round(state.lift, 1), at: state.target.map((n) => Number(say.one(n))), wide: Number(say.one(widthOf(state, w / h))), ...(Math.abs(state.fov - START.fov) > 0.01 ? { fov: round(state.fov, 1) } : {}), size: [w, h] }
}
const spanOf = ({ x, y, w, h }) => `x ${x} to ${x + w - 1}, y ${y} to ${y + h - 1}`

// tilesSay is where on a sheet each picture is, in a line; tilesList also has from where each was taken, a line each.
export const tilesSay = (tiles) => `In the picture: ${tiles.map((one) => `${one.caption || 'all of it'} is ${spanOf(one)}`).join('; ')}. probe tells of a dot x, y of it.`
const tilesList = (tiles) => ['The picture, each part with its dots and its view. probe tells of a dot x, y of it:', ...tiles.map((one) => `- ${one.caption || 'all'}: ${spanOf(one)}; view ${JSON.stringify(viewOf(one))}`)]

// turnedTo is the view that looks at what looks a way, a little from the side so that its form shows.
export const turnedTo = (looks, aside = 18) => (Math.hypot(looks[0], looks[2]) < 0.15 ? { turn: 20, lift: looks[1] > 0 ? 70 : -70 } : { turn: Math.atan2(looks[0], looks[2]) / RAD + aside, lift: clamp(Math.asin(clamp(looks[1], -1, 1)) / RAD + 12, -75, 75) })

const choose = (said) => {
  try {
    return readChoice(said)
  } catch (error) {
    throw new Error(`select takes ${error.message}`, { cause: error })
  }
}
const readWay = (said, name) => {
  try {
    return unitOf(wayOf(said))
  } catch (error) {
    throw new Error(`${name} takes ${error.message}`, { cause: error })
  }
}

const hasBones = (scene) => {
  let found = false
  walk(scene, (object) => void (found ||= kindOf(object) === 'bone'))
  return found
}

// holderOf is whose hold on a skin a picture is to show: "all", or the name of one bone.
function holderOf(scene, said) {
  if (said === undefined) return null
  let skins = 0
  walk(scene, (object) => void (object.skin && skins++))
  if (!skins) throw new Error('No body here has a skin, so there are no weights to show: rig gives it one.')
  if (said === 'all') return said
  const { object } = find(scene, said) ?? {}
  if (!object || kindOf(object) !== 'bone') throw new Error(`weights takes "all" or the name of a bone, not ${said}`)
  return object.name
}

// meantOf is what a choice means of an object: { made, frame, body, meant, about }, about in the scene. It throws where that
// is nothing, and says what there is. A choice is one of the body at rest, as changes take it; what is told of it is as it
// stands in the pose of the space.
function meantOf(space, name, said, { places = 'scene', as } = {}) {
  const frame = frameOf(space, name)
  const body = bodyIn(frame.made)
  const own = choose(said)
  const found = meant(body, places === 'body' ? own : choiceIntoBody(own, frame), as)
  const empty = { faces: !found.faces.length, edges: !found.edges.length, points: !found.points.some((n) => n > 0) }
  if (empty[found.as]) throw new Error(`${JSON.stringify(said)} means ${empty.points ? 'nothing' : { faces: 'no face', edges: 'no edge', points: 'no point' }[found.as]} of ${name}. ${hasSay(space, name, body, frame, own.near && (places === 'body' ? own.near : frame.toBody(own.near)))}`)
  const stands = bodyIn(space.parts(name).find((one) => one.object.name === name).made)
  return { frame, body: stands, bent: stands !== body, meant: found, about: aboutMeant(stands, found, frame.matrix) }
}

// hasSay is what of a body a choice could find; near is a place of its own that one was about.
function hasSay(space, name, body, frame, near) {
  const tags = [...new Set((body.tags ?? []).flat().filter(Boolean))].filter((tag) => tag !== 'new')
  const looks = [...new Set((body.looks ?? []).filter(Boolean))]
  const marks = Object.keys(body.marks ?? {})
  const found = near && surfaceOf(frame.made).skin.near(near)
  const say = fine(frame.size * 0.1)
  return `${found ? `Its surface is nearest to that place at ${say(moved(frame.matrix, found.at))}, ${say.one(found.far * frame.size)} m away. ` : ''}It has ${count(body.faces.length, 'face')}, ${boxSay(space.around([name]))}${tags.length ? `; tags ${listed(tags, 20)}` : ''}${marks.length ? `; marks ${listed(marks, 20)}` : ''}${looks.length ? `; materials on faces ${listed(looks, 20)}` : ''}.`
}

const WAYS_TOLD = 3 // lines of edges whose places are told
const WAY_PLACES = 16 // and so many of each
const BRIEF = 6 // questions of probe that are answered at length

const manySay = (one, more = `${one}s`) => (n) => count(n, one, more)
const [facesSay, edgesSay, pointsSay] = [manySay('face'), manySay('edge'), manySay('point')]

// meantSay tells what a choice means, in lines.
function meantSay(name, said, { body, meant: found, about }, say) {
  const { faces, edges, points, as } = found
  const own = Array.from(points).filter((n) => n > 0)
  const partly = own.filter((n) => n < 1).length
  const net = netOf(body)
  const long = as === 'edges' ? edges.reduce((sum, e) => sum + distance(...[net.edges[e].a, net.edges[e].b].map((i) => body.points.slice(i * 3, i * 3 + 3))), 0) : 0
  const { box, centre, looks, area, pieces, loops, rim } = about
  const open = loops.filter(({ closed }) => !closed).length
  const lines = [`${name}, ${JSON.stringify(said)}: ${facesSay(faces.length)}, ${edgesSay(edges.length)} or ${pointsSay(own.length)}${partly ? `, ${partly} of them only partly` : ''}, by what a change takes; shown and told as ${as}.`]
  const words = [boxSay(box), `middle ${say(centre)}`]
  if (as === 'faces') words.push(`${areaSay(area)}${looks ? `, looking ${wayPoint(looks)} on the whole` : ', looking every way'}`, pieces === 1 ? 'one piece' : `${pieces} pieces that do not hang together`)
  if (as === 'points' && looks) words.push(`the faces there look ${wayPoint(looks)} on the whole`)
  if (as === 'edges') words.push(`${say.one(long)} m long in the body’s own measure`)
  if (loops.length && loops.length < 200) words.push(`${as === 'faces' ? 'bounded by ' : ''}${count(loops.length, as === 'faces' ? 'line' : 'way')} of ${listed(loops.map(({ points: p, closed }) => String(closed ? p.length : p.length - 1)), 6)} edges, ${open ? (open === loops.length ? 'not closed' : `${open} not closed`) : loops.length === 1 ? 'closed' : 'each closed'}`)
  words.push(rim ? 'it touches an open edge' : 'no open edge')
  return [...lines, `  ${words.join('; ')}`]
}

// ---- the tools

// referenceOf is a picture of the project, ready to be set beside a model: { path, image, width, height, dots }.
export async function referenceOf(bench, said) {
  const path = bench.file(said, IMAGES)
  if (!IMAGES.some((kind) => path.toLowerCase().endsWith(`.${kind}`))) throw new Error(`${said} is no picture: beside takes a .png, .jpg or .webp of the project.`)
  const image = await createImageBitmap(new Blob([await bench.library.bytes(path)], { type: mimeOf(path) }), { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(`${path} cannot be read as a picture.`)
  })
  // A mask needs no more than this of it.
  const k = Math.min(1, 512 / Math.max(image.width, image.height))
  const [w, h] = [Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k))]
  const paper = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })
  paper.drawImage(image, 0, 0, w, h)
  return { path, image, width: image.width, height: image.height, dots: paper.getImageData(0, 0, w, h) }
}

export const sightTools = ({ desk, seen, taken, blind, known, clipIn, FRAMES }) => {
  // besideSay is how far the outline of a model is from that of its reference.
  function besideSay({ path }, { how, found, spot, place }, view) {
    if (!found) return [`${path} has neither a clear nor a plain background, so the outlines cannot be set against one another: judge it by eye. One with nothing behind the thing tells more.`]
    const { overlap, tall, missing, much, mirrored } = found
    const percent = (n) => `${Math.round(n * 100)} %`
    const side = (what, one) => (one.share < 0.01 ? null : `${what.replace('%', percent(one.share))}, most of that ${one.where === 'middle' ? 'in the middle' : `at the ${one.where}`}, about ${point(place(spot(one.at)))}`)
    const words = [side('The model lacks % of it', missing), side('% is too much', much)].filter(Boolean)
    const lines = [`Against ${path}, ${view}: the outlines share ${percent(overlap)}, where the same would be 100. ${words.length ? `${words.join('; ')} (in the plane through what the eye looks at).` : 'Hardly anything differs.'}`]
    if (Math.abs(tall[0] / tall[1] - 1) > 0.03) lines.push(`The reference is ${plain(tall[0])} times as high as wide, the model ${plain(tall[1])}.`)
    if (mirrored) lines.push(`Turned left for right it would share ${percent(mirrored)}: perhaps it shows the other side.`)
    if (how === 'plain') lines.push('What is the thing in it was told by the plain colour round it. Where blue or red covers what is plainly the same in both, that was mistaken: believe your eye there.')
    if (overlap < 0.55) lines.push('That is far apart: see first whether it is the same side, and all of the thing.')
    return lines
  }

  // squareSay answers with maps of textures as they lie on the square: those of some objects, or of all that have one. A group
  // stands for the bodies in it.
  async function squareSay(bench, scene, names, maps, lines) {
    const all = bodiesOf(scene, bench.builder).map(({ object }) => object.name)
    const within = (name) => (all.includes(name) ? [] : all.filter((one) => find(scene, one).path.some((over) => over.name === name)))
    const own = names ? [...new Set(names.flatMap((name) => (within(name).length ? within(name) : [name])))] : all
    const list = []
    const wrong = []
    for (const name of own) {
      for (const map of maps) {
        try {
          const one = await bench.coats.flat(scene, name, map)
          list.push({ ...one, name, caption: `${name}: ${map}${one.of ? ` of ${one.of}` : ''}, ${one.pixels ?? one.size} pixels` })
        } catch (error) {
          if (names || !/no (texture|body)/.test(error.message)) wrong.push(error.message)
          break
        }
        if (list.length === 9) break
      }
      if (list.length === 9) break
    }
    if (!list.length) throw new Error(wrong[0] ?? 'Nothing in this model has a texture of its own: paint puts one on an object, a material with layers has one, and bake writes one as pictures.')
    const { canvas, tiles } = squares(list)
    if (own.length * maps.length > 9 && list.length === 9) lines.push('That are the first nine: say objects for others.')
    lines.push(...wrong, 'Each texture as it lies on the square, with the borders of its pieces:', ...tiles.map((one) => `- ${one.caption}: ${spanOf(one)}, ${count(flatOf(one.square.made).pieces.reduce((most, n) => Math.max(most, n), 0) + 1, 'piece')}`))
    return seen(lines, canvas)
  }

  // earlier is the model as it was some steps ago, as a scene that is ready.
  async function earlier(bench, doc, steps) {
    if (doc.file) throw new Error('before is of a model: a 3D file has no steps here.')
    const was = before(bench.steps, `${doc.folder}/scene.json`, doc.text, steps)
    if (!was) throw new Error(`There is no step before this one in ${doc.name} that could be shown.`)
    const { scene } = readScene(was.text)
    await Promise.all([bench.builder.ready(scene), bench.pictures.ready(scene)])
    return { scene, gone: was.steps }
  }

  return {
    look({ model, views, turn, lift, objects, only, names = false, mode, clip, times, grid = false, at, wide, from, inside, choose: chosen, marks, rulers = false, beside, before: ago, bones = false, weights, map, flat = false }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const { scene } = doc
        if (!bench.painter) return blind(bench)
        const held = holderOf(scene, weights)
        if (bones && !hasBones(scene)) throw new Error(`${doc.name} has no bones to show: rig gives it some.`)
        const space = bench.space(doc)
        const lines = [headOf(doc.name, scene, bench.measured(scene))]
        const person = bench.person(doc)?.view ?? null
        const said = clip === undefined ? null : clipIn(scene, clip)

        const maps = map === undefined ? [] : [map].flat()
        if (flat) {
          const names = objects?.length ? known(scene, objects) : null
          return squareSay(bench, bared(scene, names ?? []).scene, names, maps.length ? maps : ['colour'], lines)
        }

        let lit = null
        if (chosen) {
          const [name] = known(scene, [chosen.object])
          lit = { name, ...meantOf(space, name, chosen.select, chosen) }
        }
        const fit = objects?.length ? known(scene, objects) : lit ? [lit.name] : null
        const { scene: shows, hid } = bared(scene, fit ?? [])
        const alone = only ?? Boolean(hid.length || (lit && !objects)) // a sculpt that is hidden has its light version in the same place
        // What is not to be seen, or not as it was made, would be looked for in the picture in vain.
        lines.push(...unreadSay(doc).map((say) => `- ${say}`))
        lines.push(...bench.found(scene).filter(({ kind, names: whose }) => kind === 'broken' && (!fit || whose.some((name) => fit.includes(name)))).slice(0, 8).map(({ say }) => `- Not as it should be: ${say}`))
        if (fit && !lit) lines.push(...fit.map((name) => `- ${lineOf(find(scene, name).object, space.where(name))}`))
        const box = space.around(fit ?? scene.objects.map((one) => one.name))
        const whose = objects?.length === 1 ? objects[0] : undefined
        const plane = inside && { at: space.spotted(inside.at, whose) ?? boxCentre(box), way: readWay(inside.way ?? 'front', 'inside.way') }
        const near = Object.fromEntries(Object.entries({ at: space.spotted(at, whose), wide, from: space.spotted(from, whose) }).filter(([, value]) => value !== undefined))
        const close = Object.keys(near).length > 0

        // From which sides: those that were asked for, and else what shows best what was asked for.
        const free = turn !== undefined || lift !== undefined ? { turn: turn ?? 34, lift: lift ?? 22 } : null
        const freely = free && { caption: `turn ${plain(free.turn)}, lift ${plain(free.lift)}`, view: free }
        let shots
        if (said) {
          const sides = [...(views?.length ? sidesFor(scene, views, { user: person }) : []), ...(free ? [freely] : [])]
          if (!sides.length) sides.push({ view: sideFor(scene, bench.builder, said, times?.length ? times : timesOf(scene.clips[said], FRAMES)) })
          shots = sidesOf(scene.clips[said], said, sides, times, FRAMES)
          lines.push(`Clip ${clipSay(said, scene.clips[said])}`)
        } else if (views?.length || free) shots = [...(views?.length ? sidesFor(scene, views, { user: person }) : []), ...(free ? [freely] : [])]
        else if (from) shots = [{ caption: `from ${point(near.from)}`, view: {} }]
        else if (at) {
          const looks = new Reach(partsIn(bench, shows, null, { only: alone ? fit : null })).nearest(near.at)?.looks ?? [0, 0.4, 1]
          shots = [{ caption: `at ${point(near.at)}`, view: turnedTo(looks, 0) }, { caption: 'the same from the side', view: { ...turnedTo(looks, 55), lift: 12 } }]
        } else if (plane) shots = [{ caption: 'cut open', view: { ...turnedTo(plane.way, 24), ...(Math.abs(plane.way[1]) > 0.8 ? { lift: 55 * Math.sign(plane.way[1]) } : { lift: 16 }) } }]
        else if (lit) shots = litShots(lit, space)
        else if (ago) shots = sidesFor(scene, ['corner', 'front'])
        else if (beside || marks || rulers) shots = sidesFor(scene, [beside ? 'front' : 'corner'], {})
        else shots = sidesFor(scene, names || maps.length > 1 ? ['corner'] : fit || maps.length ? ['corner', 'front'] : ['corner', 'front', 'right', 'top'])
        if (close) shots = shots.map((shot) => (typeof shot.view === 'string' ? shot : { ...shot, view: { turn: shot.view.turn, lift: shot.view.lift, ...near } }))

        // Each map is seen from each side, as many as go on one sheet.
        if (maps.length) shots = shots.slice(0, Math.max(1, Math.floor(12 / maps.length))).flatMap((shot) => maps.map((one) => ({ ...shot, map: one, caption: `${one}: ${shot.caption}` })))
        let drawn = null
        if (beside) {
          drawn = await referenceOf(bench, beside)
          shots = shots.slice(0, 1)
        }
        if (ago) {
          const was = await earlier(bench, doc, ago)
          shots = shots.slice(0, 4).flatMap((shot) => [{ ...shot, caption: `before: ${shot.caption}`, scene: bared(was.scene, hid).scene, was: true }, { ...shot, caption: `now: ${shot.caption}`, scene: shows }])
          lines.push(`Before: as it was ahead of ${was.gone.map((step) => `“${step.title}”`).join(', ')}.${was.gone.length < ago ? ` There are only ${was.gone.length} steps that can be taken back for a look.` : ''}`)
        }

        if (lit) lines.push(...meantSay(lit.name, chosen.select, lit, fine(Math.max(...boxSize(lit.about.box), Math.max(...boxSize(box)) / 50))))
        if (plane) lines.push(`Cut open at ${point(plane.at)}: what lies to ${wayPoint(plane.way)} of that is taken away, and the cut faces are filled in colours of their own.`)
        const how = { mode: mode ?? (lit ? (lit.body.faces.length < 4000 ? 'mesh' : 'clay') : undefined), fit, only: alone, names, grid, plane, marks, rulers, reference: drawn, bones: bones || null, weights: held, chosen: lit && { name: lit.name, meant: lit.meant }, of: doc.folder }
        const told = {}
        lines.push(...hidSay(hid, alone ? (fit.length > hid.length ? 'with nothing but what was asked for' : 'by itself') : 'among all else'))
        const canvas = await taken(bench, shows, shots, { ...how, told: (made) => Object.assign(told, made) })
        if (rulers) lines.push(`Its size: ${sizeSay(boxSize(box))}.`)
        lines.push(...tilesList(told.tiles))
        if (told.beside) lines.push(...besideSay(drawn, told.beside, shots[0].caption))
        if (marks) lines.push(...marksSay(told.marks, told.tiles, Math.max(...boxSize(box)), (part) => firstOf(bench, shows, null, part)))
        return seen(lines, canvas)
      })
    },

    measure({ model, objects, more = false, density }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const names = known(doc.scene, objects)
        const space = bench.space(doc)
        const lines = names.flatMap((name) => {
          const { box, pivot } = space.where(name)
          return [`${name}: ${isNothing(box) ? 'no body' : `${sizeSay(boxSize(box))}, ${boxSay(box)}, its middle at ${point(boxCentre(box))}`}, it turns about ${point(pivot)}`, ...(isNothing(box) ? [] : bodySay(space, name, { more, density }))]
        })
        const pairs = names.flatMap((one, i) => names.slice(i + 1).map((other) => [one, other])).slice(0, 15)
        for (const [one, other] of pairs) {
          const [a, b] = [space.around([one]), space.around([other])]
          if (isNothing(a) || isNothing(b)) {
            lines.push(`${one} and ${other}: ${plain(distance(space.pivot(one), space.pivot(other)))} m from place to place`)
            continue
          }
          const gap = space.gap(one, other)
          const middles = `from the middle of ${one} to that of ${other} it is ${point(sub(boxCentre(b), boxCentre(a)))}`
          if (gap.far < 1e-5) lines.push(`${one} and ${other} touch or run into one another; ${middles}`)
          else if (gap.inside) lines.push(`${gap.inside === 'one' ? one : other} lies inside ${gap.inside === 'one' ? other : one}, ${plain(gap.far)} m below its surface; ${middles}`)
          else lines.push(`${one} and ${other} are ${plain(gap.far)} m apart${gap.from ? `, between ${point(gap.from)} and ${point(gap.to)}` : ''}; ${middles}`)
        }
        return lines.join('\n')
      })
    },

    probe({ model, object, asks, places = 'scene', view, clip, time = 0, picture = false }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(model, { reads: true, files: true })
        const { scene } = doc
        const own = object === undefined ? null : known(scene, [object])[0]
        const pose = clip === undefined ? null : poseOf(scene, clipIn(scene, clip), time)
        const last = bench.sheets.get(bench.by)
        if (!asks?.length) throw new Error('probe wants asks, a list of what it is to find out: { "at": [x, y, z] } for a place, { "x": 320, "y": 200 } for a dot of the last picture, or { "select": … } for faces.')
        const answers = []
        const shown = []
        let place = null
        let failed = 0
        // How it looks there is told of a few places: its texture has to be made for that.
        const textured = asks.length <= BRIEF && asks.some(({ select }) => select === undefined)
        if (textured) await bench.seen(scene, { slow: false })
        for (const [i, ask] of asks.entries()) {
          try {
            const name = ask.object === undefined ? own : known(scene, [ask.object])[0]
            // What is asked about may be hidden, and so may what a picture showed by itself.
            const { scene: shows, hid } = bared(scene, name ? [name] : (ask.x !== undefined && !view && tileOf(ask, last, doc)?.only) || [])
            if (hid.length && textured) await bench.seen(shows, { slow: false })
            const at = hid.length ? { ...doc, scene: shows } : doc
            const { lines, shot, place: its } = ask.select !== undefined ? chosenAt(bench, at, pose, ask, name, places) : pointAt(bench, at, pose, ask, name, places, { view, last, textured })
            // Of many questions each has its place, how thick it is there, and what warns: the rest is asked of one alone.
            answers.push(`${i + 1}. ${lines[0]}`, ...(ask.select === undefined && asks.length > BRIEF ? lines.slice(1).filter((line) => /^ {2}(it goes|the place itself|the model was|this is of|on a copy)| m thick/.test(line)) : lines.slice(1)))
            shown.push({ ...shot, n: i + 1 })
            place = its
          } catch (error) {
            failed++
            answers.push(`${i + 1}. ${error.message}`)
          }
        }
        // Of one place alone also what lies on it, layer by layer.
        if (asks.length === 1 && place) {
          const all = (await bench.coats.partsAt(place.scene, place.name, place.at)).filter(({ part }) => part > 0.01)
          const say = ({ said, layer, part }) => `${said} ${titleOf(layer)} ${Math.round(part * 100)} %`
          const [own, paint] = [all.filter(({ look }) => look), all.filter(({ look }) => !look)]
          if (all.length) answers.push(`  what lies there, from the lowest up: ${[own.length ? `of the material ${own[0].look}: ${own.map(say).join(', ')}` : '', paint.length ? `of its paint: ${paint.map(say).join(', ')}` : ''].filter(Boolean).join('; ')}`)
        }
        if (asks.length > BRIEF && asks.some(({ select }) => select === undefined)) answers.push(`Of more than ${BRIEF} questions each has only its place: ask one alone for its face, its nearest edge and what to pass on.`)
        if (failed === asks.length) throw new Error(answers.length === 1 ? answers[0].slice(3) : answers.join('\n'))
        if (!picture) return answers.join('\n')
        if (!bench.painter) return [...answers, blind(bench)].join('\n')
        const shots = shown.slice(0, 9).map(({ n, name, view: from, chosen, spot }) => ({ caption: `${n}: ${name}`, view: from, chosen, alone: [name], spots: spot ? [{ at: spot, n }] : [], ...(clip === undefined ? {} : { clip: clipIn(scene, clip), time }) }))
        const told = {}
        const canvas = await taken(bench, scene, shots, { mode: 'mesh', of: doc.folder, told: (made) => Object.assign(told, made) })
        return seen([...answers, ...tilesList(told.tiles)], canvas)
      })
    },
  }
}

// litShots are the pictures of what a choice means: from where most of it is seen, and nearer where it is a small part.
function litShots({ name, about, frame }, space) {
  const whole = space.around([name])
  const looks = about.looks ?? unit(sub(about.centre, boxCentre(whole)), [0.5, 0.35, 0.8])
  const view = turnedTo(looks)
  const size = Math.max(...boxSize(whole))
  const own = Math.max(...boxSize(about.box), size * 0.02, frame.size * 1e-4)
  const all = { caption: `chosen of ${name}`, view }
  if (own > size * 0.6) return about.looks ? [all] : [all, { caption: 'from the other side', view: { turn: view.turn + 180, lift: view.lift } }]
  return [all, { caption: 'nearer', view: { ...view, at: about.centre, wide: own * 2.2 } }]
}

function marksSay(marks, tiles, size, isFirst) {
  if (!marks.length) return ['No place for a number: nothing is seen from there.']
  const say = fine(size)
  const one = ({ n, x, y, tile, hit }) => `  ${n}: ${hit.part.name}${hit.cut ? ', cut open there,' : ''} at ${say(hit.at)}, looks ${wayPoint(hit.looks)}${isFirst(hit.part) ? '' : ' (on a copy: probe says where that is on the first one)'}; dot ${Math.round(x + tiles[tile].x)}, ${Math.round(y + tiles[tile].y)}`
  return ['The numbered places, as mesh, sculpt and probe take them:', ...marks.map(one)]
}

// bodySay is what of a body is measured beyond its box, for all that lies in an object.
function bodySay(space, name, { more, density }) {
  const parts = space.parts(name).filter(({ made }) => made?.mesh.index.length)
  if (parts.some(({ made }) => made.error)) return []
  const masses = parts.map(({ made, matrix }) => massOf(made.mesh, matrix))
  const closed = parts.every(({ made }) => !made.open)
  const area = masses.reduce((sum, one) => sum + one.area, 0)
  const volume = masses.reduce((sum, one) => sum + Math.abs(one.volume), 0)
  const bodies = parts.map(({ made }) => bodyIn(made))
  const faces = bodies.reduce((sum, one) => sum + one.faces.length, 0)
  const quads = bodies.reduce((sum, one) => sum + one.faces.filter((face) => face.length === 4).length, 0)
  const triangles = parts.reduce((sum, { made }) => sum + made.mesh.index.length / 3, 0)
  const points = bodies.reduce((sum, one) => sum + one.points.length / 3, 0)
  const words = [closed ? `closed, holds ${volumeSay(volume)}` : parts.length === 1 ? 'not closed' : `${parts.filter(({ made }) => made.open).length} of its ${parts.length} bodies are not closed`, `surface ${areaSay(area)}`, `${facesSay(faces)}${quads ? ` (${quads === faces ? '' : `${quads} `}of four corners)` : ''}, ${pointsSay(points)}${triangles === faces ? '' : `, ${count(triangles, 'triangle')}`}`]
  if (parts.length > 1) words.unshift(`${parts.length} bodies${closed ? ', those that run into one another counted twice' : ''}`)
  const lines = [`  ${words.join('; ')}`]
  if (density && closed) lines.push(`  at ${plain(density)} kg/m³ it weighs ${weightSay(volume * density)}`)
  else if (density) lines.push('  it holds nothing that could weigh: only a closed body does')
  if (!more) return lines
  // The middle of all, each as heavy as it is large.
  const heavy = masses.map((one) => (closed ? Math.abs(one.volume) : one.area))
  const all = heavy.reduce((sum, n) => sum + n, 0) || 1
  const middle = masses.reduce((sum, one, i) => add(sum, mul(one.middle, heavy[i] / all)), [0, 0, 0])
  const foot = standing(parts, middle)
  const side = foot?.to && Object.entries(WAYS).slice(0, 6).filter(([word]) => word !== 'up' && word !== 'down').reduce((a, b) => (dot(b[1], foot.to) > dot(a[1], foot.to) ? b : a))[0]
  lines.push(`  the middle of its ${closed ? 'mass' : 'surface'} is ${point(middle)}: by itself it ${foot && foot.within > 1e-6 ? `stands, ${plain(foot.within)} m from tipping over${side ? ` to the ${side}` : ''}` : 'does not stand on what it touches the ground with'}`)
  const seen = new Set()
  for (const { made, matrix, object } of parts) {
    if (seen.has(made) || seen.size >= 8) continue
    seen.add(made)
    const walls = wallsOf(made)
    if (!walls) continue
    const [part] = new Reach([{ made, matrix, object }]).parts
    lines.push(`  ${parts.length > 1 ? `${object.name}: ` : ''}it is ${plain(walls.usual * part.size)} m thick for the most, and at the thinnest, ${point(moved(part.matrix, walls.at))}, ${plain(walls.least * part.size)} m`)
  }
  return lines
}

// ---- what probe answers

// waysSay tells of the lines that chosen edges make, the longest first, through which places each goes: a path for a tube that
// lies along a rim, for a stroke or for a seam.
function waysSay({ body, frame, about }, places, say) {
  const long = about.loops.map(({ points, closed }) => {
    const line = (closed ? [...points, points[0]] : points).map((i) => pointOf(body.points, i))
    const at = [0]
    for (let i = 1; i < line.length; i++) at.push(at[i - 1] + distance(line[i - 1], line[i]))
    return { line, at, closed, long: at.at(-1) }
  }).sort((a, b) => b.long - a.long) // prettier-ignore
  return long.slice(0, WAYS_TOLD).map(({ line, at, closed, long: whole }, n) => {
    const many = Math.min(WAY_PLACES, line.length - 1)
    const through = Array.from({ length: closed ? many : many + 1 }, (_, k) => {
      const far = (whole * k) / many
      const i = Math.max(1, at.findIndex((one) => one >= far - 1e-12))
      const t = (far - at[i - 1]) / (at[i] - at[i - 1] || 1)
      const p = line[i - 1].map((one, c) => one + (line[i][c] - one) * t)
      return say(places === 'body' ? p : moved(frame.matrix, p))
    })
    return `  way ${n + 1}, ${say.one(whole * frame.size)} m${closed ? ', closed,' : ''} goes through [${through.join(', ')}]`
  })
}

// chosenAt answers what a choice means.
function chosenAt(bench, doc, pose, { select, as }, name, places) {
  if (!name) throw new Error('Say of which object: a choice is about one body.')
  const space = bench.space(doc, pose)
  const found = meantOf(space, name, select, { places, as })
  const say = fine(Math.max(...boxSize(found.about.box), 1e-4))
  const copies = space.parts(name).filter((one) => one.object.name === name).length
  const lines = [...meantSay(name, select, found, say), ...(copies > 1 ? [`  it is there ${copies} times: this is told of the first, and a change is of all`] : []), ...(found.bent ? ['  it is bent now: the choice is of it at rest, as a change takes it, and its places are told as it stands now'] : [])]
  const { meant: m, about } = found
  if (m.as === 'edges') lines.push(...waysSay(found, places, say))
  if (m.as === 'faces' && m.faces.length <= 24) lines.push(`  by their numbers, which change with the mesh: ${JSON.stringify({ faces: m.faces })}`)
  lines.push(`  to pass on: ${JSON.stringify({ object: name, select, ...(places === 'body' ? { places } : {}) })}`)
  const [shot] = litShots({ name, about, frame: found.frame }, space).slice(-1)
  return { lines, shot: { name, view: { ...shot.view, at: about.centre, wide: Math.max(...boxSize(about.box), found.frame.size * 1e-3) * 2.2 }, chosen: { name, meant: m } } }
}

// partsIn are the bodies that a ray can meet: of all that a scene shows, of some of it, or of one object.
function partsIn(bench, scene, pose, { name = null, only = null } = {}) {
  if (name) return new Space(scene, bench.builder, pose).parts(name)
  const seen = only && shownWith(scene, only)
  return placed(scene, bench.builder, pose, (one) => !one.hidden && (!seen || seen(one)))
}

// tileAt is the picture that a dot lies in: of the last that this AI got of the model, or as a view says.
function tileAt({ x, y }, view, last, doc) {
  if (view) {
    if (!view.at || !view.wide) throw new Error('view takes what look says of a picture: { turn, lift, at, wide, size }.')
    const [w, h] = view.size ?? tileFor(1).slice(1)
    const { turn = START.turn, lift = START.lift, at, wide, fov = START.fov } = view
    return { x: 0, y: 0, w, h, state: nearer({ ...START, turn, lift, fov, target: at }, { wide }, w / h), caption: 'in that view', only: null, plane: null }
  }
  if (!last || last.folder !== doc.folder) throw new Error(`You have no picture of ${doc.name} yet that a dot could be in: look first, or say the view.`)
  const tile = tileOf({ x, y }, last, doc)
  if (!tile) throw new Error(`The dot ${x}, ${y} is in none of the last pictures: ${last.tiles.map((one) => `${one.caption || 'all'} is ${spanOf(one)}`).join('; ')}.`)
  // In a picture of some objects alone the others may be hidden or not.
  const told = (of) => JSON.stringify(of, tile.only ? (key, value) => (key === 'hidden' ? undefined : value) : undefined)
  return { ...tile, plane: last.plane, changed: !tile.was && told(tile.scene) !== told(doc.scene) }
}

// tileOf is the one of the last pictures that a dot lies in, or undefined.
const tileOf = ({ x, y }, last, doc) => (last?.folder === doc.folder ? last.tiles.find((one) => x >= one.x && y >= one.y && x < one.x + one.w && y < one.y + one.h) : undefined)

// pointAt answers what is at a dot of a picture, at a place, or where a ray goes.
function pointAt(bench, doc, pose, ask, name, places, { view, last, textured }) {
  const words = []
  let { scene } = doc
  let now = pose
  let hit
  let asked
  const spotted = (place) => new Space(scene, bench.builder, now).spotted(place, name ?? undefined)
  if (typeof view?.at === 'string') view = { ...view, at: spotted(view.at) }
  if (ask.x !== undefined || ask.y !== undefined) {
    if (ask.x === undefined || ask.y === undefined) throw new Error('A dot of a picture is x and y.')
    const tile = tileAt(ask, view, last, doc)
    if (tile.changed) words.push('  the model was changed since that picture: this is what is there now')
    if (tile.was) ((scene = tile.scene), words.push('  this is of the model as it was'))
    if (tile.clip) now = poseOf(scene, scene.clips[tile.clip] ? tile.clip : null, tile.time)
    const camera = new Eye(tile.state).frame(tile.w / tile.h)
    const { from, way } = rayOf(camera, ask.x - tile.x + 0.5, ask.y - tile.y + 0.5, tile)
    asked = `the dot ${ask.x}, ${ask.y}${tile.caption ? ` (${tile.caption})` : ''}`
    hit = new Reach(partsIn(bench, scene, now, { name, only: tile.only }), tile.plane).meet(from, way)
    if (!hit) throw new Error(`At ${asked} there is ${name ? `nothing of ${name}` : 'nothing but what is behind'}.`)
  } else if (ask.from !== undefined) {
    if (ask.way === undefined) throw new Error('A ray is from, a place, and way: a direction, or up, down, left, right, front or back.')
    const way = readWay(ask.way, 'way')
    const from = spotted(ask.from)
    asked = `the ray from ${point(from)} along ${wayPoint(way)}`
    hit = new Reach(partsIn(bench, scene, now, { name })).meet(from, way)
    if (!hit) throw new Error(`${asked[0].toUpperCase()}${asked.slice(1)} meets ${name ? `nothing of ${name}` : 'nothing'}.`)
    words.push(`  it goes ${plain(hit.far)} m until there`)
  } else if (ask.at !== undefined) {
    const reach = new Reach(partsIn(bench, scene, now, { name }))
    if (!reach.parts.length) throw new Error(`${name ?? doc.name} has no body.`)
    if (places === 'body' && !name) throw new Error('Say of which object: a place of its own is about one body.')
    const isNamed = typeof ask.at === 'string'
    const at = isNamed ? spotted(ask.at) : places === 'body' ? moved(reach.parts[0].matrix, ask.at) : ask.at
    hit = reach.nearest(at)
    asked = isNamed ? quoted(ask.at) : `nearest to ${point(ask.at)}`
    if (hit.far > 1e-6) words.push(`  the place itself is ${plain(hit.far)} m ${!hit.part.made.open && surfaceOf(hit.part.made).skin.holds(moved(hit.part.back, at)) ? 'inside it, below its surface' : 'off its surface'}`)
  } else throw new Error('Ask with x and y (a dot of a picture), with at (a place), with from and way (a ray), or with select (a choice).')
  const { lines, edge, head } = placeSay(bench, scene, now, hit, places)
  // What it is painted with was made of it at rest, so a bent one is asked about there.
  const own = [hit.part.object, hit.part.made.bent ?? hit.part.made, hit.part.material, scene]
  const isAsked = textured && scene === doc.scene && !hit.cut
  const isLate = isAsked && bench.coats.isSlow(...own)
  const still = stillOf(hit)
  const texture = isAsked && !isLate && bench.coats.seenAt(...own, still)
  if (isLate) lines.push(`  its texture there is not told: that of ${hit.part.name} has still to be made, which takes long on so many faces. Once look has shown it painted it is at hand`)
  if (texture) lines.push(`  its texture there: colour ${texture.colour}, roughness ${round(texture.roughness, 2)}, metalness ${round(texture.metalness, 2)}`)
  const long = Math.max(...boxSize(boxAround([{ made: hit.part.made, matrix: product(hit.part.matrix, matrixOf(mul(hit.part.made.shift ?? [0, 0, 0], -1), STILL, [1, 1, 1])) }])))
  return { lines: [`${asked}: ${hit.part.name}${hit.cut ? ', inside of it, where it is cut open' : ''}, ${head}`, ...words, ...lines], shot: { name: hit.part.name, view: { ...turnedTo(hit.looks), at: hit.at, wide: clamp(edge * 14, long * 0.02, long * 1.2) }, spot: hit.at }, place: texture ? { name: hit.part.name, at: still, scene } : null }
}

// placeSay tells of a place on a surface: { head, lines, edge }, edge being how long the edges of its face are.
function placeSay(bench, scene, pose, hit, places) {
  const { part, face } = hit
  const surface = surfaceOf(part.made)
  const { body } = surface
  const inBody = places === 'body'
  const told = placeAt(surface, hit)
  const corners = body.faces[face]
  const own = (i) => [body.points[i * 3], body.points[i * 3 + 1], body.points[i * 3 + 2]]
  const there = (p) => (inBody ? p : moved(part.matrix, p))
  const along = (v) => (inBody ? v : unit(aimed(part.matrix, v)))
  const size = inBody ? 1 : part.size // of a length there
  const edge = corners.reduce((sum, i, k) => sum + distance(moved(part.matrix, own(i)), moved(part.matrix, own(corners[(k + 1) % corners.length]))), 0) / corners.length
  const say = fine(edge * 4)
  const [at, looks] = inBody ? [hit.body, told.looks] : [hit.at, hit.looks]

  const words = [`face ${face} of ${body.faces.length}, ${corners.length} corners: ${corners.slice(0, 6).map((i) => `${i} ${say(there(own(i)))}`).join(', ')}${corners.length > 6 ? ' …' : ''}`]
  words.push(`material ${body.looks?.[face] ?? part.material ?? 'none'}`)
  if (body.tags?.[face]?.length) words.push(`tags ${listed(body.tags[face], 10)}`)
  const close = corners.reduce((a, b) => (distance(own(b), hit.body) < distance(own(a), hit.body) ? b : a))
  const marks = Object.entries(body.marks ?? {}).filter(([, list]) => list[close] > 0)
  if (marks.length) words.push(`marks ${marks.map(([name, list]) => `${name} ${plain(list[close])}`).join(', ')}`)
  const { a, b, far, turn } = told.edge
  const second = [`nearest edge ${a} to ${b}, ${say.one(far * size)} m off, ${say(there(own(a)))} to ${say(there(own(b)))}, ${turn === null ? (told.edge.faces === 1 ? 'open' : `with ${told.edge.faces} faces`) : `its faces turn by ${Math.round(turn)}°`}`]
  if (told.uv) second.unshift(`uv [${told.uv.map((n) => round(n, 3)).join(', ')}]`)
  const third = [part.made.open ? (told.thick ? `${say.one(told.thick * size)} m through to the next face behind it; not closed` : 'open: nothing behind it') : told.thick ? `${say.one(told.thick * size)} m thick, straight through` : 'of no thickness', bendSay(told.bend, size, say, along)]
  const lines = [words.join('; '), second.join('; '), third.join('; ')]
  if (part.object?.shape === 'person') {
    // The places with names that lie next to it: words that a brush takes too.
    const named = new Space(scene, bench.builder, pose).persons(part.name).flatMap((one) => Object.entries(one.places).map(([word, there]) => ({ word, far: distance(there.at, hit.at) })))
    const near = named.sort((one, other) => one.far - other.far).slice(0, 3)
    if (near.length) lines.push(`near its ${near.map(({ word, far }) => `${word} (${say.one(far)} m)`).join(', ')}`)
  }

  // Tools take a place of the first of several copies.
  const first = firstOf(bench, scene, pose, part)
  // Of small faces a few round the place are meant, and of a large one it is that one.
  const span = Math.max(...boxSize(boxOf(body.points))) * part.size
  const radius = Math.min(edge * 1.5, span * 0.15)
  const about = (r) => (radius > edge * 0.7 ? { radius: Number(say.one(r)) } : {})
  const pass = first && !inBody ? { object: part.name, select: { near: at.map((n) => Number(say.one(n))), ...about(radius) } } : { object: part.name, places: 'body', select: { near: hit.body.map((n) => Number(say.one(n))), ...about(radius / part.size) } }
  if (part.made.bent) {
    // Where the same place of its skin is when nothing bends it.
    const near = stillOf(hit).map((n) => Number(say.one(n)))
    Object.assign(pass, { object: part.name, places: 'body', select: { near, ...about(radius / part.size) } })
    lines.push('it is bent now: a change is made of it at rest, so the place below is where this is then, in the body’s own')
  } else if (!first) lines.push('on a copy: a change is made on the first one, so the place below is told in the body’s own')
  else if (!inBody && !isPlain(part.matrix)) lines.push(`in the body’s own place ${say(hit.body)}, looking ${wayPoint(told.looks)}`)
  lines.push(`to pass on: ${JSON.stringify(pass)}`)
  return { head: `at ${say(at)}, looking ${wayPoint(looks)}`, lines: lines.map((line) => `  ${line}`), edge }
}

// stillOf is a place of a body where it is while nothing bends it, in its own place.
function stillOf({ part: { made }, triangle, body: at }) {
  if (!made.bent) return at
  const { corners, body } = surfaceOf(made)
  return sameOn(corners[triangle], body.points, bodyIn(made.bent).points, at)
}

// sameOn is a place on a triangle as it lies on the same one elsewhere.
function sameOn(corners, points, others, at) {
  const shares = sharesOf(points, corners, at)
  return [0, 1, 2].map((k) => shares.reduce((sum, share, i) => sum + others[corners[i] * 3 + k] * share, 0))
}

const isPlain = (m) => m.every((n, i) => Math.abs(n - (i % 5 ? 0 : 1)) < 1e-9)

// firstOf says whether a body is the first of the copies that there are of it, the one that a change is told on.
function firstOf(bench, scene, pose, part) {
  const [one] = new Reach(new Space(scene, bench.builder, pose).parts(part.name).filter(({ object }) => object.name === part.name)).parts
  return Boolean(one) && one.matrix.every((n, i) => Math.abs(n - part.matrix[i]) < 1e-6)
}

function bendSay({ kind, radius, other, along }, size, say, there) {
  const r = `${say.one(radius * size)} m`
  if (kind === 'flat') return 'flat there'
  if (kind === 'ball') return `it bulges like a ball of about ${r} radius`
  if (kind === 'bowl') return `it is hollow like a bowl of about ${r} radius`
  if (kind === 'ridge') return `it is round like a rod of about ${r} radius that runs along ${wayPoint(there(along))}`
  if (kind === 'groove') return `it is a groove of about ${r} radius that runs along ${wayPoint(there(along))}`
  return `it is a saddle, of about ${r} radius one way and ${say.one(other * size)} m the other`
}
