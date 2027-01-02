// sculpt.js: the tool that works on a body with brushes. Strokes that come one call after the other are one change of the
// body, which grows: so they stay a list that can be read, and the last of them can be taken back. All of it is tried
// before anything is written: a stroke that misses the body, or a mesh too coarse for a brush, leaves the model as it was,
// and says what would do.
import { change } from '../doc/edit.js'
import { readStrictly } from '../doc/fields.js'
import { cleanName, find } from '../doc/scene.js'
import { BRUSHES, STROKE, begin, deepOf, grainAt, stroke } from '../geo/brush.js'
import { bodyIn, placed, saidOf } from '../geo/build.js'
import { step as stepped } from '../geo/change.js'
import { LARGEST } from '../geo/limits.js'
import { KINDS as PICTURES, isLost } from '../geo/picture.js'
import { leanOf } from '../geo/stamp.js'
import { RAD, add, boxOf, boxSize, clamp, dot, length, mul, round, sub, unit } from '../geo/vec.js'
import { thinSay } from './mesh.js'
import { START, Eye, fitting } from '../view/eye.js'
import { Touch } from '../view/touch.js'
import { aloneIn, bared, besideRest, claySay, hidSay, isSlow, restSay, standsBetween } from './look.js'
import { Space } from './place.js'
import { frameOf, hasBody, intoBody, noBody, tunedOf } from './within.js'
import { count, plain, point } from './words.js'

const DEEP = 0.5 // of its radius: a crease that goes in further is ragged
const LISTED = 12 // strokes that are told of by themselves
const WANTED = 4 // edges within the radius of a brush, for it to work well
const FINE = 5 // and so many where a stroke makes them itself
const LEAST = 1.6 // and fewer than that is no use
const NEAR = 2 // radii that a place may lie off the surface to be taken to it
const JUST = 0.05 // of how thick a wall is: a place that is no further than that from one side of it is meant to be on that side
const MOST = LARGEST / 2 // faces that a remesh gives by itself
const MANY = 2000 // strokes of one change

const placesOf = ({ at, path }) => path ?? (at ? [at] : [])
const rounded = (n) => Number(n.toPrecision(2))
const radiiOf = ({ radius }) => [radius].flat()

export const sculptTools = ({ desk, tell, known, nothing, seen, taken, blind }) => ({
  sculpt({ model, object, look = true, without, ...asked }, call) {
    return desk.on(call, async (bench) => {
      const doc = await bench.doc(model)
      const [name] = known(doc.scene, [object])
      if (without && !['strokes', 'back', 'change', 'drop'].some((key) => [asked[key] ?? []].flat().length)) {
        const from = { view: { turn: 28, lift: 12 }, fit: [name] }
        const shots = aloneIn(doc.scene, name, [{ caption: 'as it is', ...from }, { ...from, ...(await plainly(bench, doc, name, without)) }])
        const canvas = await taken(bench, doc.scene, shots, { of: doc.folder, mode: 'clay' })
        return seen([...hidSay(bared(doc.scene, [name]).hid), `${name} as it is, and without all that is smaller than ${plain(without)} m. A stroke with keep ${plain(without)} shapes what is seen there, and what is not goes along.`, blind(bench)], canvas)
      }
      const work = new Sculpting(bench, doc, name, asked)
      await work.begin()
      work.go()
      const next = work.next()
      const step = await bench.change(doc, `Sculpt ${name}${work.own === null ? '' : `, the form ${work.own}`}`, () => work.written(next), { names: () => [name] })
      if (!step) return nothing
      const head = work.says(next)
      if (!look || !bench.painter) return tell(bench, doc, step, { head, look })
      const { own } = work
      const parts = () => (bared(doc.scene, [name]).hid.length ? bench.space(doc).parts(name) : placed(doc.scene, bench.builder))
      const places = shotsOf(work.shows(), bench.space(doc).around([name]), standsBetween(parts()))
      const shots = aloneIn(doc.scene, name, own === null ? places : besideRest(doc.scene, name, own, places ?? SIDEWAYS))
      if (shots && without) shots.splice(1, 0, { ...shots[0], ...(await plainly(bench, doc, name, without)) })
      if (own !== null) head.push(restSay(own))
      const isClay = isSlow(bench, doc.scene, name)
      if (isClay) head.push(claySay(name))
      return tell(bench, doc, step, { head, shots, ...(isClay ? { how: { mode: 'clay' } } : {}) })
    })
  },
})

// plainly is a picture of a body without all that is smaller than a size: that is how its large forms are judged.
async function plainly(bench, { scene }, name, size) {
  const { object } = find(scene, name)
  const bare = change(scene, name, { modifiers: [...(object.modifiers ?? []), { kind: 'smooth', size: round(size / frameOf(new Space(scene, bench.builder), name).size, 5), form: true }] })
  await bench.made(bare)
  await bench.made(scene)
  return { caption: `without what is smaller than ${plain(size)} m`, scene: bare }
}

// Sculpting is one call of the tool, at work on a body or on one of its forms, own. last are the strokes of the last change
// there and before the changes ahead of it; kept are those of last that stay, and said the new ones.
class Sculpting {
  constructor(bench, doc, name, { strokes = [], change: tuned = [], drop = [], detail, mirror, keep, form, places = 'scene', back = 0, remesh }) {
    const { object: was } = find(doc.scene, name)
    if (!hasBody(was)) throw new Error(noBody(was, 'surface'))
    if (!strokes.length && !back && !tuned.length && !drop.length) throw new Error('Say strokes, change or drop for some that are there, by their numbers, or back: how many of the last ones are taken back.')
    const own = form === undefined ? null : cleanName(form)
    const list = (own === null ? was.modifiers : was.forms?.[own]?.modifiers) ?? []
    const last = list.at(-1)?.kind === 'sculpt' ? list.at(-1).strokes : []
    Object.assign(this, { bench, doc, name, was, own, places, back, drop, remesh, list, last })
    this.isThere(tuned)
    this.before = last.length ? list.slice(0, -1) : list
    this.frame = frameOf(bench.space(doc), name)
    this.kept = this.keptOf(tuned)
    this.said = strokes.map((one, n) => this.read(one, n, { detail, mirror, keep }))
    if (this.kept.length + this.said.length > MANY) throw new Error(`${name} has ${last.length} strokes in one change already, and ${MANY} are the most: have a remesh between them, or begin with fewer.`)
    this.asIs = this.kept.length ? [...this.before, { kind: 'sculpt', strokes: this.kept }] : this.before
    this.again = tuned.length > 0 || drop.length > 0 // then all of the last change is made anew, so that each stroke can say what it did
    this.notes = []
    this.finer = [] // [number, detail] of the strokes whose mesh is made finer
    this.done = []
  }

  // isThere sees to it that the strokes which are to be taken back, changed or dropped are there.
  isThere(tuned) {
    const { name, own, last, back, drop } = this
    const whose = own === null ? name : `the form ${own}`
    if (back > last.length) throw new Error(last.length ? `Only ${count(last.length, 'stroke')} of ${name} can be taken back: what comes before them in its modifiers is something else.` : `The last thing done to ${whose} is no stroke, so there is none to take back.`)
    for (const n of [...drop, ...tuned.map(({ at }) => at)]) if (n > last.length - back) throw new Error(`There is no stroke ${n} to change: the last change of ${whose} has ${last.length ? count(last.length - back, 'stroke') : 'no strokes'}. mesh changes those of a change before it.`)
  }

  // keptOf are the strokes there that stay, with what tuned says of them.
  keptOf(tuned) {
    const { last, back, drop, places, frame } = this
    const tunedBy = (one, i) => tuned.filter(({ at }) => at === i + 1).reduce((so, { set }) => readStrictly(STROKE, tunedOf(STROKE, so, set, places === 'scene' ? frame : null, `Stroke ${i + 1}`)), one)
    return last.slice(0, last.length - back).flatMap((one, i) => (drop.includes(i + 1) ? [] : [tunedBy(one, i)]))
  }

  // read is a new stroke in the body's own measure. What a call says for all of its strokes stands in each of them.
  read(one, n, { detail, mirror, keep }) {
    try {
      const keeps = keep !== undefined && BRUSHES[one?.brush]?.finer !== true
      const all = { ...(detail === undefined || keeps ? {} : { detail }), ...(mirror === undefined ? {} : { mirror }), ...(keeps ? { keep } : {}), ...one }
      return readStrictly(STROKE, this.places === 'scene' ? intoBody(STROKE, all, this.frame) : all)
    } catch (error) {
      throw new Error(`Stroke ${n + 1}: ${error.message}`, { cause: error })
    }
  }

  // written is the model with other changes of the body, or of its form.
  written(modifiers) {
    const { doc, name, own, was } = this
    return change(doc.scene, name, own === null ? { modifiers } : { forms: { ...was.forms, [own]: { ...was.forms?.[own], modifiers } } })
  }

  async made(modifiers) {
    const { bench, name } = this
    const scene = this.written(modifiers)
    await bench.made(scene)
    const made = bench.builder.of(find(scene, name).object, scene)
    if (made.error) throw new Error(made.error)
    return made
  }

  // ---- tried on the body as it is by then

  // begin gets the body ready for the first stroke that is made now. A form begins as the body at rest, with what is done for
  // the form so far.
  async begin() {
    const { bench, doc, was, own, said, again, before, asIs, remesh } = this
    const made = again ? await this.made(before) : this.back ? await this.made(asIs) : bench.builder.of(was, doc.scene)
    if (own !== null && (remesh || said.some((one) => one.detail))) throw new Error('A form only moves the points that the body has: give the body itself a finer mesh first, with remesh or detail and without form.')
    if (again && remesh) throw new Error('remesh comes before new strokes: change or drop those that are there in one call, and have it remeshed in the next.')
    this.state = begin(own === null ? bodyIn(made) : saidOf(again ? before : asIs).reduce((of, each) => stepped(of, each, { form: true }), bodyIn(made)))
    await this.pictured()
    this.modifiers = asIs
    if (typeof remesh === 'number') await this.evenly(remesh / this.frame.size)
    else if (remesh) {
      const worst = coarsest(this.state, said)
      if (worst) await this.evenly(offered(this.state, worst).edge)
    }
    const { state } = this
    this.old = { faces: state.whole, box: boxOf(state.points), volume: fillOf(state) }
  }

  // pictured reads the pictures that the strokes name: by their path in the project, or by the name of a tip or a stencil on the shelf
  // that is one.
  async pictured() {
    const { bench, said, kept, last, notes } = this
    this.pictures = {}
    const lost = new Map() // why -> the numbers of the strokes that go without their picture
    for (const [i, one] of [...kept, ...said].entries()) {
      if (!one.file) continue
      const isNew = !last.includes(one) // said now, or told to take this one
      if (isNew) one.file = await this.fileOf(one.file)
      const picture = await bench.heights.bring(one.file)
      if (picture.wrong && isNew) throw new Error(`Nothing was done: ${picture.wrong}.`)
      if (picture.wrong) lost.set(picture.wrong, [...(lost.get(picture.wrong) ?? []), i + 1])
      this.pictures[one.file] = picture
    }
    for (const [why, numbers] of lost) notes.push(`${why}, so ${numbers.length === 1 ? 'stroke' : 'strokes'} ${numbers.join(', ')} ${numbers.length === 1 ? 'is' : 'are'} left out: change with set { file } gives ${numbers.length === 1 ? 'it' : 'them'} another picture, drop takes ${numbers.length === 1 ? 'it' : 'them'} away.`)
  }

  async fileOf(said) {
    const { bench } = this
    if (PICTURES.some((kind) => said.toLowerCase().endsWith(`.${kind}`))) return bench.file(said, PICTURES)
    const shelf = await bench.smart()
    const known = [...shelf.list('tip'), ...shelf.list('stencil')].filter(({ thing }) => thing?.file)
    const found = known.find(({ name }) => name.toLowerCase() === said.trim().toLowerCase())
    if (found) return found.thing.file
    throw new Error(`Nothing was done: file takes a picture of the project by its path, a .png, .jpg or .webp${known.length ? `, or one of these from the shelf: ${known.map(({ name }) => name).join(', ')}` : ''}, and ${said} is none.`)
  }

  // evenly has the body get an even mesh first.
  async evenly(edge) {
    const { asIs, frame, notes } = this
    this.modifiers = [...asIs, { kind: 'remesh', edge }]
    const even = await this.made(this.modifiers)
    this.state = begin(bodyIn(even))
    notes.push(`It has an even mesh first, a remesh with edges of ${plain(edge * frame.size)} m: ${this.state.whole} faces.`)
    const { thin } = even.told?.at(-1) ?? {}
    if (thin) notes.push(`Look at it: ${thinSay(thin, frame.size)}.`)
  }

  // go does the strokes, one after the other. work are they, as they are written down then.
  go() {
    const { again, kept, said, last, finer, frame } = this
    const skipped = !again && this.modifiers === this.asIs ? kept.length : 0 // strokes of this change that stay as they are
    const isTouched = new Set(again ? [...kept.flatMap((one, i) => (last.includes(one) ? [] : [i])), ...said.map((_, i) => kept.length + i)] : said.map((_, i) => i))
    const wrong = [] // what is the matter with strokes that cannot be done: all of it at once, and not one in each call
    this.work = (again ? [...kept, ...said] : said).map((one, n) => {
      const own = said.indexOf(one) + 1
      try {
        return this.stroke(own ? this.upright(one) : one, skipped + n + 1, isTouched.has(n), own)
      } catch (error) {
        wrong.push(error)
        if (wrong.length < TOLD) return one
        throw asOne(wrong)
      }
    })
    if (wrong.length) throw asOne(wrong)
    if (finer.length) this.notes.push(`The mesh was a little coarse for ${finer.length === 1 ? 'stroke' : 'strokes'} ${finer.map(([n]) => n).join(', ')}, so it is made finer there: detail ${[...new Set(finer.map(([, edge]) => plain(edge * frame.size)))].join(', ')} m. detail 0 with a stroke leaves it as it is.`)
  }

  // upright is a stamp that stands as somebody sees it in the scene: a body that lies there on its side has its own way up.
  upright(one) {
    const { state, frame, places } = this
    if (!BRUSHES[one.brush].prints || places !== 'scene' || (one.path?.length > 1 && one.follow !== false)) return one
    const by = leanOf(lookAt(state, placesOf(one)[0]), frame.wayToBody([0, 1, 0]))
    return by ? { ...one, turn: round((typeof one.turn === 'number' ? one.turn : 0) + by, 1) } : one
  }

  // stroke does the stroke of a number, and gives it as it was done. said is the number that it has in the call, or 0 for one that was there.
  stroke(asked, n, isTold, said) {
    const { state, own, name, notes, frame, places } = this
    if (isLost(this.pictures, asked)) return asked
    const which = `troke ${n}${said && said !== n ? ` (number ${said} of these)` : ''}, ${asked.brush}`
    const one = this.walled(this.reached(this.fineFor(asked, n, which), which), which)
    if (one.brush === 'crease' && Math.abs(one.height ?? 0) > Math.max(...[one.radius].flat()) * DEEP) notes.push(`S${which}, is deeper than half its radius: a fold that steep comes out ragged. A height of a quarter to 0.4 of the radius stays clean, twice over it where it has to be deeper.`)
    try {
      const looks = placesOf(one).slice(0, 1).map((at) => lookAt(state, at))[0]
      const done = stroke(state, one, { form: own !== null, pictures: this.pictures })
      if (done.full && one.detail) throw new Error(done.full)
      if (done.full) notes.push(`S${which}, is not all there${done.left ? `: ${done.prints} of its ${done.prints + done.left} prints are` : ''}. ${name} has nearly the ${LARGEST} faces that a body may have: fewer or remesh before it make room, or detail with it, for a coarser mesh.`)
      if (done.alone) notes.push(`S${which}, finds nothing of ${name} ${one.mirror.length > 1 ? `on ${count(done.alone, 'side')} of its mirror` : 'in its mirror'}, and was done without that: mirror goes across the middle of the body's own place. Where the body is not alike on both sides of it, as after a bend, say the other place as a stroke of its own.`)
      this.done.push({ ...done, looks, n, isTold })
    } catch (error) {
      throw new Error(`Nothing was done. S${which}: ${missed(error, frame, places) ?? error.message}`, { cause: error })
    }
    return one
  }

  // fineFor is a stroke with the detail that it needs. What the strokes before it have made finer counts. One for which the mesh
  // is only a little too coarse is made finer under the brush, which the stroke says from then on.
  fineFor(one, n, which) {
    const { state, own, frame, name, finer } = this
    const coarse = own === null ? coarsest(state, [one]) : null
    if (coarse?.bad) {
      const { edge, faces } = offered(state, coarse)
      throw new Error(`Nothing was done: the mesh of ${name} is too coarse for s${which}: its edges there are ${plain(coarse.grain * frame.size)} m long, for a radius of ${plain(coarse.r * frame.size)} m, and it needs them at about ${plain(edge * frame.size)} m. Say remesh true: that first gives it an even mesh, of about ${faces} faces. Or say detail ${plain(edge * frame.size)} with the stroke: that makes the mesh finer under the brush alone${one.keep ? ', and a stroke with detail takes no keep: leave that out of this one, or make it wider' : ''}.`)
    }
    if (one.keep && one.keep < (coarse?.grain ?? state.edge) * 2) this.notes.push(`S${which}, keeps what is smaller than ${plain(one.keep * frame.size)} m, and the edges of the mesh are ${plain(state.edge * frame.size)} m long: there is hardly anything so small on it.`)
    if (!coarse || one.detail !== undefined || one.keep || one.brush === 'smooth') return one
    const detail = rounded(coarse.r / FINE)
    finer.push([n, detail])
    return { ...one, detail }
  }

  // reached is a stroke whose places are on the surface. One a little further off than the brush reaches, as after a dent that
  // was made before it, is taken there.
  reached(one, which) {
    const { notes, frame } = this
    const { stroke: there, off, lost } = grounded(this.state, one)
    if (off.length) {
      const worst = off.reduce((a, b) => (b.far > a.far ? b : a))
      const [what, be] = off.length === 1 ? [this.toScene(worst.place), 'is'] : [count(off.length, 'place'), 'are']
      notes.push(`${what} of s${which}, ${be} ${off.length === 1 ? '' : 'up to '}${plain(worst.far * frame.size)} m off the surface, further than its radius: ${off.length === 1 ? `it is taken to the nearest place, ${this.toScene(worst.near)}` : `each is taken to the nearest place, such as ${this.toScene(worst.place)} to ${this.toScene(worst.near)}`}.`)
    }
    if (lost.length && lost.length < placesOf(one).length) notes.push(`S${which}, does nothing at ${count(lost.length, 'place')} of its path, which ${lost.length === 1 ? 'is' : 'are'} too far off the surface: ${lost.slice(0, 3).map(this.toScene).join(', ')}${lost.length > 3 ? ' …' : ''}.`)
    return off.length ? there : one
  }

  // walled is a stroke on the outside of a thin wall, where its place may mean either side: one that lies in the wall or right behind it. A
  // place further in means the inside, and so does one that is just on it. It tells of a stroke that goes through to the other side.
  walled(one, which) {
    const { state, frame, notes } = this
    const { holds, moves } = BRUSHES[one.brush]
    if (holds || moves || one.through) return one
    const r = Math.max(...radiiOf(one))
    const wall = wallAt(state, placesOf(one)[0], r)
    if (!wall) return one
    const thick = plain(wall.thick * frame.size)
    if (deepOf(one) >= wall.thick) notes.push(`S${which}, goes deeper than the wall, which is ${thick} m thick there: it comes out on the other side.`)
    if (!isInner(state, wall)) return one
    if (Math.abs(wall.off) < wall.thick * JUST || wall.off >= wall.thick) {
      notes.push(`S${which}, is on the inside of ${this.name}, which is hollow there: on the outside it would be at ${this.toScene(wall.behind)}.`)
      return one
    }
    const out = placesOf(one).map((place) => {
      const at = wallAt(state, place, r)
      return at && at.off < at.thick && isInner(state, at) ? at.behind.map((n) => round(n, 6)) : place
    })
    notes.push(`S${which}, has its place within a wall of ${thick} m or right behind it: it goes on the outside, at ${this.toScene(out[0])}. A place further in than the wall is thick means the inside.`)
    return one.path ? { ...one, path: out } : { ...one, at: out[0] }
  }

  toScene = (p) => point(this.places === 'scene' ? this.frame.toScene(p) : p)

  // ---- written

  // next are the changes of the body, or of its form, with those strokes.
  next() {
    const { again, work, before, list, modifiers } = this
    if (!work.length) return again ? before : modifiers
    return again ? [...before, { ...list.at(-1), strokes: work }] : grown(modifiers, work)
  }

  // told are the strokes that this call is about.
  get told() {
    return this.done.filter(({ isTold }) => isTold)
  }

  // shows are the places on the body as it is now that a picture of those strokes has to show: { at, looks, r } in the scene.
  shows() {
    const { state, frame, told } = this
    return told.flatMap(({ moved: { to }, looks, stroke: one }) => {
      if (!to) return []
      const path = sampled(placesOf(one), LOOKED)
      const all = path.length > 1 ? path.map((place) => state.nearest(place).at).map((at) => ({ at, looks: lookAt(state, at) })) : [{ at: to, looks }]
      return all.map((each) => ({ at: frame.toScene(each.at), looks: unit(frame.wayToScene(each.looks)), r: Math.max(...radiiOf(one)) * frame.size }))
    })
  }

  says(next) {
    const { own, name, drop, back, notes, told, state, old, frame, was } = this
    const all = next.at(-1)?.kind === 'sculpt' ? next.at(-1).strokes.length : 0
    const head = [
      ...notes,
      ...(drop.length ? [`${drop.length === 1 ? 'Stroke' : 'Strokes'} ${drop.join(', ')} ${drop.length === 1 ? 'is' : 'are'} gone; those after ${drop.length === 1 ? 'it' : 'them'} have new numbers.`] : []),
      ...(back ? [`${back === 1 ? 'The last stroke is' : `The last ${back} strokes are`} taken back.`] : []),
      ...told.slice(0, LISTED).map((one) => this.strokeSay(one)),
      ...(told.length > LISTED ? [`… and ${told.length - LISTED} more`] : []),
    ]
    if (own === null) return [...head, `${name} has ${count(all, 'stroke')} in its last change, ${state.whole} faces (${old.faces} before), edges of ${plain(state.edge * frame.size)} m in the mean${changeSay(old, state)}`]
    const { value = 0 } = was.forms?.[own] ?? {}
    return [...head, `The form ${own} has ${count(all, 'stroke')}. ${value ? `At rest there is ${plain(value)} of it.` : `At rest there is none of it: a value under forms brings it, or "form ${own}" in a clip.`}`]
  }

  strokeSay({ moved, n, prints, stroke: { brush, path, file, at } }) {
    const { frame } = this
    // Where a print is highest or deepest lies somewhere within it: that is not the place that was asked for.
    if (prints) return `${n}. ${brush}: ${prints === 1 ? 'one print' : `${prints} prints`} of ${file}${path ? ` along ${path.length} places` : ` at ${this.toScene(at)}`}. It goes furthest at ${this.toScene(moved.to)}, by ${plain(moved.far * frame.size)} m`
    if (moved.far * frame.size < 1e-7) return `${n}. ${brush}: it moved nothing, as what it does is there already.`
    return `${n}. ${brush}${path ? ` along ${path.length} places` : ''} moved the surface by ${plain(moved.far * frame.size)} m at most, from ${this.toScene(moved.from)} to ${this.toScene(moved.to)}`
  }
}

// grown has strokes go on the last change where that has some, and be one of their own where it has not.
function grown(modifiers, strokes) {
  const last = modifiers.at(-1)
  if (last?.kind === 'sculpt') return [...modifiers.slice(0, -1), { ...last, strokes: [...last.strokes, ...strokes] }]
  return [...modifiers, { kind: 'sculpt', strokes }]
}

// coarsest is the stroke for which the mesh is the coarsest: { r, grain, bad }, or null where it does for all of them. One
// that makes its mesh itself asks for nothing.
function coarsest(state, strokes) {
  let worst = null
  for (const one of strokes) {
    if (one.detail || (BRUSHES[one.brush].finer && one.detail !== 0)) continue
    const r = Math.min(...radiiOf(one).filter((radius) => radius > 0))
    for (const at of placesOf(one)) {
      const grain = grainAt(state, at)
      const few = r / grain
      if (few < WANTED * 0.7 && (!worst || few < worst.few)) worst = { r, grain, few, bad: few < LEAST }
    }
  }
  return worst
}

// grounded is a stroke whose places all lie within its reach: { stroke, off, lost }. off are those that were taken to the
// surface, { place, far, near }, and lost those that are too far from it to be meant. A snake goes through the air.
function grounded(state, one) {
  const radii = radiiOf(one)
  const off = []
  const lost = []
  const places = placesOf(one).map((place, i, all) => {
    if (one.brush === 'snake' && i) return place
    const r = radii[Math.min(radii.length - 1, Math.round((i * (radii.length - 1)) / Math.max(1, all.length - 1)))]
    const { at, far } = state.nearest(place)
    if (far <= r) return place
    if (far > r * NEAR) return (lost.push(place), place)
    const near = at.map((n) => round(n, 6))
    off.push({ place, far, near })
    return near
  })
  return { stroke: one.path ? { ...one, path: places } : { ...one, at: places[0] }, off, lost }
}

// offered is a mesh that would do: { edge, faces }.
function offered(state, { r }) {
  const edge = Math.max(r / WANTED, Math.sqrt(state.area / MOST))
  const faces = state.area / (edge * edge)
  return { edge, faces: Math.round(faces / 10 ** Math.floor(Math.log10(faces) - 1)) * 10 ** Math.floor(Math.log10(faces) - 1) }
}

// missed says in the scene what an error of brush.js says in the body's own place.
function missed({ least }, frame, places) {
  if (!least) return null
  const at = (p) => (places === 'scene' ? point(frame.toScene(p)) : point(p))
  const size = places === 'scene' ? frame.size : 1
  return `it touches nothing: ${at(least.place)} is ${plain(least.far * size)} m from the surface, which is nearest at ${at(least.near)}, and its radius is ${plain(least.r * size)} m.`
}

// wallAt is the wall that a place lies on, where the other side of it is nearer than r: { at, looks, behind, other, thick, off }, behind being
// the place on that side, which looks to other, and off how far out of the wall the place is.
function wallAt(state, place, r) {
  const { at, face } = state.nearest(place)
  const looks = unit(state.areaOf(face, state.points))
  const back = state.nearest(at, mul(looks, -1))
  if (!back || back.far >= r) return null
  return { at, looks, behind: back.at, other: unit(state.areaOf(back.face, state.points)), thick: back.far, off: dot(sub(place, at), looks) }
}

// isInner says whether the side of a wall that a place is on looks to the rest of the body, and the other one to where nothing is.
function isInner(state, { at, looks, behind, other, thick }) {
  const touch = new Touch(state)
  const isClosed = (from, way) => Boolean(touch.meet(add(from, mul(way, thick * 0.05)), way))
  return isClosed(at, looks) && !isClosed(behind, other)
}

const lookAt = (state, at) => {
  const { corners, parts } = state.nearest(at)
  return unit([0, 1, 2].map((k) => corners.reduce((sum, i, n) => sum + state.normals[i * 3 + k] * parts[n], 0)))
}

// fillOf is what a surface holds.
function fillOf({ points, corners, first, sides, faces }) {
  let sum = 0
  for (let f = 0; f < faces; f++) {
    const a = corners[first[f]] * 3
    for (let c = first[f] + 1; c < first[f] + sides[f] - 1; c++) {
      const [b, d] = [corners[c] * 3, corners[c + 1] * 3]
      sum += points[a] * (points[b + 1] * points[d + 2] - points[b + 2] * points[d + 1]) + points[a + 1] * (points[b + 2] * points[d] - points[b] * points[d + 2]) + points[a + 2] * (points[b] * points[d + 1] - points[b + 1] * points[d])
    }
  }
  return sum / 6
}

const percent = (part) => `${plain(Math.round(Math.abs(part) * 1000) / 10)} %`

function changeSay(old, state) {
  const [now, was] = [boxSize(boxOf(state.points.subarray(0, state.count * 3))), boxSize(old.box)]
  const more = ['wide', 'high', 'deep'].flatMap((word, k) => (was[k] > 0 && Math.abs(now[k] / was[k] - 1) > 0.005 ? [`${percent(now[k] / was[k] - 1)} ${now[k] > was[k] ? 'more' : 'less'} ${word}`] : []))
  const volume = Math.abs(old.volume) > 1e-12 ? fillOf(state) / old.volume - 1 : 0
  if (Math.abs(volume) > 0.0005) more.push(`it holds ${percent(volume)} ${volume > 0 ? 'more' : 'less'}`)
  return more.length ? `; ${more.join(', ')}.` : '.'
}

const TOLD = 5 // strokes that cannot be done are told of in one answer

// asOne is one error out of those of several strokes.
function asOne(wrong) {
  if (wrong.length === 1) return wrong[0]
  return new Error(`Nothing was done: ${wrong.length} strokes cannot be. ${wrong.map(({ message }) => message.replace(/^Nothing was done[.:] /, '').replace(/^./, (one) => one.toUpperCase())).join(' ')}`, { cause: wrong[0] })
}

// ---- how it looks --------------------------------------------------------------------------------------------

const SHAPE = 640 / 560 // of one of two pictures (look.js)
const SIDEWAYS = [{ caption: 'from a corner', view: { turn: 34, lift: 22 } }, { caption: 'front', view: { turn: 0, lift: 6 } }] // where no stroke says from where
const LOOKED = 32 // places of one stroke that have to be in a picture of it
const SIDES = [24, -24, 66, -66, 114, -114, 156, 180].flatMap((turn) => [{ turn, lift: 14 }, { turn, lift: 52 }]) // from which a stroke is looked at that has no side of its own

// shotsOf are two pictures: all of the body, and nearer with all of where the strokes were, both from the side from which most
// of that is seen. Each of places is { at, looks, r } in the scene; hides(from, to) says whether something stands between two.
export function shotsOf(places, box, hides = () => false) {
  if (!places.length) return null
  const sum = places.reduce((all, { looks }) => add(all, looks), [0, 0, 0])
  const points = places.flatMap(({ at, r }) => [0, 1, 2].flatMap((k) => [-1.6, 1.6].flatMap((by) => at.map((n, c) => (c === k ? n + by * r : n)))))
  // near is a picture of all the places from a side, and part how much of them it shows.
  const nearFrom = ({ turn, lift }) => {
    const view = fitting({ ...START, turn, lift: Math.min(80, lift * 0.9 + 8) }, points, SHAPE, 0.1)
    const eye = Eye.at(view)
    const seen = places.filter(({ at, looks, r }) => dot(unit(sub(eye, at)), looks) > 0.15 && !hides(add(at, mul(looks, r * 0.05)), eye))
    return { turn, lift, view, part: seen.length / places.length }
  }
  const [x, y, z] = unit(sum, [0, 0, 1])
  // What goes round a body looks to no side on the whole: then, and where something stands before it, others are tried.
  let best = length(sum) > places.length * 0.2 ? nearFrom({ turn: Math.atan2(x, z) / RAD, lift: Math.asin(clamp(y, -1, 1)) / RAD }) : null
  if (!best || best.part < 0.6) for (const side of SIDES) {
    const other = nearFrom(side)
    if (!best || other.part > best.part * 1.1) best = other
  }
  const { turn, lift, view: near } = best
  // Not straight on, where a form shows least.
  const side = { turn: Math.abs(turn) < 60 ? turn + (turn > 5 ? -28 : 28) : turn - Math.sign(turn) * 28, lift: clamp(lift * 0.5 + 10, -24, 34) } // as somebody stands before it: from above a face is not to be judged
  const whole = { target: mul(add(box.min, box.max), 0.5), fov: START.fov, ...side, far: (length(sub(box.max, box.min)) / 2 / Math.tan((START.fov * RAD) / 2)) * 1.12 }
  return near.far > whole.far * 0.8 ? [{ caption: 'all of it', view: whole }, { caption: 'straight on', view: { ...whole, turn, lift: lift * 0.9 } }] : [{ caption: 'all of it', view: whole }, { caption: 'nearer, where the strokes were', view: near }]
}

const sampled = (list, most) => (list.length <= most ? list : Array.from({ length: most }, (_, i) => list[Math.round((i * (list.length - 1)) / (most - 1))]))
