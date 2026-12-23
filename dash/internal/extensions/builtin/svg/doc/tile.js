// tile.js: a drawing as the icon of an app: what of it is the ground it stands on, how it sits on the square that a
// place shows, and which colours it has there. What a place asks for is in LOOKS, how it stands there in places.js, and
// what the files are in pack.js.
import * as matrix from '../geo/matrix.js'
import { number } from '../geo/number.js'
import { areas, box as extent, flat, transform, write as written } from '../geo/path.js'
import { contrast, fromLab, read, toLab, write } from './color.js'
import { colorKey, colorsOf, INK, recolor } from './colors.js'
import { Draft, Drawing } from './drawing.js'
import { add, asPath, group, setView, thicken } from './edit.js'
import { gradientOf, stopsOf } from './gradient.js'
import { boxIn, boxOf, common, CUTS, cutterOf, drawnKids, insideOf, isGroup, isShape, ownMatrix, pathOf, shownIn, strokeOf, viewOf } from './measure.js'
import { dress, stylesOf } from './style.js'
import { partsOf } from './parts.js'
import { layout, tidy } from './tidy.js'
import { attr, isElement } from './xml.js'

export const TAB = { light: '#ffffff', dark: '#202124' } // a browser's tab
export const LOST = 1.9 // contrast below which a colour is lost on a ground
const COVERS = 0.985 // how much of a side of all that is drawn the ground of it takes at least
const NEAR = 0.06 // how far from a square with round corners it goes at most, of half its side
const FEW = 6 // colours that can still be told from each other when some of them are others
const OVER = 0.04 // how far beyond its page a picture goes, of the page's longer side: a line that does by less is a slip
const THIN = 1.25 // px that a line needs in a tab, to be seen
const THICK = 1.6 // px that it gets
const SMALL = 16 // px of the picture in a tab

// LOOKS are the squares that places show. on: the ground lies under the drawing; round: it has the corners that were
// asked for, or that much of its side; margin: what is left free around it; shows: how much of the square people see;
// safe: across what circle nothing is ever cut, both as a share of its side. dark: as it stands on a dark ground of the
// place's own; ink: only its shape counts, and the place gives it a colour.
export const LOOKS = {
  tab: {},
  tile: { on: true, round: true },
  square: { on: true },
  mask: { on: true, safe: 0.8 },
  layer: { shows: 72 / 108, safe: 66 / 108 },
  shape: { shows: 72 / 108, safe: 66 / 108, ink: true },
  dark: { dark: true },
  gray: { dark: true, gray: true },
  old: { on: true, round: 0.18, margin: 1 / 14 },
  disc: { on: true, round: 0.5, margin: 1 / 24, safe: 0.8 },
}

const isDark = (color) => contrast(read(color), read('#fff')) > contrast(read(color), read('#000'))
const isLost = (color, on) => contrast(read(color), read(on)) < LOST
// chroma is how much colour is in a colour: none in a grey.
const chroma = (color) => Math.hypot(...toLab(read(color)).slice(1))
// bright is what a colour too dark for a dark ground becomes there: a light one with something of its hue.
export function bright(color) {
  const [L, a, b] = toLab(read(color))
  return write(fromLab([0.955 - L * 0.25, a * 0.6, b * 0.6]))
}

const middleOf = (box) => [box.x + box.width / 2, box.y + box.height / 2]

// roundOf is how round the corners of a tile are, as a share of its shorter side: 0 for a square, 0.5 for a disc. null
// for a shape that is none, such as a star or a shield.
function roundOf(path) {
  const box = extent(path)
  const parts = flat(path, Math.min(box.width, box.height) / 400)
  if (parts.length !== 1) return null
  const [points] = parts
  const [x, y] = middleOf(box)
  const [w, h] = [box.width / 2, box.height / 2]
  const least = Math.min(w, h)
  // Four round corners take that much of a square away.
  const r = Math.min(least, Math.sqrt(Math.max(0, box.width * box.height - Math.abs(areas(path)[0])) / (4 - Math.PI)))
  const off = (px, py) => {
    const [dx, dy] = [Math.abs(px - x) - w + r, Math.abs(py - y) - h + r]
    return Math.abs(Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r)
  }
  const is = points.every(([px, py], i) => {
    const [bx, by] = points[(i + 1) % points.length]
    return Math.max(off(px, py), off((px + bx) / 2, (py + by) / 2)) < least * NEAR
  })
  return is ? r / (2 * least) : null
}

// edgesOf are the shapes that clip paths and masks cut an element to, [{key (of the element that has one), name, path (in
// the drawing's own coordinates)}]; null where one of them is more than a shape.
function edgesOf(drawing, node) {
  const edges = []
  for (let at = node; at !== drawing.root; at = at.parent) {
    for (const name of Object.keys(CUTS)) {
      const cutter = cutterOf(drawing, at, name)
      if (!cutter) continue
      const kids = cutter.by.kids.filter(isElement)
      if (kids.length !== 1 || !isShape(kids[0])) return null
      const place = matrix.mul(matrix.mul(insideOf(drawing, at), cutter.place), ownMatrix(drawing, kids[0]))
      edges.push({ key: at.key, name, path: transform(pathOf(drawing, kids[0]), place) })
    }
  }
  return edges
}

// groundOf is the tile that a drawing stands on, where its first shape is one that lies under all the rest: {key, color,
// plain (whether that is all of its colour), round, box, cuts (the edgesOf it)}.
function groundOf(drawing) {
  let node = drawing.root
  while (node && isGroup(node)) [node] = drawnKids(node)
  if (!node || !isShape(node)) return null
  const all = boxOf(drawing, drawing.root, { ink: true })
  const cuts = edgesOf(drawing, node)
  if (!cuts || !all) return null
  // What one sees of it is as large as the smallest of these, and as round.
  const paths = [transform(pathOf(drawing, node), insideOf(drawing, node)), ...cuts.map(({ path }) => path)]
  const box = paths.map(extent).reduce((one, next) => one && next && common(one, next))
  if (!box || box.width < all.width * COVERS || box.height < all.height * COVERS) return null
  const rounds = paths.filter((path) => extent(path).width * COVERS < box.width && extent(path).height * COVERS < box.height).map(roundOf)
  if (!rounds.length || rounds.includes(null)) return null
  if (shownIn(drawing).length < 2) return null
  const styles = stylesOf(drawing)
  const fill = styles.get(node, 'fill')
  if (fill === 'none' || ['opacity', 'fill-opacity'].some((name) => styles.from(node, name) && styles.number(node, name) < 0.99)) return null
  const color = colorOf(drawing, fill)
  return color && { key: node.key, color: color === 'currentcolor' ? INK.light : color, plain: !!colorKey(fill), round: Math.round(Math.max(...rounds) * 50) / 50, box, cuts }
}

// tonesOf are the colours of a paint, [{key, much (of it, from 0 to 1)}]: one, or those that a gradient names.
function tonesOf(drawing, paint) {
  const own = colorKey(paint)
  if (own) return [{ key: own, much: 1 }]
  const found = gradientOf(drawing, paint)
  const stops = found ? stopsOf(drawing, found).filter(({ color }) => read(color)) : []
  return stops.map(({ color, opacity }) => ({ key: colorKey(color), much: opacity / stops.length }))
}
// colorOf is the colour of a paint, of a gradient the one in the middle of its own; null where it has none.
function colorOf(drawing, paint) {
  const tones = tonesOf(drawing, paint)
  if (tones.length < 2) return tones[0]?.key ?? null
  return write(fromLab([0, 1, 2].map((i) => meanOf(tones, ({ key }) => toLab(read(key))[i]))))
}
// meanOf is what many come to, each by how much of it there is.
const meanOf = (list, value) => list.reduce((sum, one) => sum + value(one) * one.much, 0) / (list.reduce((sum, { much }) => sum + much, 0) || 1)

// paintsOf is what the shapes of a drawing are painted with, [{paint, much}]: a line counts for less than a shape.
function paintsOf(drawing) {
  const styles = stylesOf(drawing)
  return shownIn(drawing).filter(isShape).map((node) => {
    const filled = styles.get(node, 'fill') !== 'none'
    const { width, height } = boxOf(drawing, node) ?? { width: 0, height: 0 }
    return { paint: styles.get(node, filled ? 'fill' : 'stroke'), much: width * height * (filled ? 1 : 0.2) }
  })
}
// inksOf are the colours of a drawing with how much of it each is, [{key, much}].
function inksOf(drawing) {
  const all = new Map()
  for (const { paint, much } of paintsOf(drawing)) {
    const key = colorOf(drawing, paint)
    if (key) all.set(key, (all.get(key) ?? 0) + much)
  }
  return [...all].map(([key, much]) => ({ key, much }))
}
// shows says on which ground a drawing shows better, 'light' or 'dark'; null where it does on both.
export function shows(drawing) {
  const inks = inksOf(drawing).filter(({ key }) => key !== 'currentcolor')
  const lost = (on) => shareOf(inks, (key) => isLost(key, on))
  const [light, dark] = [lost(TAB.light), lost(TAB.dark)]
  return Math.abs(light - dark) < 0.05 ? null : light < dark ? 'light' : 'dark'
}
// shareOf is how much of a drawing has colours of a kind.
const shareOf = (inks, is) => meanOf(inks, ({ key }) => (is(key) ? 1 : 0))

// pageOf is the square around what a drawing draws, {x, y, half}: about its own middle, or about that of another box.
function pageOf(drawing, about = null) {
  const box = boxOf(drawing, drawing.root, { ink: true }) ?? viewOf(drawing)
  const [x, y] = middleOf(about ?? box)
  return { x, y, half: Math.max(x - box.x, box.x + box.width - x, y - box.y, box.y + box.height - y) || 0.5 }
}

// square gives a drawing such a page, on which that part takes a share of each side.
function square(draft, { x, y, half }, share = 1) {
  const side = (2 * half) / share
  draft.do((change, { root }) => {
    for (const name of ['width', 'height', 'preserveAspectRatio']) change.set(root, name, null)
  })
  setView(draft, { x: x - side / 2, y: y - side / 2, width: side, height: side })
}

const rectOf = ({ x, y, width, height }, more = '') => `<rect x="${number(x, 3)}" y="${number(y, 3)}" width="${number(width, 3)}" height="${number(height, 3)}"${more}/>`

// cutTo has nothing of a drawing show beyond a shape.
function cutTo(draft, shape, id) {
  const all = group(draft, drawnKids(draft.drawing.root).map(({ key }) => key))
  const [clip] = add(draft, `<clipPath id="${id}">${shape}</clipPath>`, { index: 0 })
  draft.do((change, now) => change.set(now.get(all), 'clip-path', `url(#${attr(now.get(clip), 'id')})`))
}

// inPage is a drawing that shows no more on another page than on its own: a picture that goes beyond that ends there.
function inPage(drawing) {
  const view = viewOf(drawing)
  const box = boxOf(drawing, drawing.root, { ink: true })
  const over = box ? Math.max(view.x - box.x, view.y - box.y, box.x + box.width - view.x - view.width, box.y + box.height - view.y - view.height) : 0
  if (over < Math.max(view.width, view.height) * OVER) return drawing
  const draft = new Draft(drawing)
  cutTo(draft, rectOf(view), 'page')
  return draft.drawing
}

// lifted is a drawing whose tile can go on to the edges of an icon. One of a single colour is left out: the icon has that
// itself. Of another the corners are taken away, its own and those that something cuts it to.
function lifted(drawing, { key, plain, box, cuts }) {
  const draft = new Draft(drawing)
  if (plain) draft.do((change, now) => change.remove(now.get(key)))
  else {
    asPath(draft, key)
    draft.do((change, now) => {
      const node = now.get(key)
      const { x, y, width, height } = extent(pathOf(now, node))
      change.set(node, 'd', written([['M', x, y], ['L', x + width, y], ['L', x + width, y + height], ['L', x, y + height], ['Z']], 3))
      dress(change, node, 'stroke', 'none')
    })
  }
  for (const { key: at, name } of cuts) {
    const node = draft.get(at)
    if (node) draft.do((change) => (attr(node, name) === undefined ? dress(change, node, name, 'none') : change.set(node, name, null)))
  }
  if (cuts.length) cutTo(draft, rectOf(box), 'page')
  return tidy(draft.drawing).drawing
}

// squared is a drawing on a square page that it fills.
export function squared(drawing) {
  const draft = new Draft(drawing)
  square(draft, pageOf(drawing))
  return draft.drawing
}

// thinnest is how wide the finest line of a drawing is, in its own units; null where it has none.
function thinnest(drawing) {
  const lines = shownIn(drawing).filter(isShape).map((node) => 2 * strokeOf(drawing, node) * matrix.evenScale(insideOf(drawing, node))).filter((width) => width > 0)
  return lines.length ? Math.min(...lines) : null
}

// Source is a drawing, and what of it an icon is made of. Where it is a logo with a name, parts has a drawing of each:
// {mark, all, name}, and part says which of them it is: the mark alone, unless somebody wants more of it.
export class Source {
  constructor(drawing, part = 'mark') {
    this.take(inPage(tidy(drawing).drawing))
    // A picture that goes to the edges of its ground is one thing: there is no name in it.
    const found = this.fills ? null : partsOf(this.whole, this.own?.key)
    if (found) {
      const without = (keys) => {
        const draft = new Draft(found.drawing)
        draft.do((change) => change.remove(...draft.nodes(keys)))
        return tidy(draft.drawing).drawing
      }
      this.parts = { mark: without(found.words), all: this.whole, name: without(found.mark) }
      this.part = this.parts[part] ? part : 'mark'
      this.take(this.parts[this.part])
    }
    this.marks = new Map()
    this.colors = colorsOf(this.rest ?? this.whole)
    this.inks = inksOf(this.rest ?? this.whole)
    this.takesInk = this.colors.some(({ key }) => key === 'currentcolor')
    this.fixed = this.colors.filter(({ key }) => key !== 'currentcolor')
    this.lost = this.fixed.filter(({ key }) => isLost(key, TAB.dark))
    this.minds = /prefers-color-scheme/.test(this.whole.text) // it sees to a dark ground itself
  }

  // take has the icon be made of a drawing: own is the tile that it stands on, and rest what is on that.
  take(drawing) {
    this.whole = drawing
    this.own = groundOf(drawing)
    this.rest = this.own && lifted(drawing, this.own)
  }

  // box is what it draws, null where that is nothing.
  get box() {
    return boxOf(this.whole, this.whole.root, { ink: true })
  }

  get empty() {
    return !this.box
  }

  // bleeds says that it fills the square itself, and no single colour could.
  get bleeds() {
    return !!this.own && !this.own.plain
  }

  // fills says that it is a picture that goes to the edges of its ground, and may be cut there.
  get fills() {
    const box = this.own && boxOf(this.rest, this.rest.root, { ink: true })
    return !!box && (box.width >= this.own.box.width * COVERS || box.height >= this.own.box.height * COVERS)
  }

  // about is the box whose middle stays the middle of the icon: that of a square ground, on which it has its place, or of
  // a picture that fills it. null where the drawing has its own middle there.
  get about() {
    const box = this.own?.box
    return box && (this.fills || Math.abs(box.width / box.height - 1) < 0.06) ? box : null
  }

  // fades says that much of it is lost on a dark ground, and its few colours can be others there: not those of a picture.
  get fades() {
    return !this.minds && !this.fills && !!this.lost.length && this.fixed.length <= FEW && shareOf(this.inks, (key) => key !== 'currentcolor' && isLost(key, TAB.dark)) > 0.2
  }

  // flat says that its shape alone tells what it is.
  get flat() {
    return !this.bleeds && this.colors.length < 2
  }

  // plan is how an icon is made of it, as somebody said or as it seems best:
  //   lifts    whether its own ground is taken for that of the icon, and so can fill it to the edge
  //   ground   the colour under it
  //   ink      what currentColor is on that
  //   room     what is left free on each side, as a share of the icon; what is less than none is cut away
  //   round    how round its corners are where the place does not see to that, as a share of its side
  //   tab      in a browser's tab: bare, or ground
  //   tint     what a drawing of one colour, or its currentColor, has where that ground is not: in a bare tab, and on
  //            the dark one of a phone; null for dark on light and light on dark
  //   adapts   whether its dark colours turn light on a dark ground
  //   thick    whether its lines are made as wide as a tab needs them
  plan(said = {}) {
    const lifts = this.own ? said.lifts ?? true : false
    const on = lifts && this.own
    const ground = said.ground ?? (on ? on.color : this.contrary)
    const inked = said.ink ?? null
    const plan = {
      lifts,
      ground,
      ink: inked ?? INK[isDark(ground) ? 'dark' : 'light'],
      room: on ? Math.max(-0.4, 0.5 - pageOf(this.rest, this.about).half / Math.min(on.box.width, on.box.height)) : 0.18,
      round: on && !this.fills ? on.round : 0.22,
      tab: on && !this.bleeds ? 'ground' : 'bare',
      tint: chroma(ground) > 0.06 && !isLost(ground, TAB.light) && !isLost(ground, TAB.dark) ? ground : null,
      adapts: this.fades,
      thick: false,
    }
    for (const name of Object.keys(plan)) if (said[name] !== undefined && name !== 'lifts' && name !== 'ink') plan[name] = said[name]
    return plan
  }

  // contrary is a ground on which it shows: white, unless most of it is as light.
  get contrary() {
    return shareOf(this.inks, (key) => key === 'currentcolor' || isLost(key, '#ffffff')) > 0.5 ? INK.light : '#ffffff'
  }


  // thin is how wide its finest line is in a tab, in px; null where it has none, or none that is too fine.
  get thin() {
    const { half } = pageOf(this.whole)
    const px = ((thinnest(this.whole) ?? Infinity) / (2 * half)) * SMALL
    return px < THIN ? px : null
  }

  // dyes says that its one colour is none: black, white or a grey, or that of the text.
  get dyes() {
    const [one] = this.colors
    return this.flat && !!one && (one.key === 'currentcolor' || chroma(one.key) < 0.04)
  }

  // dye is the colour that such a drawing takes where the ground does not lie under it: what was white on blue is blue
  // there. null where it keeps its own.
  dye({ tint }) {
    return this.dyes && tint ? tint : null
  }

  // mark is the drawing alone on a square page that it touches: {drawing, page, reach}. reach is how far it goes from the
  // middle, by half a side: 1 for a disc, 1.41 for a square. rest leaves out its own ground, on which it has its place
  // unless it is tight; dark has the colours that are lost on a dark ground be light ones, and dye is its one colour.
  mark({ rest = false, tight = !rest, dark = false, dye = null, thick = false } = {}) {
    const key = [rest, tight, dark, dye, thick].join(' ')
    if (!this.marks.has(key)) this.marks.set(key, this.make({ rest, tight, dark, dye, thick }))
    return this.marks.get(key)
  }

  make({ rest, tight, dark, dye, thick }) {
    const draft = new Draft(rest ? this.rest : this.whole)
    const to = (from, color) => draft.do((change, drawing) => void this.with(drawing, from, (one) => recolor(change, one, color)))
    if (dye) to(this.colors[0].key, dye)
    else if (dark) for (const { key } of this.lost) to(key, bright(key))
    if (thick) {
      const px = (thinnest(draft.drawing) / (2 * pageOf(draft.drawing).half)) * SMALL
      if (px < THICK) draft.do((change, drawing) => thicken(change, shownIn(drawing).filter(isShape), THICK / px))
    }
    const { drawing } = draft
    const page = pageOf(drawing, tight ? null : this.about)
    // How far it goes in 24 directions, of a box that is turned: that counts lines and words too.
    let far = 0
    for (let turn = 0; turn < 90; turn += 15) {
      const box = boxIn(drawing, drawing.root, matrix.rotate(turn, [page.x, page.y]), { ink: true })
      if (box) far = Math.max(far, page.x - box.x, box.x + box.width - page.x, page.y - box.y, box.y + box.height - page.y)
    }
    square(draft, page)
    return { drawing: draft.drawing, page, reach: Math.min(Math.SQRT2, far / page.half || 1) }
  }

  with(drawing, key, work) {
    const color = colorsOf(drawing).find((one) => one.key === key)
    return color && work(color)
  }

  // look is how it shows in a place, one of LOOKS: {drawing, scheme, ink, share (of the square that it takes: more than 1
  // where it is cut), ground, round, margin, cut (whether it goes beyond the corners of the ground), gray (by how much its
  // light is raised once it is grey), shape}.
  look(name, plan) {
    const bleeds = plan.lifts && this.bleeds
    const how = LOOKS[name === 'tab' && plan.tab === 'ground' && !bleeds ? 'tile' : name]
    const rest = plan.lifts
    const thick = name === 'tab' && plan.thick
    if (how === LOOKS.tab) {
      const { drawing } = this.mark({ rest: rest && !bleeds, tight: true, dye: this.dye(plan), thick })
      return { drawing, scheme: 'light', ink: plan.tint ?? INK.light, share: 1, ground: null, round: 0, margin: 0 }
    }
    const scheme = how.dark || isDark(plan.ground) ? 'dark' : 'light'
    const dye = how.gray && this.flat ? '#ffffff' : how.dark ? this.dye(plan) : null
    // On its own ground it shows as it is.
    const turns = how.dark ? plan.adapts || this.flat || this.fades : plan.adapts && !(rest && plan.ground === this.own.color)
    const { drawing, reach } = this.mark({ rest, dark: scheme === 'dark' && turns, dye, thick })
    const margin = how.margin ?? 0
    const free = (1 - 2 * plan.room) * (how.shows ?? 1) * (1 - 2 * margin)
    const look = {
      drawing,
      scheme,
      ink: how.dark ? plan.tint ?? INK.dark : plan.ink,
      share: how.safe && !(plan.lifts && this.fills) ? Math.min(free, how.safe / reach) : free,
      ground: how.on || (bleeds && how.dark) ? plan.ground : how.gray ? '#000000' : null,
      round: how.round === true ? plan.round : how.round ?? 0,
      margin,
    }
    // The corner of a square is that far from its middle, a round one less.
    const corner = (0.5 - margin) * (Math.SQRT2 - (Math.SQRT2 - 1) * 2 * look.round)
    look.cut = !!look.ground && (look.share > 1 - 2 * margin || (look.share / 2) * reach > corner + 1e-3)
    if (how.gray) look.gray = this.light(drawing, look.ink)
    if (how.ink) look.shape = true
    return look
  }

  // light is by how much the light of a drawing is raised where only that is left of its colours: until the lightest one is
  // white, or, by a little more, until most of it can be told from black.
  light(drawing, ink) {
    const lightOf = (key) => read(key === 'currentcolor' ? ink : key).slice(0, 3).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
    const tones = paintsOf(drawing).flatMap(({ paint, much }) => tonesOf(drawing, paint).map((one) => ({ light: lightOf(one.key), much: one.much * much })))
    const most = Math.max(...tones.filter(({ much }) => much).map(({ light }) => light), 0)
    return most < 0.02 ? 1 : Math.max(1, Math.min(8, 1 / most), Math.min(2.5, 0.6 / meanOf(tones, ({ light }) => light)))
  }

  // tab is what that file draws.
  tab(plan) {
    const text = this.file(plan)
    if (this.tabbed?.text !== text) this.tabbed = new Drawing(text)
    return this.tabbed
  }

  // file is the drawing for a tab, as a file of its own: it stands on its ground, or turns light in a dark tab.
  file(plan) {
    const bleeds = plan.lifts && this.bleeds
    if (plan.tab === 'ground' && !bleeds) return this.standing(plan)
    const draft = new Draft(this.look('tab', plan).drawing)
    if (this.takesInk && plan.tint) draft.do((change, drawing) => void this.with(drawing, 'currentcolor', (color) => recolor(change, color, plan.tint)))
    const turns = this.minds ? [] : [...(this.takesInk && !plan.tint ? [{ key: 'currentcolor', from: INK.light, to: INK.dark }] : []), ...(plan.adapts && !this.dye(plan) ? this.lost.map(({ key }) => ({ key, from: key, to: bright(key) })) : [])]
    const says = (part) => `:root { ${turns.map((one, i) => `${i ? `--ink-${i + 1}` : 'color'}: ${one[part]}`).join('; ')} }`
    for (const [i, { key }] of turns.entries()) if (key !== 'currentcolor') draft.do((change, drawing) => void this.with(drawing, key, (color) => recolor(change, color, i ? `var(--ink-${i + 1})` : 'currentColor')))
    if (turns.length) add(draft, `<style>${says('from')} @media (prefers-color-scheme: dark) { ${says('to')} }</style>`, { index: 0 })
    return ended(layout(draft.drawing))
  }

  // standing is the file of a tab's icon on its ground.
  standing(plan) {
    const { drawing, share, ground, round, cut } = this.look('tab', plan)
    const draft = new Draft(drawing)
    const { x, y, width } = viewOf(drawing)
    const half = width / 2
    square(draft, { x: x + half, y: y + half, half }, share)
    if (this.takesInk) draft.do((change, now) => void this.with(now, 'currentcolor', (color) => recolor(change, color, plan.ink)))
    const view = viewOf(draft.drawing)
    const lined = draft.drawing.root.attrs.some(({ name }) => name === 'stroke')
    const corners = round ? ` rx="${number(view.width * round, 3)}"` : ''
    if (cut && round) cutTo(draft, rectOf(view, corners), 'tile')
    add(draft, rectOf(view, `${corners} fill="${ground}"${lined ? ' stroke="none"' : ''}`), { index: 0 })
    return ended(layout(draft.drawing))
  }
}

const ended = (text) => (text.endsWith('\n') ? text : `${text}\n`)
