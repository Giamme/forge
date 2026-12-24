// paint.js: draws the scene as one sees it from where the view stands. A folder far away is a card with its name; when
// it has come near enough it opens: what is in it takes its place, and its name goes to the edge. So do a file one has
// looked into and a class, and on the card of a function stands its code. Everything is drawn in the pixels of the
// screen, so lines and words stay sharp at any zoom.
import { SYSTEM_ICONS, THINGS } from '../map/sorts.js'
import { aboutOf, briefly, labelOf } from '../map/names.js'
import { endsOf } from '../map/things.js'
import { beside, bent, bowed, piece, sharesFrom, sharesOf } from './bows.js'
import { cut, fitted, font, glyph, lines, widthOf } from './glyphs.js'
import { mix } from './colours.js'
import { ROOM } from './scene.js'
import { pictureOf } from './pictures.js'
import { CARD, inkedOf, pageOf, stripsOf } from './written.js'

export const smooth = (from, to, value) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
export const count = (n) => (n < 1000 ? String(n) : n < 10_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1)}M`)
export const many = (n, one, more = `${one}s`) => `${count(n)} ${n === 1 ? one : more}`

// opens says whether a folder, or a file one looked into, is large enough on the screen to show what is in it. A class
// does so as soon as one can tell its methods from each other: unit is how large the units of its card are. From the
// side (camera.js) what is on a card looks smaller, so it has to be nearer.
export const opens = ({ kind }, { width, height }, unit, near = 1) => (kind === 'thing' ? unit >= 0.3 * near && width >= 120 * near : width >= 284 * near && height >= 172 * near)
// shows is the same for a part of a scene, seen from the side or not. As a project grows its folders open from further
// away (near), yet not before one can tell what is in them.
const APART = 0.11 // of the size that things have in their folder
export function shows(scene, part, at, unit, side, near = 1) {
  if (!opens(part, at, unit, side * near)) return false
  return near >= 1 || part.kind !== 'folder' || opens(part, at, unit, side) || unit * scene.hold(part.id, scene.inside(part.over).boxes.get(part.id)).scale >= APART
}
const BAND = 26 // how far a layer reaches over and under its parts
const LEAST = 9 // the smallest letters of a name
const NAMED = 40 // px: a narrower card has no name to read
// A road that no import makes is a broken line: an address that is called, a message, and what people wrote down.
const DASHES = { call: [7, 4], sent: [7, 3, 1.5, 3], said: [2, 4] }

export class Painter {
  // ctx: what it draws with, where that is not the canvas's own pen (pen.js)
  constructor(canvas, ctx = canvas.getContext('2d')) {
    Object.assign(this, { canvas, ctx })
    this.folds = new Map() // the folders seen last: whether each is open, and since when
    this.turn = 0
    this.fade = 170 // ms, in which one opens or closes
    this.dimmed = 1 // how much what is drawn now steps back, where that is not said by how much of it shows
  }

  // draw paints one picture. look says how it is looked at:
  //   {hover, picked, lit, mode, show, only, lens, marks, bad, wrong, road, flow, morph, heights}
  // free is how much of each edge something else lies over; the names of the layers keep away from there.
  // Smaller things lie over it here and there: lies are their places.
  draw({ scene, at, size, scale, colours, look, free = { top: 0, left: 0, foot: 0 }, lies = [] }) {
    const { ctx, canvas } = this
    const [w, h] = [Math.round(size.width * scale), Math.round(size.height * scale)]
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h })
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, size.width, size.height)
    Object.assign(this, { scene, atlas: scene.atlas, size, colours, look, free, lies, zoom: at.zoom, top: [], trails: [], signs: [], closed: new Map(), cuts: 0, turn: this.turn + 1, clock: performance.now(), fading: false })
    if (!scene.atlas.root.parts.length) return
    this.sheet(at)
    for (const late of this.top) late()
    if (look.flow) this.flow(look.flow, at)
  }

  // ---- what the painter of the map that stands up does in its own way (solid.js)

  // sheet draws all there is, from the place where the view stands.
  sheet(at) {
    this.inside('', at.x, at.y, at.zoom, 1, null, '')
  }
  // late has something drawn over all the rest.
  late(draw) {
    this.top.push(draw)
  }
  // order is that in which the parts of a folder are drawn; shade draws what they throw on its ground.
  order(id) {
    return this.atlas.get(id).parts
  }
  shade() {}
  opens(part, at, unit) {
    return shows(this.scene, part, at, unit, 1, this.look.near)
  }
  // ground is what lies under the parts of an open folder.
  ground() {}
  // flags draws the names that stand up: over the lines of a flow, and under its numbers. signs are their places.
  flags() {}
  // strength is how much of a card's own words shows, and through how much of what is in it when it is open.
  strength({ alpha, dim }) {
    return alpha * dim
  }
  through(card) {
    return this.strength(card) * card.open
  }
  // stand draws a card itself, without what is written on it, and answers how to go back from there.
  stand({ id, part, at, round, under, edge, dashed, open, alpha }) {
    const { ctx } = this
    if (this.look.flow && open < 0.5 && alpha > 0.5 && at.width > NAMED) this.closed.set(id, at)
    if (part.group && open < 1) this.pile(at, round, under, edge, 1 - open)
    ctx.beginPath()
    ctx.roundRect(at.x, at.y, at.width, at.height, part.kind === 'system' ? Math.min(at.height / 2, 14) : round)
    ctx.fillStyle = under
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = edge
    if (dashed) ctx.setLineDash([4, 3])
    ctx.stroke()
    ctx.setLineDash([])
    return () => {}
  }
  // pile has several that stand together look like that: another card shows behind the first.
  pile(at, round, under, edge, share) {
    const { ctx } = this
    const [side, up] = [Math.min(7, at.width * 0.06), Math.min(4, at.height * 0.07) * share]
    ctx.beginPath()
    ctx.roundRect(at.x + side, at.y - up, at.width - side * 2, up + round * 2, round)
    ctx.fillStyle = under
    ctx.fill()
    this.edge(edge)
  }
  // ring marks a card that is picked, or under the pointer.
  ring({ at, round }, picked) {
    const { ctx, colours } = this
    ctx.beginPath()
    ctx.roundRect(at.x - 1, at.y - 1, at.width + 2, at.height + 2, round + 1)
    ctx.lineWidth = picked ? 2 : 1.25
    ctx.strokeStyle = picked ? colours.uses : colours.muted
    ctx.stroke()
  }

  // share is how much of a folder's inside shows: all or nothing, but for the moment in which that changes. fading
  // tells that there is such a one, so another picture is due.
  share(id, open) {
    const had = this.folds.get(id)
    if (!had || had.turn < this.turn - 1 || this.look.calm) {
      this.folds.set(id, { open, since: -Infinity, turn: this.turn })
      return open ? 1 : 0
    }
    had.turn = this.turn
    const way = () => Math.min(1, (this.clock - had.since) / this.fade)
    // One that turns back halfway goes on from there.
    if (had.open !== open) Object.assign(had, { open, since: this.clock - (1 - way()) * this.fade })
    const t = way()
    if (t < 1) this.fading = true
    return smooth(0, 1, open ? t : 1 - t)
  }

  seen(x, y, width, height, room = 0) {
    return x < this.size.width + room && y < this.size.height + room && x + width > -room && y + height > -room
  }

  // ---- a folder's inside: its roads, then its parts

  // state is how the folder itself is shown: 'dim' or 'full' holds for all that is in it, 'plain' has a comparison shown
  // there as if nothing was picked, '' leaves it to each part.
  inside(id, x, y, unit, alpha, frame, state) {
    const { scene, look, ctx } = this
    const map = scene.inside(id)
    const old = look.morph && openIn(look.morph.from, id) ? look.morph : null
    const t = old ? old.t : 1
    if (scene.layers && id === '') this.bands(map, x, y, unit)
    this.plots(id, map, x, y, unit, alpha)
    if (alpha > 0.04 && unit > 0.02) {
      ctx.save()
      ctx.globalAlpha = alpha * this.dimmed * (old ? smooth(0.35, 1, t) : 1)
      if (frame) {
        ctx.beginPath()
        ctx.roundRect(frame.x, frame.y, frame.width, frame.height, frame.round)
        ctx.clip()
        this.streets(id, map, x, y, unit, frame, state)
      }
      this.roads(id, map, x, y, unit, state)
      ctx.restore()
    }
    this.shade(id, map, x, y, unit, { alpha, frame, state })
    for (const child of this.order(id, map)) this.place(id, child, map, x, y, unit, alpha, state)
  }
  // plots are where those will stand that are not there yet, or stood that are gone (map/past.js).
  plots(id, map, x, y, unit, alpha) {
    const { ctx, colours, scene } = this
    if (!scene.like || unit < 0.05) return
    ctx.save()
    ctx.globalAlpha = alpha * 0.8
    for (const child of scene.like.atlas.get(id).parts) {
      if (scene.holds(child)) continue
      const box = map.boxes.get(child)
      const at = { x: x + box.x * unit, y: y + box.y * unit, width: box.width * unit, height: box.height * unit }
      if (at.width < 5 || !this.seen(at.x, at.y, at.width, at.height)) continue
      ctx.beginPath()
      ctx.roundRect(at.x, at.y, at.width, at.height, Math.min(12, Math.max(2, 10 * unit)))
      this.edge(colours.rule, 1)
    }
    ctx.restore()
  }
  // edge draws the line of a shape.
  edge(colour, width = 1, dash = null) {
    const { ctx } = this
    ctx.lineWidth = width
    ctx.strokeStyle = colour
    if (dash) ctx.setLineDash(dash)
    ctx.stroke()
    ctx.setLineDash([])
  }
  // place draws one of them where it stands, or on its way there from where it stood before.
  place(id, child, map, x, y, unit, alpha, state) {
    const { morph } = this.look
    let box = map.boxes.get(child)
    let shown = alpha
    if (morph && morph.t < 1 && openIn(morph.from, id)) {
      const { t } = morph
      const was = placeIn(morph.from, id, child)
      if (was) box = { ...box, x: was.x + (box.x - was.x) * t, y: was.y + (box.y - was.y) * t, width: was.width + (box.width - was.width) * t, height: was.height + (box.height - was.height) * t }
      else shown *= t
    }
    this.card(child, box, { x: x + box.x * unit, y: y + box.y * unit, width: box.width * unit, height: box.height * unit }, unit, shown, state, map.least * unit)
  }

  // bands are the layers, from the top, behind the parts that stand in them. Their names stay at the left edge.
  bands(map, x, y, unit) {
    const { ctx, colours, atlas, size, free } = this
    const all = new Map()
    for (const row of map.rows) {
      if (row.band === null || row.band === undefined) continue
      const one = all.get(row.band) ?? all.set(row.band, { top: Infinity, bottom: -Infinity }).get(row.band)
      one.top = Math.min(one.top, row.y)
      one.bottom = Math.max(one.bottom, row.y + row.height)
    }
    const { layers } = atlas.book
    let n = 0
    for (const [band, { top, bottom }] of [...all].sort((a, b) => a[0] - b[0])) {
      const [from, to] = [y + (top - BAND) * unit, y + (bottom + BAND) * unit]
      const title = layers[band]?.title ?? (band === layers.length ? 'In no layer' : 'Outside')
      ctx.fillStyle = mix(colours.module, colours.desk, layers[band] ? (n++ % 2 ? 0.2 : 0.42) : 0)
      ctx.fillRect(0, from, size.width, to - from)
      const [high, low] = [Math.max(from, free.top), Math.min(to, size.height - free.foot)]
      if (low - high < 24) continue
      this.late(() => {
        ctx.font = font(colours, 12, { weight: 600 })
        const words = cut(ctx, title, 160)
        const width = widthOf(ctx, words)
        // In the middle of what is in sight of the band.
        const at = (high + low) / 2 - 10
        ctx.fillStyle = colours.desk
        ctx.globalAlpha = 0.92
        ctx.beginPath()
        ctx.roundRect(free.left + 10, at, width + 16, 20, 5)
        ctx.fill()
        ctx.globalAlpha = 1
        ctx.fillStyle = layers[band] ? colours.ink2 : colours.muted
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'left'
        ctx.fillText(words, free.left + 18, at + 10.5)
      })
    }
  }

  // ---- roads

  // way says whether a road carries what is being looked at: 'uses', 'used' or 'felt'; null when it is to step back for
  // that, and undefined when nothing asks for it.
  way(road, state) {
    const { lit } = this.look
    if (!lit) return undefined
    // Where a function is looked at, the road between the two files is lit for it, and the other way round.
    const isIn = (links, link) => links.has(link) || (link.base ? links.has(link.base) : lit.far.has(link) && links === lit[lit.far.get(link)])
    if (!lit.kept.has(road)) lit.kept.set(road, road.links.some((link) => isIn(lit.uses, link)) ? (lit.tone ?? 'uses') : road.links.some((link) => isIn(lit.used, link)) ? 'used' : null)
    return lit.kept.get(road) ?? (state || !lit.dims ? undefined : null)
  }

  // paintOf is how a road looks: its colour, how strong, and what kind of line; null when it is not to be seen.
  paintOf(road, line, state) {
    const { colours, look } = this
    const way = this.way(road, state)
    const soft = road.soft
    const dash = DASHES[road.kind] ?? []
    if (look.mode === 'changes') {
      if ((road.was === 'new' && look.show === 'before') || (road.was === 'gone' && look.show === 'after')) return null
      const news = road.was === 'new' ? colours.newLine : road.was === 'gone' ? colours.goneLine : null
      if (!news && look.only) return null
      const colour = news ?? (way ? colours[way] : colours.road)
      const alpha = way === null ? 0.16 : news ? 1 : way ? 0.9 : 0.3
      return { colour, alpha, dash: road.was === 'gone' ? [5, 4] : dash, wide: news ? 1.5 : 1, over: !!news || !!way }
    }
    if (look.mode === 'past' && way !== null && (road.was === 'new' || road.was === 'gone')) return { colour: road.was === 'new' ? colours.newLine : colours.goneLine, alpha: 1, dash: road.was === 'gone' ? [5, 4] : dash, wide: 1.5, over: true }
    if (this.isAtFault(road, look.bad)) return { colour: colours.red, alpha: way === null ? 0.3 : 1, dash, wide: 1.4, over: true }
    if (way) return { colour: colours[way], alpha: 1, dash, wide: 1.35, over: true }
    // One that leads back up is part of a circle, or against the order of things. Layers have an order of their own, and
    // groups have none: between two of them there is mostly something both ways.
    const back = line?.up && !soft && !dash.length && !this.scene.layers && !this.grouped(road)
    return { colour: back ? mix(colours.amber, colours.road, 0.75) : colours.road, alpha: way === null ? 0.14 : soft ? 0.5 : 0.85, dash, wide: soft ? 0.7 : 1, over: false }
  }

  // grouped tells of a road between two that are only shown together (crowds.js).
  grouped({ from, to }) {
    return !!(this.atlas.get(from).group || this.atlas.get(to).group)
  }

  // hides says whether a road leaves the view to the main ones of its folder (trunks.js): it shows when it carries what
  // is looked at, and when it came or went.
  hides({ main }, road, { over }) {
    return !!main && !over && !this.look.every && !main.has(road.id)
  }
  // draws says whether a road is to be seen in the picture that stands.
  draws(map, road) {
    const paint = this.paintOf(road, map.roads.get(road.id), '')
    return !!paint && (this.look.road?.id === road.id || !this.hides(map, road, paint))
  }

  roads(id, map, x, y, unit, state) {
    const all = []
    for (const [name, line] of map.roads) {
      const road = map.own.get(name)
      const paint = this.paintOf(road, line, state)
      if (!paint || this.hides(map, road, paint)) continue
      all.push([line, road, paint])
      if (this.isWrong(road)) this.late(() => this.warn(line, x, y, unit))
    }
    // What is looked at lies over the rest.
    all.sort((a, b) => a[2].over - b[2].over)
    const small = Math.min(1.25, Math.max(0.4, unit * 1.05))
    for (const [line, road, paint] of all) {
      this.line(line, x, y, unit, widthFor(road, small) * paint.wide, paint, unit > 0.22)
      const way = paint.over && this.way(road, state)
      if (way) this.trail(id, road, x, y, unit, way)
    }
    if (this.look.road && this.look.road.over === id) {
      const line = map.roads.get(this.look.road.id)
      const road = map.own.get(this.look.road.id)
      if (line && road) {
        const news = this.look.mode === 'changes' ? { new: this.colours.newLine, gone: this.colours.goneLine }[road.was] : null
        this.line(line, x, y, unit, (1.8 + Math.min(3.4, Math.log2(road.weight + 1) * 0.6)) * small, { ...this.paintOf(road, line, 'full'), colour: news ?? this.colours.uses, alpha: 1 }, true)
      }
    }
  }

  // trail notes the way of a road that is looked at, for the lights that run along it (lights.js): {at, long, colour}. A
  // change is felt against the way of the calls.
  trail(id, road, x, y, unit, way) {
    const { points } = this.scene.flat(id).find((one) => one.road === road.id)
    const { at, long } = along(points.map((one, i) => (i % 2 ? y : x) + one * unit))
    this.trails.push({ at: way === 'felt' ? (share) => at(1 - share) : at, long, colour: this.colours[way] })
  }

  // isAtFault says whether one of a road's links is among those (spot.js: faultOf).
  isAtFault(road, fault) {
    if (!fault?.links.size) return false
    if (!fault.kept.has(road)) fault.kept.set(road, road.links.some((link) => fault.links.has(link)))
    return fault.kept.get(road)
  }
  // isWrong says whether a comparison finds fault with what a road brings; warn marks it there.
  isWrong(road) {
    const { wrong, show } = this.look
    return show !== 'before' && this.isAtFault(road, wrong)
  }
  warn({ points }, x, y, unit) {
    const { ctx, colours } = this
    const i = points.length >> 1
    const [[x1, y1], [x2, y2]] = [points[i - 1], points[i]]
    const at = [x + ((x1 + x2) / 2) * unit, y + ((y1 + y2) / 2) * unit]
    const size = Math.min(8, Math.max(4.5, 8 * unit))
    ctx.beginPath()
    ctx.arc(...at, size, 0, Math.PI * 2)
    ctx.fillStyle = colours.red
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = colours.desk
    ctx.stroke()
    ctx.fillStyle = colours.desk
    ctx.fillRect(at[0] - size * 0.12, at[1] - size * 0.55, size * 0.24, size * 0.62)
    ctx.fillRect(at[0] - size * 0.12, at[1] + size * 0.26, size * 0.24, size * 0.26)
  }

  line({ points, side, under }, x, y, unit, wide, { colour, alpha, dash }, head) {
    const { ctx } = this
    const at = points.map(([a, b]) => [x + a * unit, y + b * unit])
    const xs = at.map((p) => p[0])
    const ys = at.map((p) => p[1])
    const [left, top] = [Math.min(...xs), Math.min(...ys)]
    if (!this.seen(left, top, Math.max(...xs) - left, Math.max(...ys) - top, 20)) return
    ctx.save()
    ctx.globalAlpha *= alpha
    ctx.strokeStyle = ctx.fillStyle = colour
    ctx.lineWidth = wide
    ctx.lineJoin = 'round'
    if (dash?.length) ctx.setLineDash(dash.map((one) => one * Math.max(0.6, Math.min(1.2, unit * 1.2))))
    trace(ctx, at, side || under, Math.min(14, 12 * unit))
    ctx.stroke()
    ctx.setLineDash([])
    if (head) {
      const [a, b] = [at[at.length - 2], at[at.length - 1]]
      // A curve comes in straight from above or below.
      this.head(b, side ? Math.atan2(b[1] - a[1], b[0] - a[0]) : b[1] >= a[1] ? Math.PI / 2 : -Math.PI / 2, wide, unit)
    }
    ctx.restore()
  }
  head([x, y], angle, wide, unit) {
    const { ctx } = this
    const size = Math.min(9, Math.max(4, wide * 1.5 + 3.4 * Math.min(1.2, unit + 0.2)))
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.moveTo(0.5, 0)
    ctx.lineTo(-size, size * 0.56)
    ctx.lineTo(-size * 0.76, 0)
    ctx.lineTo(-size, -size * 0.56)
    ctx.fill()
  }

  // streets lead from a part of an open folder to the folder's edge, where the road goes on.
  streets(id, map, x, y, unit, frame, state) {
    const { atlas, look, colours, ctx } = this
    const { streets } = atlas.inside(id)
    if (!streets.length || unit < 0.12) return
    const quiet = streets.length > 60 ? 0.35 : 1
    // In a part that is picked all of them carry what is looked at: many are only a trace of it, and where there are too
    // many roads none shows.
    const all = (state === 'full' || state === 'plain') && streets.length > 24
    const crowd = !!map.main && !look.every
    const drawn = new Set()
    for (const street of streets) {
      const way = this.way(street, state)
      const news = (look.mode === 'changes' || look.mode === 'past') && (street.was === 'new' || street.was === 'gone') ? street.was : null
      if (news && ((news === 'new' && look.show === 'before') || (news === 'gone' && look.show === 'after'))) continue
      const fault = !news && way !== null && this.isAtFault(street, look.bad)
      if (!news && ((!way && (way === null || look.only)) || (crowd && !fault && (!way || all)))) continue
      const box = map.boxes.get(street.part)
      const door = this.scene.door(id, street.road, street.way)
      // It starts where the streets in its part end: at the foot for one to the foot of the folder, at the head for one to
      // its head, and at the side for one to a side.
      const own = this.scene.door(street.part, street.road, street.way)
      const from = [x + (box.x + box.width * own.x) * unit, y + (box.y + box.height * own.y) * unit]
      const to = [frame.x + door.x * frame.width, frame.y + door.y * frame.height]
      const key = `${street.part}${street.way}${door.low}${Math.round(to[0] / 4)}`
      if (!way && !news && !fault && drawn.has(key)) continue
      drawn.add(key)
      ctx.save()
      ctx.globalAlpha *= way ? (all ? 0.3 : 0.95) : news || fault ? 0.9 : 0.5 * quiet
      ctx.strokeStyle = news ? (news === 'new' ? colours.newLine : colours.goneLine) : fault ? colours.red : way ? colours[way] : colours.street
      ctx.lineWidth = (way && !all) || news || fault ? 1.6 : 1
      if (news === 'gone') ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.moveTo(...from)
      if (door.beside) {
        const bend = Math.max(12, Math.abs(to[0] - from[0]) * 0.5) * (door.x < 0.5 ? -1 : 1)
        ctx.bezierCurveTo(from[0] + bend, from[1], to[0] - bend, to[1], to[0], to[1])
      } else {
        const bend = Math.max(12, Math.abs(to[1] - from[1]) * 0.5) * (door.low ? 1 : -1)
        ctx.bezierCurveTo(from[0], from[1] + bend, to[0], to[1] - bend, to[0], to[1])
      }
      ctx.stroke()
      ctx.restore()
    }
  }

  // ---- cards

  // least is how wide the narrowest folder beside it is.
  card(id, box, at, unit, alpha, state, least) {
    if (alpha < 0.03 || at.width < 2.5 || !this.seen(at.x, at.y, at.width, at.height, 6)) return
    const { ctx, colours, look, atlas } = this
    const part = atlas.get(id)
    const { lit } = look
    const changes = look.mode === 'changes'
    // Of what was one sees what came and went; what is in between grew, and says so by its size.
    const was = changes || (look.mode === 'past' && part.was !== 'changed') ? part.was : ''
    if (changes && ((was === 'new' && look.show === 'before') || (was === 'gone' && look.show === 'after'))) return
    // dim is how much it steps back; what is in it does the same then, or shows in full.
    let [dim, next] = [1, state]
    if (!state || state === 'plain') {
      // In a part one picked a comparison shows as it does where nothing is.
      const dims = !state && lit?.dims
      const bright = !state && lit?.parts.has(id)
      if (changes && !was && !bright) [dim, next] = [look.only ? 0.26 : dims ? 0.32 : 0.55, 'dim']
      else if (dims && !bright) [dim, next] = [0.32, 'dim']
      else if (!state && lit?.whole.has(id)) next = changes ? 'plain' : 'full'
    }
    const holds = part.parts.length > 0
    const folder = holds || part.kind === 'folder'
    const open = holds ? this.share(id, this.opens(part, at, unit)) : 0
    const round = Math.min(12, Math.max(2, (folder ? 10 : 7) * Math.min(1.2, unit * 1.1), at.width > 600 ? 12 : 0))
    const [tint, share] = look.lens?.tint(id) ?? []
    const base = was === 'new' ? mix(colours.add, colours.module, 0.75) : was === 'gone' ? mix(colours.del, colours.module, 0.75) : tint ? mix(tint, colours.module, share) : colours.module
    // As a project grows the ground of a new folder is the stage of what comes next.
    const ground = look.mode === 'past' ? colours.ground : was === 'new' ? mix(colours.add, colours.ground, 0.5) : was === 'gone' ? mix(colours.del, colours.ground, 0.5) : colours.ground
    const card = {
      id,
      part,
      box,
      at,
      unit,
      round,
      open,
      was,
      alpha,
      dim,
      bright: !!lit?.whole.has(id),
      under: part.outside && !folder ? mix(base, colours.desk, 0.5) : open ? mix(ground, base, open) : base,
      edge: was === 'new' ? colours.newLine : was === 'gone' ? colours.goneLine : tint ? mix(tint, colours.rule2, Math.min(0.7, share * 2)) : colours.rule2,
      dashed: was === 'gone' || (part.outside && !folder),
    }
    ctx.save()
    ctx.globalAlpha = alpha * dim
    const down = this.stand(card)
    // How much is free over what is in it, for its name: scene.js leaves that.
    if (holds) card.free = part.kind === 'thing' ? ROOM.top * unit : at.height * this.scene.free(id)
    if (open) {
      this.ground(card)
      const hold = this.scene.hold(id, box)
      this.inside(id, at.x + hold.x * unit, at.y + hold.y * unit, unit * hold.scale, this.through(card), { ...at, round }, next)
    }
    ctx.globalAlpha = this.strength(card)
    // On a coloured card quiet words are less quiet: they are to be read there too.
    this.faint = tint && share > 0.12 ? mix(colours.strong, base, 0.78) : colours.muted
    if (folder) this.folderName(card, least)
    else if (part.kind === 'thing') this.thingName(id, part, at, was, unit)
    else if (part.kind === 'file') this.fileName(id, part, at, was)
    else this.systemName(part, at)
    this.mark(id, part, at, was, open)

    const picked = look.picked?.includes(id)
    if (picked || look.hover === id) this.late(() => this.ring(card, picked))
    ctx.restore()
    down()
  }

  // name puts a name into a place, as large as it may be, in one line or two, with its middle at a height. cuts counts
  // those that do not stand there in full.
  name(rows, x, middle, { size, whole }, { weight = 600, lead = 1.2 } = {}) {
    const { ctx, colours } = this
    if (!whole) this.cuts++
    ctx.font = font(colours, size, { weight })
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    rows.forEach((row, i) => ctx.fillText(row, x, middle + 0.5 + (i - (rows.length - 1) / 2) * size * lead))
  }

  // over writes words on a ground of their own, so that a road that passes there goes behind them.
  over(words, x, y, size, under) {
    const { ctx } = this
    const [wide, ink] = [widthOf(ctx, words), ctx.fillStyle]
    ctx.fillStyle = under
    ctx.fillRect(ctx.textAlign === 'right' ? x - wide - 4 : x - 4, y - size, wide + 8, size * 1.4)
    ctx.fillStyle = ink
    ctx.fillText(words, x, y)
  }

  // folderName writes on a folder's card: while it is shut all one should know of it from afar, and once it is open its
  // name, at the edge of what is in it.
  folderName({ id, part, at, open, under, free }, least) {
    if (at.width < 34 || at.height < 13) return
    const { ctx } = this
    for (const [share, draw] of [[1 - open, () => this.shut(id, part, at, least)], [open, () => this.sign(id, part, at, under, free)]]) {
      if (!share) continue
      ctx.save()
      ctx.globalAlpha *= share
      draw()
      ctx.restore()
    }
  }

  shut(id, part, at, least) {
    const { ctx, colours, atlas } = this
    const pad = Math.min(14, Math.max(5, at.width * 0.075))
    const { text } = aboutOf(atlas, id)
    // From some size on there is room for what it is for, and what is in it.
    const roomy = at.height > 104 && at.width > 164
    const facts = at.height > 46 && at.width > 84 ? factsOf(part, this.look.mode, at.width < 128) : ''
    const foot = facts ? (roomy ? 16 : 13) : 0
    const most = Math.min(15, Math.max(11, at.width * 0.1))
    // All cards of one place have their picture, or none has; only a large one always does.
    const pic = at.width > 150 || least > 84 ? Math.min(17, most + 3) : 0
    const left = at.x + pad + (pic ? pic + 7 : 0)
    const rows = at.width > 112 ? Math.min(3, Math.floor((at.height - pad * 2 - foot - most * 1.3 - 6 + 5) / 24)) : 0
    const room = roomy || rows > 0 ? most * 1.3 : at.height - pad * 2 - foot + 2
    const name = fitted(ctx, colours, labelOf(atlas, id), { width: at.x + at.width - pad - left, height: room, most, least: LEAST, short: briefly(atlas, id) })
    const middle = roomy || rows > 0 ? at.y + pad + most * 0.62 : at.y + (at.height - foot) / 2 + (foot ? 1 : 0)
    if (pic) glyph(ctx, pictureOf(atlas, id), at.x + pad, middle - pic / 2, pic, this.faint)
    ctx.fillStyle = colours.strong
    this.name(name.rows, left, middle, name)
    ctx.textBaseline = 'alphabetic'
    let y = middle + most * 0.62 + 5
    const bottom = at.y + at.height - pad - foot
    if (text && roomy) {
      ctx.font = font(colours, 12)
      ctx.fillStyle = colours.ink2
      for (const words of lines(ctx, text, at.width - pad * 2, Math.min(3, Math.floor((bottom - y) / 16)))) ctx.fillText(words, at.x + pad, (y += 16) - 4)
      y += 3
    }
    if (rows > 0) this.contents(part, at.x + pad, y + 1, at.width - pad * 2, bottom - 2, Math.min(11, most), name.whole ? part.rest : part.first?.slice(1))
    else if (at.width > at.height * 4 && at.width > 300) {
      // On a card that is wide and low they stand beside its name.
      const from = left + widthOf(ctx, name.rows[0]) + 24
      const high = Math.min(2, Math.floor((at.height - 14) / 24)) * 24 - 5
      this.contents(part, from, at.y + (at.height - high) / 2 - 1, at.x + at.width - pad - from, at.y + (at.height + high) / 2 + 1, Math.min(11, most), part.rest)
    }
    if (foot) {
      ctx.font = font(colours, roomy ? 11 : 10)
      ctx.fillStyle = this.faint
      const [y, words] = [at.y + at.height - pad - (roomy ? 2 : 1), cut(ctx, facts, at.width - pad * 2)]
      ctx.fillText(words, at.x + pad, y)
      const grown = grownBy(part, this.look.mode)
      const x = at.x + pad + widthOf(ctx, words) + 8
      if (grown && x + widthOf(ctx, grown) < at.x + at.width - pad) {
        ctx.fillStyle = part.more > part.less ? colours.addInk : colours.delInk
        ctx.fillText(grown, x, y)
      }
    }
    if (at.width > 60 && at.height > 34) this.bar(part, at.x + pad, at.y + at.height - 2.5, at.width - pad * 2)
  }

  // bar is the line at a card's foot: its languages, or in a comparison how much came and went.
  bar(part, x, y, width, high = 2) {
    const { ctx, colours, look } = this
    const parts = look.mode === 'changes' ? (part.changed ? [[colours.addInk, part.more], [colours.delInk, part.less]] : []) : Object.entries(part.languages).sort((a, b) => b[1] - a[1]).map(([language, lines]) => [this.tongue(language), lines])
    const all = parts.reduce((sum, [, lines]) => sum + lines, 0)
    if (!all) return
    ctx.save()
    ctx.globalAlpha *= 0.8
    let at = x
    for (const [colour, lines] of parts) {
      const wide = (width * lines) / all
      if (wide < 0.7) continue
      ctx.fillStyle = colour
      ctx.fillRect(at, y - high, wide, high)
      at += wide
    }
    ctx.restore()
  }
  // tongue is the colour of a language: the project's first five have one of their own.
  tongue(language) {
    const { atlas, colours } = this
    if (this.tongues?.colours !== colours || this.tongues.languages !== atlas.root.languages) {
      const all = Object.entries(atlas.root.languages).sort((a, b) => b[1] - a[1]).map(([id]) => id)
      this.tongues = { colours, languages: atlas.root.languages, of: new Map(all.map((id, i) => [id, colours[`chart${Math.min(6, i + 1)}`]])) }
    }
    return this.tongues.of.get(language)
  }

  sign(id, part, at, under, free) {
    const { ctx, colours, atlas } = this
    const { text } = aboutOf(atlas, id)
    // A class has less room for it than a folder: its methods stand close under it.
    const close = part.kind === 'thing'
    const size = close ? Math.min(17, Math.max(8.5, free * 0.44)) : Math.min(17, Math.max(12.5, free * 0.24))
    const y = at.y + (close ? Math.min(free * 0.5, 20) + size * 0.36 : Math.min(free * 0.5, 14) + size * 0.7)
    // Under the edge of the view the way to it says it, over the map.
    if (this.free.top && y - size < this.free.top - 6) return
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    const facts = this.factsOn(id, part, at)
    const pad = close ? Math.min(13, free * 0.4) : 13
    ctx.font = font(colours, size, { weight: 600 })
    const long = widthOf(ctx, labelOf(atlas, id))
    ctx.font = font(colours, 11)
    // The name comes first.
    const beside = widthOf(ctx, facts) + 14
    const right = at.width > 330 && size > 11 && pad + size + 8 + long + 12 + beside <= at.width ? beside : 0
    ctx.font = font(colours, size, { weight: 600 })
    const words = cut(ctx, labelOf(atlas, id), at.width - pad - size - 8 - 12 - right)
    // Of one that reaches out of the window the name stays in sight, as long as there is room for it.
    const [from, to] = [Math.max(at.x, this.free.left), Math.min(at.x + at.width, this.size.width - (this.free.right ?? 0))]
    const x = Math.max(at.x, Math.min(from, at.x + at.width - pad - size - 8 - widthOf(ctx, words) - 12 - right)) + pad
    glyph(ctx, pictureOf(atlas, id), x, y - size * 0.92, size + 1, colours.muted)
    ctx.fillStyle = colours.strong
    const left = x + size + 8
    this.over(words, left, y, size, under)
    // Its size stands at the end of the line, where all of it can be seen.
    if (right && left + widthOf(ctx, words) + 12 <= to - right + 1) {
      ctx.font = font(colours, 11)
      ctx.fillStyle = colours.muted
      ctx.textAlign = 'right'
      this.over(facts, to - 13, y, 11, under)
      ctx.textAlign = 'left'
    }
    if (text && free > 52) {
      ctx.font = font(colours, 12.5)
      ctx.fillStyle = colours.ink2
      this.over(cut(ctx, text, Math.min(760, at.x + at.width - 13 - x)), x, y + 21, 12.5, under)
    }
  }

  // factsOn is what stands at the head of an open folder: how large it is, and how many of its roads show where that is
  // not all of them.
  factsOn(id, part, at) {
    const { mode, every } = this.look
    const facts = factsOf(part, mode)
    const { main, own } = this.scene.inside(id)
    return main && !every && mode !== 'changes' && at.width > 460 ? `${facts} · ${count(main.size)} of ${count(own.size)} roads` : facts
  }

  // contents are the names of what a closed folder holds, as many as find room between two heights: the largest first,
  // and in a comparison what is new, gone or changed.
  contents(part, left, top, width, bottom, size, rest = null) {
    const rows = Math.min(3, Math.floor((bottom - top + 5) / 24))
    if (rows < 1 || !part.parts.length) return
    const { ctx, colours, atlas, look } = this
    const changes = look.mode === 'changes'
    const past = look.mode === 'past'
    const first = ({ was }) => (past && was !== 'changed' && was ? 1 : !changes || !was ? 0 : was === 'changed' ? 1 : 2)
    // Of a group the first are its name already: rest are the others, in the order of how much they are used.
    const all = (part.group && rest ? rest.filter((id) => part.parts.includes(id)) : part.parts)
      .map((id) => atlas.get(id))
      .filter(({ was }) => !changes || !((was === 'new' && look.show === 'before') || (was === 'gone' && look.show === 'after')))
      .sort((a, b) => first(b) - first(a) || (part.group ? 0 : b.lines - a.lines))
    ctx.save()
    ctx.font = font(colours, size)
    ctx.textBaseline = 'middle'
    const pill = (words, x, y, { ink, edge }) => {
      const wide = widthOf(ctx, words) + 14
      ctx.beginPath()
      ctx.roundRect(x, y, wide, 19, 5)
      ctx.fillStyle = mix(colours.ground, colours.module, 0.5)
      ctx.fill()
      ctx.lineWidth = 1
      ctx.strokeStyle = edge
      ctx.stroke()
      ctx.fillStyle = ink
      ctx.fillText(words, x + 7, y + 10)
      return wide + 5
    }
    const more = (n) => `+${n}`
    let [x, row] = [0, 0]
    for (const [i, one] of all.entries()) {
      const rest = all.length - i
      // In the last row there is room left for how many more there are.
      const spare = row === rows - 1 && rest > 1 ? widthOf(ctx, more(rest - 1)) + 19 : 0
      const names = [labelOf(atlas, one.id), ...briefly(atlas, one.id)]
      const most = Math.min(120, width - 14 - (x ? 0 : spare))
      const words = names.find((name) => widthOf(ctx, name) <= most) ?? cut(ctx, names.at(-1), most)
      const wide = widthOf(ctx, words) + 14
      if (x && x + wide + spare > width) {
        if (row === rows - 1) {
          pill(more(rest), left + x, top + row * 24, { ink: colours.muted, edge: colours.module })
          break
        }
        ;[x, row] = [0, row + 1]
      }
      const was = changes || (past && one.was !== 'changed') ? one.was : ''
      const ink = was === 'new' ? colours.addInk : was === 'gone' ? colours.delInk : changes && !was ? colours.muted : colours.ink2
      x += pill(words, left + x, top + row * 24, { ink, edge: was === 'new' ? colours.newLine : was === 'gone' ? colours.goneLine : mix(colours.rule2, colours.module, 0.7) })
    }
    ctx.restore()
  }

  fileName(id, part, at, was) {
    const { ctx, colours, atlas } = this
    if (at.width < 34 || at.height < 11) return
    const tall = at.height > 96 && at.width > 150
    const most = tall ? Math.min(15, at.height * 0.12) : Math.min(13, Math.max(8.5, at.height * 0.34))
    const pad = Math.min(12, at.width * 0.07)
    const middle = tall ? at.y + pad + most * 0.6 : at.y + at.height / 2
    // Its lines, or in a comparison how many came and went.
    const past = this.look.mode === 'past'
    const facts = at.width <= 118 ? [] : was && !past ? [part.less && [`−${count(part.less)}`, colours.delInk], part.more && [`+${count(part.more)}`, colours.addInk]].filter(Boolean) : [[part.unread ? 'not read' : count(part.lines), this.faint]]
    ctx.font = font(colours, Math.min(11, most))
    const wide = facts.reduce((sum, [words]) => sum + widthOf(ctx, words) + 5, facts.length ? 3 : 0)
    // Without its ending a name still says which file it is.
    const words = labelOf(atlas, id)
    const fit = (room) => fitted(ctx, colours, words, { width: room, height: tall ? most * 1.3 : at.height * 0.86, most, least: Math.min(LEAST, most), weight: 500, short: briefly(atlas, id) })
    const room = at.width - pad * 2
    let name = fit(room - wide)
    const shown = name.whole || !facts.length || was
    if (!shown) name = fit(room)
    ctx.fillStyle = was === 'gone' ? colours.delInk : was === 'new' ? colours.addInk : part.unread ? this.faint : colours.ink
    this.name(name.rows, at.x + pad, middle, name, { weight: 500 })
    if (facts.length && shown) {
      ctx.save()
      ctx.font = font(colours, Math.min(11, most))
      ctx.textAlign = 'right'
      let right = at.x + pad + room
      for (const [said, colour] of facts) {
        ctx.fillStyle = colour
        ctx.fillText(said, right, middle + 0.5)
        right -= widthOf(ctx, said) + 5
      }
      ctx.restore()
    }
    if (!tall) return
    // Near enough to read, a file says what it defines.
    const said = (atlas.files.get(id).after ?? atlas.files.get(id).before).said
    const names = [...said.offers.filter(([, kind]) => kind === 'route' || kind === 'table' || kind === 'rpc').map(([, , text]) => text), ...said.names.map(([, name]) => name)]
    const line = Math.min(17, at.height * 0.1)
    const rows = Math.floor((at.height - pad * 2 - most - 6) / line)
    const columns = Math.max(1, Math.floor((at.width - pad * 2) / 150))
    ctx.font = font(colours, Math.min(11.5, line * 0.7), { mono: true })
    ctx.fillStyle = colours.ink2
    ctx.textBaseline = 'alphabetic'
    const column = (at.width - pad * 2) / columns
    const top = at.y + pad + most + 8
    names.slice(0, rows * columns).forEach((name, i) => {
      const last = i === rows * columns - 1 && names.length > rows * columns ? `and ${names.length - rows * columns + 1} more` : name
      ctx.fillText(cut(ctx, last, column - 10), at.x + pad + Math.floor(i / rows) * column, top + line * ((i % rows) + 0.75))
    })
  }

  // thingName writes on the card of a function or a type: its name, what it is for, and its code: strips from afar,
  // and words from near by.
  thingName(id, part, at, was, unit) {
    const { ctx, colours, atlas } = this
    if (at.width < 20 || at.height < 8) return
    const head = CARD.head * unit
    const near = head > 38
    // From near by the name stands over the code, at the same edge.
    const pad = near ? CARD.pad * unit : Math.min(15, Math.max(3.5, CARD.pad * unit))
    const down = Math.min(13, pad * 0.85)
    const most = near ? Math.min(22, 15 + (head - 38) * 0.07) : Math.min(15, Math.max(Math.min(11.5, at.height * 0.5), head * 0.48))
    const words = labelOf(atlas, id)
    const pic = at.width > 96 ? most + 1 : 0
    const left = at.x + pad + (pic && pic + 6)
    // The name goes first. What is left of its line is for the address it answers, or how long it is, or in a comparison
    // how many lines came and went.
    ctx.font = font(colours, most, { weight: 600 })
    const spare = at.x + at.width - pad - left - widthOf(ctx, words) - 12
    const door = was || spare < 70 ? '' : doorOf(part)
    const facts = at.width < 150 ? [] : was ? [part.less && [`−${count(part.less)}`, colours.delInk], part.more && [`+${count(part.more)}`, colours.addInk]].filter(Boolean) : near && !door ? [] : [[door || count(part.lines), this.faint]]
    const small = font(colours, Math.min(11, most), { mono: !!door })
    ctx.font = small
    const said = facts.map(([one, colour]) => [cut(ctx, one, Math.max(36, spare)), colour])
    const wide = said.reduce((sum, [one]) => sum + widthOf(ctx, one) + 7, 0)
    const name = fitted(ctx, colours, words, { width: at.x + at.width - pad - left - wide, height: Math.max(Math.min(head * 0.9, 34), Math.min(at.height - 4, 27)), most, least: Math.min(LEAST, most), weight: 600 })
    const tall = name.size * (1 + 1.2 * (name.rows.length - 1))
    // Where the name needs more than it was given, the code begins under it.
    const room = Math.max(head, tall + 8)
    const coded = unit * CARD.line >= 1 && at.height - room > 5
    const middle = near ? at.y + down + tall / 2 : at.y + (coded ? room : at.height) / 2
    const first = middle - tall / 2 + name.size / 2
    if (pic) glyph(ctx, pictureOf(atlas, id), at.x + pad, first - pic / 2, pic, this.faint)
    ctx.fillStyle = was === 'gone' ? colours.delInk : was === 'new' ? colours.addInk : colours.strong
    this.name(name.rows, left, middle, name)
    ctx.font = small
    ctx.textAlign = 'right'
    let right = at.x + at.width - pad
    for (const [one, colour] of said) {
      ctx.fillStyle = colour
      ctx.fillText(one, right, first + 0.5)
      right -= widthOf(ctx, one) + 7
    }
    ctx.textAlign = 'left'
    if (near) this.under(id, part, { x: at.x + pad, y: middle + tall / 2 + 13, width: at.width - pad * 2, rows: Math.floor((head - down - tall - 4) / 17) })
    if (coded) this.code(part, at, unit, room)
  }
  // under writes what a function is for, and how much uses it, between its name and its code.
  under(id, part, { x, y, width, rows }) {
    if (rows < 1) return
    const { ctx, colours, atlas } = this
    const { text } = aboutOf(atlas, id)
    ctx.textBaseline = 'middle'
    let row = 0
    if (text) {
      ctx.font = font(colours, 12.5)
      ctx.fillStyle = colours.ink2
      for (const words of lines(ctx, text, Math.min(width, 640), Math.min(3, Math.max(1, rows - 1)))) ctx.fillText(words, x, y + row++ * 17)
    }
    if (row >= rows) return
    const { uses, used } = atlas.once(`ends ${id}`, () => endsOf(atlas, id))
    ctx.font = font(colours, 11.5)
    ctx.fillStyle = colours.muted
    ctx.fillText(cut(ctx, [part.unread ? 'not read' : many(part.lines, 'line'), used && `used by ${count(used)}`, uses && `uses ${count(uses)}`].filter(Boolean).join(' · '), width), x, y + row * 17 + 1)
  }

  // code writes the lines of a function under its name.
  code(part, at, unit, room) {
    const { ctx, colours } = this
    const show = this.look.mode === 'changes' ? this.look.show : 'both'
    const page = pageOf(part, show)
    const inks = this.inks()
    ctx.save()
    ctx.beginPath()
    ctx.rect(at.x, at.y + room, at.width, at.height - room - 2)
    ctx.clip()
    if (CARD.size * unit < 5.8) {
      ctx.translate(at.x, at.y)
      ctx.scale(unit, unit)
      for (const [ink, path] of Object.entries(stripsOf(part, show))) {
        ctx.fillStyle = inks.strips[ink]
        ctx.fill(path)
      }
      ctx.restore()
      return
    }
    const size = CARD.size * unit
    const [step, letter, most] = [CARD.line * unit, size * CARD.letter, Math.floor((CARD.width - CARD.pad * 2) / (CARD.size * CARD.letter))]
    ctx.font = `400 ${size.toFixed(2)}px ${colours.mono}`
    ctx.textBaseline = 'middle'
    inkedOf(part, show).forEach((line, i) => {
      const x = at.x + (Math.floor(i / page.rows) * CARD.width + CARD.pad) * unit
      const y = at.y + (CARD.head + ((i % page.rows) + 0.5) * CARD.line) * unit
      if (!this.seen(x, y - step, CARD.width * unit, step * 2)) return
      const [, was] = page.lines[i]
      if (was) {
        ctx.fillStyle = was === 'new' ? colours.add : colours.del
        ctx.fillRect(x - 3, y - step / 2, (CARD.width - CARD.pad * 2) * unit + 6, step)
      }
      for (const [words, what, from] of line) {
        const skip = Math.max(0, -from)
        if (from >= most) break
        ctx.fillStyle = inks.words[what || 'plain']
        ctx.fillText(words.slice(skip, most - from), x + (from + skip) * letter, y)
        if (from + words.length <= most) continue
        ctx.fillStyle = colours.muted
        ctx.fillText('…', x + most * letter, y)
        break
      }
    })
    ctx.restore()
    if (page.left) {
      ctx.font = font(colours, 11)
      ctx.fillStyle = colours.muted
      ctx.textAlign = 'right'
      this.over(`${many(page.left, 'more line')}`, at.x + at.width - CARD.pad * unit, at.y + at.height - 8, 11, colours.module)
      ctx.textAlign = 'left'
    }
  }
  // inks are the colours of code, those of its strips quieter.
  inks() {
    const { colours } = this
    if (this.inked?.colours !== colours) {
      const words = { plain: colours.ink2, quiet: colours.muted, word: mix(colours.uses, colours.strong, 0.5), text: mix(colours.addInk, colours.ink2, 0.75), number: mix(colours.warnInk, colours.ink2, 0.75) }
      const far = (colour, share) => mix(colour, colours.module, share)
      this.inked = { colours, words, strips: { plain: far(colours.ink2, 0.5), quiet: far(colours.muted, 0.34), word: far(colours.ink, 0.72), text: far(colours.ink2, 0.36), number: far(colours.ink2, 0.5), new: far(colours.addInk, 0.9), gone: far(colours.delInk, 0.9) } }
    }
    return this.inked
  }

  systemName(part, at) {
    const { ctx, colours } = this
    if (at.width < 34) return
    const most = Math.min(13.5, Math.max(9, at.height * 0.34))
    const pad = Math.min(14, at.width * 0.09)
    const fit = (pic) => fitted(ctx, colours, part.name, { width: at.width - pad * 2 - pic, height: at.height * 0.86, most, least: Math.min(LEAST, most), weight: 500, known: true })
    // Its name says more than its picture.
    let pic = at.width > 66 ? most + 9 : 0
    let name = fit(pic)
    if (pic && !(name.whole && name.rows.length === 1)) [pic, name] = [0, fit(0)]
    if (pic) glyph(ctx, SYSTEM_ICONS[part.sort] ?? 'cloud', at.x + pad, at.y + at.height / 2 - (most + 3) / 2, most + 3, colours.muted)
    ctx.fillStyle = part.was === 'new' && this.look.mode === 'changes' ? colours.addInk : colours.ink
    this.name(name.rows, at.x + pad + pic, at.y + at.height / 2, name, { weight: 500 })
  }

  // ---- a flow: its steps as bows from part to part, with their numbers

  // shown is the smallest part on the way down to one that can be seen now, and where it is.
  shown(path, at) {
    const id = path ? this.atlas.at(path) : null
    if (!id) return null
    let found = null
    for (const one of this.atlas.chain(id).slice(1)) {
      const place = this.scene.at(one)
      const box = { x: at.x + place.x * at.zoom, y: at.y + place.y * at.zoom, width: place.width * at.zoom, height: place.height * at.zoom }
      found = { id: one, box }
      if (!this.atlas.opens(one) || !opens(this.atlas.get(one), box, place.scale * at.zoom)) break
    }
    return found
  }

  // step is the one it is at, or null for all of it alike.
  flow({ flow, step, t = 1 }, at) {
    const { ctx, colours } = this
    const drawn = new Map() // how many bows already join two parts
    const stays = [] // steps one after the other that do not leave a card: they have one number, 3–6
    const numbers = [] // of the bows: they stand over all of them
    const reached = new Set() // what is outside and has its line already
    const off = [] // names of what is beyond the window, where a bow leaves it
    const steps = flow.steps.map((one, i) => ({ one, i, from: this.shown(one.from, at), to: this.shown(one.to, at), now: step === null || i === step })).filter(({ to }) => to)
    // Where one is so near that the functions show, the other steps would lie over their code: only what goes on from
    // here can be seen well.
    const here = step === null ? null : steps.find(({ now }) => now)?.to
    const near = here && this.atlas.get(here.id).kind === 'thing'
    for (const { one, i, from, to, now } of steps.toSorted((a, b) => a.now - b.now || a.i - b.i)) {
      // What a step asks outside, such as its database, has a line of its own with no number.
      for (const system of now ? (one.systems ?? []) : []) {
        const there = this.shown(system, at)
        if (!there || there.id === to.id || reached.has(`${to.id} ${there.id}`)) continue
        reached.add(`${to.id} ${there.id}`)
        off.push({ along: this.leap(to, there, { colour: colours.uses, width: 1.25, alpha: step === null ? 0.4 : 0.8, turn: 1 }), id: there.id, card: this.roof(to) })
      }
      if (!from || from.id === to.id) continue
      const pair = [from.id, to.id].sort().join()
      const turn = drawn.get(pair) ?? 0
      drawn.set(pair, turn + 1)
      const faint = near && !now && from.id !== here.id
      const along = this.leap(from, to, { colour: now ? colours.uses : colours.muted, width: now ? 2.5 : 1.5, alpha: now ? 1 : faint ? 0.13 : 0.55, turn })
      if (now && t < 1 && along.seen(t)) {
        ctx.beginPath()
        ctx.arc(...along(t), 5, 0, Math.PI * 2)
        ctx.fillStyle = colours.uses
        ctx.fill()
      }
      if (!faint) numbers.push({ along, words: String(i + 1), now })
      if (now && step !== null) off.push({ along: (share) => along(1 - share), id: from.id, card: this.roof(to) })
    }
    for (const { i, from, to, now } of steps) {
      if (from && from.id !== to.id) continue
      const last = stays[stays.length - 1]
      if (last?.id === to.id && last.to === i) Object.assign(last, { to: i + 1, now: last.now || now })
      else stays.push({ id: to.id, place: this.brow(to), from: i + 1, to: i + 1, now })
    }
    this.flags()
    // The numbers keep off the names of the cards, and off each other. On a small map they are small.
    const cards = [...new Map(steps.flatMap(({ from, to }) => [from, to]).filter(Boolean).map((one) => [one.id, this.roof(one)])).values()]
    const high = Math.min(20, Math.max(15, Math.min(...cards.map(({ height }) => height)) * 0.55))
    const taken = []
    const room = new Map() // where the next number stands on a card
    for (const { id, place, from, to, now } of stays) {
      const x = room.get(id) ?? place[0]
      const width = this.number([x, place[1]], from === to ? String(from) : `${from}–${to}`, now, { left: true, high })
      room.set(id, x + width + 4)
      taken.push([x - high / 2 + width / 2, place[1]])
    }
    for (const { along, words, now } of numbers) {
      const place = this.calm(along, [...(this.closed.size ? this.closed.values() : cards), ...this.signs], taken, high)
      if (!place) continue
      taken.push(place)
      this.number(place, words, now, { high })
    }
    const names = []
    for (const { along, id, card } of new Map(off.toReversed().map((one) => [one.id, one])).values()) this.beyond(along, id, taken, names, card)
  }
  // within says whether a place of the window can be seen: nothing lies over it.
  within([x, y], edge = 12) {
    const { size, free, lies } = this
    return x > (free.left ?? 0) + edge && x < size.width - (free.right ?? 0) - edge && y > (free.top ?? 0) + edge && y < size.height - (free.bottom ?? 0) - edge
      && lies.every((box) => x < box.x - edge || x > box.x + box.width + edge || y < box.y - edge || y > box.y + box.height + edge)
  }
  // calm is a place on a bow for its number, as near to the middle as can be: off the other numbers, and off the cards or
  // over as little of one as can be. On a bow too short for that it is as far from the other numbers as can be. It is null
  // where nothing of the bow can be seen.
  calm(along, cards, taken, high = 20) {
    const [start, end] = [along(0), along(1)]
    const seen = sharesOf(Math.hypot(end[0] - start[0], end[1] - start[1])).map(along).filter((place) => this.within(place))
    const half = high / 2 + 1
    const over = ([x, y]) => cards.reduce((sum, box) => sum + Math.max(0, Math.min(x + half, box.x + box.width) - Math.max(x - half, box.x)) * Math.max(0, Math.min(y + half, box.y + box.height) - Math.max(y - half, box.y)), 0)
    const far = ([x, y]) => Math.min(...taken.map(([a, b]) => Math.hypot(a - x, b - y)))
    const apart = seen.filter((place) => far(place) > high + 3)
    if (!apart.length) return seen.length ? seen.reduce((one, two) => (far(two) > far(one) ? two : one)) : null
    let best = null
    for (const place of apart) {
      const much = over(place)
      if (!best || much < best.much) best = { place, much }
      if (!much) break
    }
    return best?.place ?? null
  }
  // beyond says the name of what a bow leads to where it leaves the window: off the numbers of the steps, off the names
  // that stand there already and off the card it comes from. Where too little of the bow is seen for that, it stands over
  // or under it, or beside the card.
  beyond(along, id, taken, names, card = null) {
    if (this.within(along(1), 0)) return
    const { ctx, colours, atlas, size, free } = this
    const part = atlas.get(id)
    const words = labelOf(atlas, id)
    ctx.font = font(colours, 11.5, { weight: 500 })
    const pic = part.kind === 'system' ? 17 : 0
    const width = widthOf(ctx, words) + pic + 16
    const from = (x) => Math.min(size.width - (free.right ?? 0) - width - 6, Math.max((free.left ?? 0) + 6, x - width / 2))
    const middle = (x) => from(x) + width / 2
    const sides = card ? [card.x - width / 2 - 6, card.x + card.width + width / 2 + 6] : []
    const apart = ([x, y]) => taken.every(([a, b]) => Math.abs(a - middle(x)) > width / 2 + 13 || Math.abs(b - y) > 23) && names.every((one) => from(x) > one.x + one.width + 6 || from(x) + width < one.x - 6 || Math.abs(one.y - y) > 28)
      && (!card || middle(x) <= sides[0] + 2 || middle(x) >= sides[1] - 2 || Math.abs(y - card.y - card.height / 2) > card.height / 2 + 13)
    const [start, goal] = [along(0), along(1)]
    let [last, end] = [null, null]
    for (const share of sharesFrom(Math.hypot(goal[0] - start[0], goal[1] - start[1]))) {
      const place = along(share)
      if (this.within(place, 16)) {
        if (!last || apart(place)) last = place
        end = place
      } else if (last) break
    }
    if (!last) return
    if (!apart(last)) {
      const near = [[end[0], end[1] - 26], [end[0], end[1] + 26], ...sides.toSorted((a, b) => Math.abs(a - end[0]) - Math.abs(b - end[0])).map((x) => [x, end[1]])]
      last = near.find((place) => this.within(place, 16) && apart(place)) ?? last
    }
    const x = from(last[0])
    names.push({ x, y: last[1], width })
    ctx.beginPath()
    ctx.roundRect(x, last[1] - 11, width, 22, 6)
    ctx.fillStyle = colours.module2
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = colours.rule2
    ctx.stroke()
    if (pic) glyph(ctx, SYSTEM_ICONS[part.sort] ?? 'cloud', x + 7, last[1] - 6.5, 13, colours.muted)
    ctx.fillStyle = colours.ink
    ctx.textBaseline = 'middle'
    ctx.fillText(words, x + 8 + pic, last[1] + 0.5)
  }
  // roof is where a card is in the window.
  roof({ box }) {
    return box
  }
  // brow is where the numbers of the steps begin that stay on a card: on its edge, over its name.
  brow({ box }) {
    return [box.x + 14, box.y - 5]
  }
  // leap is the bow of a step from one card to another; it answers the place on it at a share of the way, and whether it
  // is seen there: it goes behind the cards it only passes, for over them it would strike out their names.
  leap(from, to, { colour, width, alpha, turn }) {
    const { ctx } = this
    const middle = ({ box }) => [box.x + box.width / 2, box.y + box.height / 2]
    const [a, b] = [edge(from.box, middle(to)), edge(to.box, middle(from))]
    const c = bent(a, b, turn)
    const seen = beside(a, c, b, [...this.closed].filter(([id]) => id !== from.id && id !== to.id).map(([, box]) => box))
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = ctx.fillStyle = colour
    ctx.lineWidth = width
    ctx.beginPath()
    for (const [start, end] of seen) {
      const [one, side, two] = piece(a, c, b, start, end)
      ctx.moveTo(...one)
      ctx.quadraticCurveTo(...side, ...two)
    }
    ctx.stroke()
    if (seen.at(-1)?.[1] === 1) this.tip(b, Math.atan2(b[1] - c[1], b[0] - c[0]), 5 + width * 2)
    ctx.restore()
    return Object.assign(bowed(a, c, b), { seen: (share) => seen.some(([start, end]) => share >= start && share <= end) })
  }
  // tip is the head of a bow.
  tip([x, y], angle, size) {
    const { ctx } = this
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (const side of [-0.45, 0.45]) ctx.lineTo(x - size * Math.cos(angle + side), y - size * Math.sin(angle + side))
    ctx.closePath()
    ctx.fill()
  }

  // number is that of a step, in the middle of a place or from it to the right, and answers how wide it is.
  number([x, y], words, now, { left = false, high = 20 } = {}) {
    const { ctx, colours } = this
    ctx.font = font(colours, Math.max(9, high * 0.55), { weight: 600 })
    const width = Math.max(high, widthOf(ctx, words) + high * 0.6)
    const middle = left ? x + (width - high) / 2 : x
    ctx.beginPath()
    ctx.roundRect(middle - width / 2, y - high / 2, width, high, high / 2)
    ctx.fillStyle = now ? colours.uses : colours.module2
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = now ? colours.uses : colours.rule2
    ctx.stroke()
    ctx.fillStyle = now ? colours.desk : colours.ink2
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(words, middle, y + 0.5)
    ctx.textAlign = 'left'
    return width
  }

  // mark is the small sign in a card's corner: what a comparison or the health says of it.
  mark(id, part, at, was, open) {
    const { ctx, colours, look } = this
    const level = look.marks?.get(id)
    const colour = look.mode === 'health' ? { high: colours.red, mid: colours.amber, low: colours.muted }[level] : was === 'changed' ? colours.amber : null
    if (!colour || at.width < 16 || open > 0.9 || (part.kind === 'thing' && was)) return
    const size = Math.min(4, Math.max(2, at.width * 0.03))
    // On a small card it sits on the corner, where it covers no name.
    const inner = smooth(90, 150, at.width)
    const [x, y] = [at.x + at.width - 2 - (size + 3) * inner, at.y + 2 + (size + 3) * inner]
    if (inner < 1) {
      ctx.beginPath()
      ctx.arc(x, y, size + 1.5, 0, Math.PI * 2)
      ctx.fillStyle = colours.desk
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(x, y, size, 0, Math.PI * 2)
    ctx.fillStyle = colour
    ctx.fill()
  }
}

// widthFor is how wide a road is, by how much goes along it.
export const widthFor = (road, small) => (0.9 + Math.min(3.4, Math.log2(road.weight + 1) * 0.55)) * small

// openIn says whether a part stood in a scene with something in it.
const openIn = (scene, id) => scene.holds(id) && scene.atlas.opens(id)

// placeIn is where a part was in a scene, in the units of a folder's inside: also when it stood in another folder then,
// so that it comes from there. null when it was not there.
function placeIn(scene, folder, id) {
  if (!scene.holds(id)) return null
  if (scene.atlas.get(id).over === folder) return scene.inside(folder).boxes.get(id)
  const [box, inner] = [scene.at(id), scene.innerAt(folder)]
  return { x: (box.x - inner.x) / inner.scale, y: (box.y - inner.y) / inner.scale, width: box.width / inner.scale, height: box.height / inner.scale }
}

// doorOf is the address a function answers, or the message it takes.
const doorOf = ({ thing }) => thing.offers?.find(([, kind, text]) => (kind === 'route' || kind === 'page' || kind === 'take' || kind === 'rpc' || kind === 'command') && text.replace(/^ANY /, '') !== thing.name)?.[2] ?? ''

// factsOf is the line at a folder's foot: how large it is, or what a comparison counts in it.
export function factsOf(part, mode, short = false) {
  if (part.outside) return part.parts.length ? many(part.parts.length, 'package') : ''
  if (part.kind !== 'folder') return filedFacts(part, mode, short)
  if (mode === 'changes' && part.changed) {
    const { new: fresh, gone } = part.count
    const other = part.changed - fresh - gone
    if (short && [fresh, gone, other].filter(Boolean).length > 1) return `${count(part.changed)} changed`
    return [fresh && `${count(fresh)} new`, gone && `${count(gone)} gone`, other && `${count(other)} changed`].filter(Boolean).join(' · ')
  }
  if (short) return many(part.files, 'file')
  // Of a very large project one should know how much of a part was read: the rest is there by name.
  return `${many(part.files, 'file')} · ${part.unread ? (part.unread === part.files ? 'not read' : `${count(part.files - part.unread)} read`) : many(part.lines, 'line')}`
}

// grownBy is by how many lines a part grew since the stop before, where that is worth a word.
export function grownBy({ kind, was, more, less, lines }, mode) {
  const by = more - less
  if (mode !== 'past' || kind !== 'folder' || was !== 'changed' || Math.abs(by) < Math.max(10, lines * 0.02)) return ''
  return `${by > 0 ? '+' : '−'}${count(Math.abs(by))}`
}

// filedFacts is the same for a file one looked into, and for a class.
function filedFacts(part, mode, short) {
  if (mode === 'changes' && part.changed) {
    const { new: fresh = 0, gone = 0, changed = 0 } = part.count ?? {}
    const said = [fresh && `${count(fresh)} new`, gone && `${count(gone)} gone`, changed && `${count(changed)} changed`].filter(Boolean)
    if (said.length) return said.join(' · ')
  }
  if (!part.most) return part.unread ? 'not read' : many(part.lines, 'line')
  const [what, n] = part.most
  return short ? many(n, ...THINGS[what]) : `${many(n, ...THINGS[what])} · ${many(part.lines, 'line')}`
}

// trace follows the points of a road: straight through a row, and in a curve between two.
export function trace(ctx, points, square, round) {
  ctx.beginPath()
  ctx.moveTo(...points[0])
  if (square) {
    for (let i = 1; i < points.length - 1; i++) ctx.arcTo(...points[i], ...points[i + 1], round)
    ctx.lineTo(...points[points.length - 1])
    return
  }
  for (let i = 1; i < points.length; i++) {
    const [[x1, y1], [x2, y2]] = [points[i - 1], points[i]]
    if (Math.abs(x1 - x2) < 0.5) ctx.lineTo(x2, y2)
    else {
      const bend = (y2 - y1) / 2
      ctx.bezierCurveTo(x1, y1 + bend, x2, y2 - bend, x2, y2)
    }
  }
}

// along is the same for a way of straight pieces: [x, y, x, y, ...].
export function along(points) {
  const far = [0]
  for (let i = 2; i < points.length; i += 2) far.push(far.at(-1) + Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]))
  const long = far.at(-1)
  const at = (t) => {
    let i = 1
    while (i < far.length - 1 && far[i] < t * long) i++
    const share = far[i] > far[i - 1] ? Math.min(1, Math.max(0, (t * long - far[i - 1]) / (far[i] - far[i - 1]))) : 0
    return [0, 1].map((k) => points[i * 2 - 2 + k] + (points[i * 2 + k] - points[i * 2 - 2 + k]) * share)
  }
  return { at, long }
}

// edge is where a line from the middle of a card towards a place leaves the card.
function edge({ x, y, width, height }, [px, py]) {
  const [cx, cy] = [x + width / 2, y + height / 2]
  const [dx, dy] = [px - cx, py - cy]
  const t = Math.min(dx ? width / 2 / Math.abs(dx) : Infinity, dy ? height / 2 / Math.abs(dy) : Infinity, 1)
  return [cx + dx * t, cy + dy * t]
}
