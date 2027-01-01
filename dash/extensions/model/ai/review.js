// review.js: a model judged as by somebody who did not make it. An AI that looks at its own work sees what it meant to make; so this
// shows it from far, from the middle and from near, the near pictures where its surface is barest and where it is richest, tells by
// numbers how much there is to see on it (detail.js), and says what it still wants (doc/wants.js). Each round is kept, so that the next
// says what became better.
import { poseOf } from '../anim/pose.js'
import { bodies } from '../doc/check.js'
import { isAlive, withoutGround } from '../doc/wants.js'
import { placed } from '../geo/build.js'
import { Reach } from '../geo/reach.js'
import { boxSize, distance, isNothing } from '../geo/vec.js'
import { START, Eye, fitting } from '../view/eye.js'
import { litFor } from '../view/sheet.js'
import { World } from '../view/world.js'
import { maskOf } from './beside.js'
import { LONG, WIDTHS, bareOf, coloursOf, detailOf } from './detail.js'
import { bared, shownWith } from './look.js'
import { rayOf } from './notes.js'
import { planSay, wantsIn, wantsSay } from './plan.js'
import { referenceOf, tilesSay, turnedTo } from './sight.js'
import { count, headOf, listed } from './words.js'

const SIDES = [[34, 22], [214, 22], [0, 6]] // from where it is measured: two corners and the front
const BARE = 0.015 // what shows less light and dark than this from near is bare
const NEAR = { phone: 2.5, game: 3.5, hero: 5 } // a near picture shows such a part of the model's length

// What models have that people made for a living, in the same light: the finest light and dark, and that of its parts.
const KNOWN = 'Worn and rich things by people who do this for a living have 8 to 30 at the finest and 10 to 15 at the widest, clean new ones 2 to 8 and 4 to 14'

const percent = (n) => `${Math.round(n * 100)} %`
const one = (n) => Number((n * 100).toFixed(1))

// boxed is where in a picture something is: { left, top, width, height }, or null where it is clear all over.
function boxed(image) {
  const { data, width, height } = image
  let [left, right, top, low] = [width, -1, height, -1]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 250) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      low = Math.max(low, y)
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: low - top + 1 }
}

// measured takes pictures of a scene in even light from some sides, each so large that the thing is LONG dots long, and tells of all
// of them: { bands, bare, colours, spots, bodies }. spots are places of its surface, { at, looks, name, side, fine }, a cell each.
function measured({ painter, builder, pictures }, scene, names) {
  const plain = { ...scene, world: { light: 'studio', ground: 'none', background: 'clear' } }
  const world = new World(builder, { patch: painter.patch, picture: (...of) => pictures.texture(...of) })
  const spots = []
  const bands = WIDTHS.map(() => [])
  const all = []
  let reach
  try {
    world.show(plain, { mode: 'material', seen: names ? shownWith(plain, names) : null })
    world.pose(poseOf(plain, null, 0))
    reach = new Reach(placed(plain, builder, null, (object) => !object.hidden && (!world.seen || world.seen(object))))
    for (const [turn, lift] of SIDES) {
      const state = fitting({ ...START, turn, lift }, world.pointsOf(), 1, 0.02)
      const shoot = (size, samples) => painter.shoot(world, new Eye(state), { width: size, height: size, samples, clear: true })
      const small = boxed(shoot(256, 1))
      if (!small) continue
      const size = Math.min(2048, Math.round((256 * LONG) / Math.max(small.width, small.height)))
      const eye = new Eye(state)
      const image = painter.shoot(world, eye, { width: size, height: size, samples: painter.soft ? 8 : 24, clear: true })
      const own = detailOf(image)
      own.bands.forEach((n, k) => bands[k].push(n))
      all.push(coloursOf(image))
      for (const cell of own.cells) {
        const { from, way } = rayOf(eye.camera, cell.x, cell.y, { w: size, h: size })
        const hit = reach.meet(from, way)
        if (hit) spots.push({ at: hit.at, looks: hit.looks, seen: way.map((n) => -n), name: hit.part.name, side: sideOf(hit.looks), fine: cell.fine })
      }
    }
  } finally {
    world.dispose()
  }
  const mean = (list) => list.reduce((sum, n) => sum + n, 0) / (list.length || 1)
  return { bands: bands.map(mean), bare: bareOf(spots, BARE), spots, reach, colours: all.find(Boolean) ?? null }
}

// clearOf is from where a place is looked at from near: right before it, or from where it was seen where something else would stand between.
function clearOf({ at, looks, seen }, reach, wide) {
  const out = looks.reduce((sum, n, k) => sum + n * seen[k], 0) < 0 ? looks.map((n) => -n) : looks
  return reach.meet(at.map((n, k) => n + out[k] * wide * 0.01), out)?.far < wide * 3 ? seen : out
}

// sideOf is which side of a thing looks some way, in a word.
function sideOf([x, y, z]) {
  const [a, b, c] = [x, y, z].map(Math.abs)
  if (b >= a && b >= c) return y > 0 ? 'top' : 'bottom'
  if (c >= a) return z > 0 ? 'front' : 'back'
  return x > 0 ? 'right' : 'left'
}

// barest are the sides of bodies with the most bare places: [{ name, side, bare, share }], share being how much of all that is seen it is.
function barest(spots) {
  const sides = new Map()
  for (const { name, side, fine } of spots) {
    const key = `${name}\n${side}`
    const own = sides.get(key) ?? { name, side, count: 0, bare: 0 }
    own.count++
    if (fine < BARE) own.bare++
    sides.set(key, own)
  }
  return [...sides.values()].filter((side) => side.bare / side.count > 0.4 && side.bare / spots.length > 0.01).sort((a, b) => b.bare - a.bare).map((side) => ({ ...side, share: side.count / spots.length, bare: side.bare / side.count }))
}

// placesOf picks places far from one another whose neighbourhood has the least to see, or the most: of another side or another body
// each, as long as there is one.
function placesOf(spots, long, many, sign) {
  const wide = long / 8
  const scored = spots.map((spot) => {
    const near = spots.filter((other) => other.side === spot.side && distance(other.at, spot.at) < wide)
    return { ...spot, score: (sign * near.reduce((sum, { fine }) => sum + Math.min(fine, 0.4), 0)) / near.length, near: near.length }
  })
  const room = scored.filter(({ near }) => near >= 4)
  const out = []
  const sorted = (room.length ? room : scored).sort((a, b) => a.score - b.score)
  for (const again of [false, true]) {
    for (const spot of sorted) {
      if (out.length === many) return out
      if (out.every((other) => distance(other.at, spot.at) > long / 3.2 && (again || other.name !== spot.name || other.side !== spot.side))) out.push(spot)
    }
  }
  return out
}

// goalSay sets what was measured beside a picture that shows what is wanted: how much there is to see on that, and its colours.
function goalSay({ path, dots, bounds }, own) {
  const { bands } = detailOf(dots)
  const colours = coloursOf(dots)
  const lines = []
  if (bounds >= LONG * 0.7) lines.push(`${path} has ${WIDTHS.map((_, k) => one(bands[k])).join(', ')} at those widths.`)
  else lines.push(`${path} shows the thing only ${bounds} dots long, too few to tell how fine it is.`)
  if (colours && own) lines.push(`Its colours: ${coloursSay(colours)}. ${setApart(colours, own)}`)
  return lines
}

const coloursSay = ({ hues, dark, middle, light, strong }) => `${hues.map(({ colour, share }) => `${colour} ${percent(share)}`).join(', ')}; brightness from ${dark} in its darkest places over ${middle} to ${light} in its lightest, of 100; colours ${strong} strong, of 100`

// setApart says in words where the colours of the model are another than those of its goal.
function setApart(goal, own) {
  const words = []
  const off = (key, much, more, less) => {
    const by = own[key] - goal[key]
    if (Math.abs(by) > much) words.push(by > 0 ? more : less)
  }
  off('middle', 6, 'lighter on the whole', 'darker on the whole')
  off('dark', 5, 'without its dark places', 'darker in its dark places')
  off('light', 12, 'brighter where it is bright', 'without its bright places')
  off('strong', 4, 'of stronger colours', 'greyer')
  return words.length ? `Against it the model is ${listed(words)}.` : 'The model has about the same.'
}

// The goal as dots: what is the thing in it, by what is behind it or by the box that somebody gave, LONG dots long where it has so many.
async function goalOf(bench, said) {
  const { picture, box } = typeof said === 'string' ? { picture: said } : said
  const { path, image, width, height, dots } = await referenceOf(bench, picture)
  const [x, y, w, h] = box ?? [0, 0, width, height]
  const mask = box ? null : maskOf(dots)
  const found = mask?.how ? mask : null
  const canvas = (wide, high) => Object.assign(document.createElement('canvas'), { width: wide, height: high })
  let bounds = Math.max(w, h)
  let part = [x, y, w, h]
  if (found) {
    let [left, right, top, low] = [found.w, -1, found.h, -1]
    found.data.forEach((n, i) => {
      if (!n) return
      left = Math.min(left, i % found.w)
      right = Math.max(right, i % found.w)
      top = Math.min(top, Math.floor(i / found.w))
      low = Math.max(low, Math.floor(i / found.w))
    })
    part = [(left / found.w) * width, (top / found.h) * height, ((right - left + 1) / found.w) * width, ((low - top + 1) / found.h) * height]
    bounds = Math.round(Math.max(part[2], part[3]))
  }
  const k = Math.min(1, LONG / Math.max(part[2], part[3]))
  const sheet = canvas(Math.max(8, Math.round(part[2] * k)), Math.max(8, Math.round(part[3] * k)))
  const paper = sheet.getContext('2d', { willReadFrequently: true })
  paper.drawImage(image, ...part, 0, 0, sheet.width, sheet.height)
  const own = paper.getImageData(0, 0, sheet.width, sheet.height)
  if (found) {
    for (let v = 0; v < sheet.height; v++) {
      for (let u = 0; u < sheet.width; u++) {
        const at = [(part[0] + u / k) / width, (part[1] + v / k) / height].map((n, i) => Math.min([found.w, found.h][i] - 1, Math.floor(n * [found.w, found.h][i])))
        if (!found.data[at[1] * found.w + at[0]]) own.data[(v * sheet.width + u) * 4 + 3] = 0
      }
    }
  }
  // What an AI is shown of it: all of it, at most so large as it can make out.
  const shown = Math.min(1, 1280 / Math.max(width, height))
  const view = canvas(Math.round(width * shown), Math.round(height * shown))
  view.getContext('2d').drawImage(image, 0, 0, view.width, view.height)
  return { path, dots: own, bounds, view, sure: Boolean(found || box) }
}

const ASKS = [
  'From far: is it at once the thing that it is to be, by its outline and its two or three large colours? Is anything out of proportion?',
  'From the middle: what belongs on such a thing and is not there, on this side and behind? What has no way to open, no hinge, nothing that holds it? Is anything hung in the air, sunk in, crossed by something else, or repeated so that one sees it?',
  'In clay: paint hides what the form lacks. Between its large forms and its screws there has to be a size of its own, a tenth to a thirtieth of the length: frames, sunk panels, ribs, plates, steps and lips, or folds, pads and hollows. Which sides are one smooth piece there, and what does the real thing have on them? Where does a gap between two parts show as a black slit with nothing behind it?',
  'From near: does each part look made of something, with an edge that catches light, or like plastic? Is wear where hands, feet and ground touch it and where it was struck, or spread evenly over everything? Can what is written be read, and is it straight, whole and in its place?',
]

// The same of somebody, or of a creature.
const ALIVE = [
  ASKS[0],
  'From the middle: who is it, how old, and what does the face or the body do just now? Does the head sit well on its neck, and the neck on something? Are both halves too much alike? What belongs to such a one and is not there, also behind: ears with a rim and a hollow, nostrils, eyelids with a thickness, folds, claws?',
  'In clay: paint hides what the form lacks. Between the large forms and the pores there has to be a size of its own: cheekbones, pads of the cheeks, temples, the corner of the jaw, folds that swell on both sides, cords of the neck. Where is it one smooth curve, like a doll, or lumpy without a bone or a muscle under it?',
  'From near: does light go into the skin, and is its colour another where blood, bone or dirt lies under it, or are the spots strewn evenly? Do the eyes look at something, wet and with a dark rim under the lid? Is the mouth dark and wet inside? Is anything like wire, plastic or a cut by a machine?',
]

export const reviewTools = ({ desk, seen, blind, taken, known }) => ({
  review({ model, objects, goal }, call) {
    return desk.on(call, async (bench) => {
      const doc = await bench.doc(model, { reads: true, files: true })
      if (!bench.painter) return blind(bench)
      const said = objects?.length ? known(doc.scene, objects) : null
      const { scene } = bared(doc.scene, said ?? [])
      await bench.seen(scene)
      // What it stands on is no part of it: of a floor nothing is measured.
      const all = bodies(scene, bench.builder)
      const own = withoutGround(all)
      const names = said ?? (own.length < all.length ? [...new Set(own.map(({ name }) => name))] : null)
      const box = bench.space({ ...doc, scene }).around(names ?? scene.objects.filter((object) => !object.hidden).map(({ name }) => name))
      if (isNothing(box)) throw new Error(`${doc.name} has nothing in it that shows yet: make its large forms first, then review.`)
      const long = Math.max(...boxSize(box))
      const now = measured(bench, scene, names)
      const wanted = goal ?? scene.plan?.goal?.[0]
      const against = wanted ? await goalOf(bench, wanted) : null

      const key = `${doc.folder}\n${said ?? ''}`
      const before = bench.reviews.get(key)
      const round = (before?.round ?? 0) + 1
      bench.reviews.set(key, { round, bands: now.bands, bare: now.bare })

      const was = (own, old) => (before ? ` (${one(old)} the round before)` : '')
      const lines = [headOf(doc.name, doc.scene, bench.measured(doc.scene)), `Round ${round}.`]
      if (!said) lines.push(...planSay(doc.scene))
      lines.push(
        `How much there is to see on it, as light and dark in hundredths, by how wide that is, from 1/${WIDTHS[0]} to 1/${WIDTHS.at(-1)} of its length: ${now.bands.map((n, k) => `${one(n)}${was(n, before?.bands[k])}`).join(', ')}. ${KNOWN}.`,
        `Bare from near: ${percent(now.bare)} of it${before ? ` (${percent(before.bare)} the round before)` : ''}. ${baresSay(barest(now.spots))}`,
      )
      if (now.colours) lines.push(`Its colours in even light: ${coloursSay(now.colours)}.`)
      if (against) lines.push(...(against.sure ? goalSay(against, now.colours) : [`In ${against.path} the thing does not stand before one plain colour: goal { "picture", "box": [x, y, width, height] } says where it is, in dots, and then its colours and how fine it is are told too.`]))

      const level = doc.scene.plan?.level ?? 'game'
      const wide = long / (NEAR[level] ?? NEAR.game)
      const spots = [...placesOf(now.spots, long, 3, 1).map((spot) => ({ ...spot, what: 'bare' })), ...placesOf(now.spots, long, 3, -1).map((spot) => ({ ...spot, what: 'rich' }))]
      const fit = names ? { fit: names, only: Boolean(said) } : {}
      // It is judged in the light that it will be shown in.
      const shown = litFor(scene)
      const whole = await taken(bench, shown, [
        { caption: 'from far', view: { turn: 34, lift: 14, wide: long * 5 } },
        { caption: 'front', view: { turn: 0, lift: 6 } },
        { caption: 'from a corner', view: { turn: 34, lift: 22 } },
        { caption: 'from behind', view: { turn: 214, lift: 22 } },
      ], { ...fit, of: doc.folder }) // prettier-ignore
      const clay = await taken(bench, shown, [
        { caption: 'in clay, from a corner', view: { turn: 34, lift: 22 }, mode: 'clay' },
        { caption: 'in clay, front', view: { turn: 0, lift: 6 }, mode: 'clay' },
      ], fit) // prettier-ignore
      const near = spots.length ? await taken(bench, shown, spots.map((spot) => ({ caption: `near, ${spot.what}: ${spot.name}, ${spot.side}`, view: { ...turnedTo(clearOf(spot, now.reach, wide)), at: spot.at, wide } })), { ...fit, of: doc.folder }) : null
      const wants = said ? [] : wantsIn(bench, doc.scene)
      const found = bench.found(doc.scene)
      lines.push(...wantsSay(doc.scene, wants))
      if (found.length) lines.push(`The check finds ${count(found.length, 'thing')} that may be wrong: check tells them.`)
      lines.push(
        `The ${against ? 'first picture is what is wanted, the second' : 'first picture'} is all of it, the ${against ? 'third' : 'second'} is its form alone, in clay, and the last is near, where it is barest and where there is the most to see. ${near ? tilesSay(bench.sheets.get(bench.by).tiles) : ''}`,
        'Now judge it as somebody who did not make it, and who knows the real thing:',
        ...(isAlive(scene) ? ALIVE : ASKS).map((ask) => `- ${ask}`),
        `Write down the three worst things${against ? ', part by part against the picture' : ''}, the large ones before the small. Mend those, then review again. ${round < 3 ? 'Nobody has made such a thing in fewer than three rounds.' : 'It is done when a round finds nothing that somebody would see who comes as near as it is meant for.'}`,
      )
      return seen(lines, against?.view, whole, clay, near)
    })
  },
})

const baresSay = (sides) => (sides.length ? `Most of that: ${sides.slice(0, 6).map(({ name, side, bare, share }) => `${name}, ${side} (${percent(bare)} of it, ${percent(share)} of what shows)`).join('; ')}. Even glass, polished metal and a calm place to rest the eye are bare too: what counts is whether the real thing would be.` : 'No side of it is bare for the most part.')
