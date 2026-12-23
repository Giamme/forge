// scene.js: the atlas laid out on one large sheet. Every folder has a card where it stands among its neighbours, and
// what is in it lies on that card, small, at the scale that fits: so nothing moves while one zooms, and there is no
// end to how deep one can go. A folder is laid out when it is first looked into.
import { crowded } from '../map/crowds.js'
import { layered } from '../map/layered.js'
import { layerOf } from '../map/rules.js'
import { loadOf, trunksOf } from '../map/trunks.js'
import { cameraOf } from './camera.js'
import { GROUND, HEIGHT, lowered, tall } from './heights.js'
import { place } from './layout.js'
import { sizeOf } from './written.js'

const FLAT = cameraOf()

const FILE = { width: 172, height: 48 }
const BASE = 640 // the least width of what lies under the rest
const SYSTEM = { width: 176, height: 52 }
// What a card keeps free around its inside, as a share of itself: the name stands at the top.
const FREE = { top: 0.17, file: 0.115, side: 0.03, bottom: 0.045 }
const HIGH = 0.62 // a folder's card, for each one it is wide
const LOW = 0.17 // and that of what is used all over in a crowded folder: it lies under the rest, as wide as that stands
// A class keeps its methods in the size of the functions beside it: what is free around them, in their own units.
export const ROOM = { top: 40, side: 16, bottom: 16 }
// A file one looked into takes the room of a small folder, the more the more is in it.
const FILED = { least: 236, most: 640, share: 0.27 }
const AIR = 0.6 // of the usual room between two rows, where all cards are small
const CLOSE = 0.72 // the same between functions
// The size of a function's units at which its code is read, that at which it can be read at all, and that at which one
// looks over several.
const READ = 2.75
const LEGIBLE = 2.1
const SKIM = 1.7
const CARDS = 264 // how wide a class is at least: its name has to find room
// insideOf is how much wider than high the inside of a card is: what is in it is laid out for that.
const insideOf = ({ title }) => (1 - FREE.side * 2) / ((title === 'all' ? LOW : HIGH) * (1 - FREE.top - FREE.bottom))

export class Scene {
  // layers: stand the parts in their layers, one under the other. groups: in a crowded folder those that have most to do
  // with each other stand together. shape: how much wider than high the view is that shows the whole. card: what gives a
  // part's card its size, where how large the part is does not count. apart: how far the layers lie under each other
  // where the map stands up; 0 is all on one floor. like: a scene that holds all of these parts and more: each stands
  // where it has it (map/past.js).
  constructor(atlas, { layers = false, groups = true, shape = 1.2, card = null, apart = 1, like = null } = {}) {
    this.like = like
    this.layers = layers && !!atlas.book?.layers.length
    this.shape = shape
    this.card = card
    this.apart = apart
    // By its layers the project has other folders at the top, and with groups more of them, so the scene has an atlas of
    // its own.
    const shown = this.layers ? layered(atlas) : atlas
    this.atlas = groups ? crowded(shown, like?.atlas) : shown
    this.insides = new Map()
    this.places = new Map()
    this.doors = new Map()
  }

  // size is a card's own, by how much of its folder it is: a large part looks large.
  size(id, share) {
    const part = this.atlas.get(id)
    const { kind } = part
    if (this.card) return this.card(id)
    if (kind === 'thing') return part.parts.length ? this.around(id) : sizeOf(part)
    if (kind === 'file' && part.parts.length) {
      const width = Math.round(Math.min(FILED.most, Math.max(FILED.least, this.inside(id).width * FILED.share)))
      return { width, height: Math.round(width * HIGH) }
    }
    if (kind === 'file') return FILE
    if (kind === 'system' || kind === 'package') return SYSTEM
    if (part.title === 'all') return { width: BASE, height: Math.round(BASE * LOW), base: true }
    const width = Math.round(196 + 344 * Math.sqrt(share))
    return { width, height: Math.round(width * HIGH) }
  }

  // around is the size of a class: that of its methods as they are laid out, and what is free around them.
  around(id) {
    const { width, height } = this.inside(id)
    return { width: Math.round(Math.max(CARDS, width + ROOM.side * 2)), height: Math.round(height + ROOM.top + ROOM.bottom) }
  }

  // inside lays a folder out: {width, height, boxes, roads, rows, own, main}, own the roads of the atlas by id, and main
  // the ids of those that show by themselves where there are too many (trunks.js).
  inside(id) {
    const known = this.insides.get(id)
    if (known) return known
    const { atlas, like } = this
    if (like) {
      const own = new Map(atlas.inside(id).roads.map((road) => [road.id, road]))
      const all = like.inside(id)
      const map = { ...all, flat: null, own, roads: new Map([...all.roads].filter(([road]) => own.has(road))) }
      this.insides.set(id, map)
      return map
    }
    const part = atlas.get(id)
    const all = part.lines || 1
    // A group is as large as it takes for those in it.
    const crowd = part.parts.reduce((sum, child) => sum + (atlas.get(child).group ? atlas.get(child).parts.length : 0), 0)
    const banded = this.layers && id === ''
    const count = atlas.book?.layers.length ?? 0
    const items = part.parts.map((child) => {
      const one = atlas.get(child)
      const outside = one.kind === 'system' || one.kind === 'package'
      const layer = banded && !outside ? layerOf(atlas, child) : null
      // What is outside the project stands under all of it.
      return { id: child, ...this.size(child, one.group ? one.parts.length / crowd : one.lines / all), ...(banded ? { band: outside ? count + 1 : (layer?.place ?? count) } : outside && { last: true }) }
    })
    const { roads } = atlas.inside(id)
    const main = trunksOf(atlas, id)
    const drawn = roads.map((road) => ({ id: road.id, from: road.from, to: road.to, weight: loadOf(road) }))
    const [ways, aside] = main ? [drawn.filter((road) => main.has(road.id)), drawn.filter((road) => !main.has(road.id))] : [drawn, []]
    const map = { ...place(items, ways, { aspect: id === '' ? this.shape : insideOf(part), air: this.card ? AIR : part.kind === 'folder' ? 1 : CLOSE, aside }), own: new Map(roads.map((road) => [road.id, road])), main }
    // The narrowest of its folders: what a card shows beside its name is the same for all that stand together.
    map.least = Math.min(...items.filter((item) => atlas.get(item.id).kind === 'folder').map((item) => item.width))
    if (banded) map.bands = new Map(items.map((item) => [item.id, item.band]))
    this.insides.set(id, map)
    return map
  }

  get whole() {
    const { width, height } = this.inside('')
    return { x: 0, y: 0, width, height }
  }

  // hold is where a card keeps its inside, in the card's own units: {x, y, scale} of the inside's corner.
  hold(id, box) {
    const { width, height } = this.inside(id)
    if (this.atlas.get(id).kind === 'thing') return { x: (box.width - width) / 2, y: ROOM.top, scale: 1 }
    const top = this.free(id)
    const [w, h] = [box.width * (1 - FREE.side * 2), box.height * (1 - top - FREE.bottom)]
    const scale = Math.min(w / width, h / height, 1)
    return { x: box.width * FREE.side + (w - width * scale) / 2, y: box.height * top + (h - height * scale) / 2, scale }
  }
  // free is the share of an open card over what is in it, where its name stands. A file has less to say there.
  free(id) {
    return this.atlas.get(id).kind === 'file' ? FREE.file : FREE.top
  }

  // holds says whether a part has a card of its own here. A group is known by its name on every map of the project, also
  // where nothing is grouped.
  holds(id) {
    return this.atlas.standing(id)[0] === id
  }
  // at is a part's place on the sheet: {x, y, width, height, scale}, scale the size of its card's own units there.
  at(id) {
    if (id === '') return { ...this.whole, scale: 1 }
    const known = this.places.get(id)
    if (known) return known
    const { over } = this.atlas.get(id)
    const outer = this.innerAt(over)
    const box = this.inside(over).boxes.get(id)
    const place = { x: outer.x + box.x * outer.scale, y: outer.y + box.y * outer.scale, width: box.width * outer.scale, height: box.height * outer.scale, scale: outer.scale }
    this.places.set(id, place)
    return place
  }

  // innerAt is where the inside of a folder lies on the sheet: its corner, and the size of its units.
  innerAt(id) {
    if (id === '') return { x: 0, y: 0, scale: 1 }
    const { over } = this.atlas.get(id)
    const box = this.inside(over).boxes.get(id)
    const at = this.at(id)
    const hold = this.hold(id, box)
    return { x: at.x + hold.x * at.scale, y: at.y + hold.y * at.scale, scale: at.scale * hold.scale }
  }

  // ---- heights, for the map that stands up

  // riseOf is how high a part's block is, in the units of the folder it stands in, each of so many dots on the screen;
  // one that is open is a low floor.
  riseOf(id, heights, open = false, unit = 1) {
    const part = this.atlas.get(id)
    if (open) return HEIGHT.floor
    if (part.outside && part.kind !== 'folder') return HEIGHT.system
    return lowered(tall(part, heights?.of(id) ?? 0.2), unit)
  }
  // groundOf is how high over the sheet the ground lies that a part stands on, and floorOf that of an open folder.
  groundOf(id) {
    if (id === '') return 0
    const { over } = this.atlas.get(id)
    return over === '' ? this.liftOf(id) : this.floorOf(over)
  }
  floorOf(id) {
    return id === '' ? 0 : this.groundOf(id) + HEIGHT.floor * this.at(id).scale
  }

  // floors are the layers from the first to the last, each a piece of ground of its own: {band, title, from, to, start,
  // parts, roads}, from and to being where on the sheet it begins and ends, and start where the first of its parts
  // stands. A road that goes from one to another is cut there.
  get floors() {
    if (!this.layers) return []
    if (this.storeys) return this.storeys
    const map = this.inside('')
    const { layers } = this.atlas.book
    const all = new Map()
    for (const row of map.rows) {
      const one = all.get(row.band) ?? all.set(row.band, { band: row.band, title: layers[row.band]?.title ?? (row.band === layers.length ? 'In no layer' : 'Outside'), top: row.y, bottom: 0, parts: [], roads: [] }).get(row.band)
      one.bottom = Math.max(one.bottom, row.y + row.height)
    }
    const floors = (this.storeys = [...all.values()].sort((a, b) => a.top - b.top))
    floors.forEach((one, i) => {
      one.from = i ? (floors[i - 1].bottom + one.top) / 2 : one.top - GROUND.edge
      one.to = i + 1 < floors.length ? (one.bottom + floors[i + 1].top) / 2 : one.bottom + GROUND.edge
      one.under = floors.length - 1 - i
    })
    const at = (y) => Math.max(0, floors.findIndex((one) => y <= one.to + 0.01))
    for (const id of this.atlas.root.parts) {
      const { x, y } = map.boxes.get(id)
      const floor = floors[at(y + 1)]
      floor.parts.push(id)
      floor.start = Math.min(floor.start ?? Infinity, x)
    }
    for (const { road, points } of this.flat('')) {
      let here = at(points[1])
      let piece = { road, points: [[points[0], points[1]]], first: true }
      for (let i = 2; i < points.length; i += 2) {
        let [x, y] = [points[i - 2], points[i - 1]]
        const [tx, ty] = [points[i], points[i + 1]]
        // Past the edge of a floor, however many it crosses at once.
        for (let step = Math.sign(ty - y); step && (step > 0 ? ty > floors[here].to + 0.01 && here + 1 < floors.length : ty < floors[here].from - 0.01 && here > 0); ) {
          const edge = step > 0 ? floors[here].to : floors[here].from
          const mid = x + ((tx - x) * (edge - y)) / (ty - y)
          piece.points.push([mid, edge])
          floors[here].roads.push(piece)
          here += step
          piece = { road, points: [[mid, edge]], falls: step }
          ;[x, y] = [mid, edge]
        }
        piece.points.push([tx, ty])
      }
      floors[here].roads.push(Object.assign(piece, { last: true }))
    }
    return floors
  }
  // liftOf is how high the floor of a part at the top lies.
  liftOf(id) {
    if (!this.layers) return 0
    this.lifts ??= new Map(this.floors.flatMap((floor) => floor.parts.map((one) => [one, floor.under])))
    return (this.lifts.get(id) ?? 0) * HEIGHT.step * this.apart
  }

  // names are the layers of some parts: where the first part of each starts on the sheet, and how much room the layer's
  // name takes on the screen, at the left edge.
  names(ids = this.atlas.root.parts) {
    const { bands, boxes } = this.inside('')
    const { layers } = this.atlas.book
    return [...Map.groupBy(ids, (id) => bands.get(id))].map(([band, own]) => ({ start: Math.min(...own.map((id) => boxes.get(id).x)), room: 34 + 7 * Math.min(23, (layers[band]?.title ?? 'In no layer').length) }))
  }
  // aside is how far from the left edge the whole has to stand at a zoom, for those names to cover no part.
  aside(zoom) {
    return this.layers ? Math.max(0, ...this.names().map(({ start, room }) => room - start * zoom)) : 0
  }

  // beside moves some parts to the right for those names, and makes them smaller where that is not enough.
  beside(at, ids, { x, y, width, height }, clear, pad) {
    const names = this.names(ids)
    const least = (zoom) => Math.max(...names.map(({ start, room }) => clear.x + room - start * zoom))
    if (least(at.zoom) <= at.x) return at
    const [end, right] = [x + width, clear.x + clear.width - pad]
    const most = Math.min(at.zoom, ...names.map(({ start, room }) => (right - clear.x - room) / (end - start)))
    // Not by more than a quarter: then a name may lie over a part.
    const zoom = Math.max(most, at.zoom * 0.76)
    return { zoom, x: Math.min(least(zoom), right - end * zoom), y: clear.y + clear.height / 2 - (y + height / 2) * zoom }
  }

  // view is where the sheet must lie, {x, y, zoom}, for some parts to fill a part of the window: {x, y, width, height}.
  view(some, clear, camera = FLAT) {
    const ids = some.flatMap((id) => this.atlas.standing(id))
    if (!camera.flat) return this.seenFrom(ids, clear, camera)
    const boxes = ids.map((id) => this.at(id))
    const x = Math.min(...boxes.map((box) => box.x))
    const y = Math.min(...boxes.map((box) => box.y))
    const width = Math.max(...boxes.map((box) => box.x + box.width)) - x
    const height = Math.max(...boxes.map((box) => box.y + box.height)) - y
    const pad = Math.min(28, clear.width * 0.04)
    // One card alone does not fill the view: it is as large as one reads it.
    const most = this.nearest(ids, { one: 420, some: 190 })
    // A small project is not blown up.
    const own = ids.includes('') ? 1.25 : Infinity
    const zoom = Math.max(this.least(ids), Math.min((clear.width - pad * 2) / width, (clear.height - pad * 2) / height, most, own))
    // What is too long to be shown whole begins at the top left, as one reads it.
    const from = (start, room, at, long) => (long * zoom > room - pad ? start + pad - at * zoom : start + room / 2 - (at + long / 2) * zoom)
    const middle = { zoom, x: from(clear.x, clear.width, x, width), y: from(clear.y, clear.height, y, height) }
    const tops = ids.includes('') ? this.atlas.root.parts : ids
    return this.layers && tops.every((id) => this.atlas.get(id).over === '') ? this.beside(middle, tops, { x, y, width, height }, clear, pad) : middle
  }

  // nearest is how near one goes to some cards on which there is nothing to look into: as near as it takes to read
  // them. one is how wide a card is then that stands alone, some that of several. Code is read letter by letter.
  nearest(ids, { one, some }) {
    if (ids.some((id) => this.atlas.opens(id) || this.atlas.get(id).kind === 'folder')) return Infinity
    return Math.min(...ids.map((id) => (this.atlas.get(id).kind === 'thing' ? (ids.length === 1 ? READ : SKIM) / this.at(id).scale : (ids.length === 1 ? one : some) / this.at(id).width)))
  }

  // least is how near one goes at least: to a function as near as it takes to read it, however long it is.
  least(ids) {
    const [id] = ids
    const { kind, parts } = this.atlas.get(id)
    return ids.length === 1 && kind === 'thing' && !parts.length ? LEGIBLE / this.at(id).scale : 0
  }

  // seenFrom is that view for a camera that looks from the side: what the blocks take up of the window counts.
  seenFrom(ids, clear, camera) {
    const { x, y, width, height } = this.bounds(ids, camera)
    const pad = Math.min(34, clear.width * 0.05)
    const most = ids.includes('') ? 1.7 : this.nearest(ids, { one: 420, some: 230 })
    const zoom = Math.max(this.least(ids), Math.min((clear.width - pad * 2) / width, (clear.height - pad * 2) / height, most))
    return { zoom, x: clear.x + clear.width / 2 - (x + width / 2) * zoom, y: clear.y + clear.height / 2 - (y + height / 2) * zoom }
  }

  // bounds is what some parts take up as such a camera sees them, at the size they have on the sheet; the whole project
  // with the ground it stands on.
  bounds(ids, camera) {
    const { width: wide, height: high } = this.whole
    const { edge, names } = GROUND
    const boxes = ids.flatMap((id) => {
      if (id === '' && this.layers) return this.floors.map(({ from, to, under }) => camera.around({ x: -names, y: from, width: wide + names + edge, height: to - from }, 0, (under * this.apart + 0.6) * HEIGHT.step))
      if (id === '') return [camera.around({ x: -edge, y: -edge, width: wide + edge * 2, height: high + edge * 2 }, 0, 0)]
      const [box, low] = [this.at(id), this.groundOf(id)]
      const inner = this.atlas.opens(id) ? this.innerAt(id).scale : box.scale
      return [camera.around(box, low, low + HEIGHT.most * 0.7 * inner)]
    })
    const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
    return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y }
  }

  // door is where a road leaves a card or comes to it, as a share of the card: {x, y, low, beside}. Streets inside lead
  // there: low says that they do so at the foot of the card, as those to a road that leads back up, and beside that it is
  // at its left or right. A road that joins two folders further out has its door on the side where the street of the
  // folder over this one comes to it.
  door(id, road, way) {
    const key = `${id}\n${road}\n${way}`
    const known = this.doors.get(key)
    if (known) return known
    const { over } = this.atlas.get(id)
    const map = this.inside(over)
    const line = map.roads.get(road)
    let door
    if (line) {
      const box = map.boxes.get(id)
      const [x, y] = way === 'out' ? line.points[0] : line.points[line.points.length - 1]
      door = { x: (x - box.x) / box.width, y: (y - box.y) / box.height }
      door.low = door.y > 0.98 || (door.y > 0.02 && way === 'out')
      door.beside = door.y > 0.02 && door.y < 0.98
    } else {
      const { low, beside, x } = over ? this.door(over, road, way) : { low: way === 'out' }
      door = beside ? { x: x < 0.5 ? 0 : 1, y: 0.5, low, beside } : { x: 0.5, y: low ? 1 : 0, low, beside: false }
    }
    this.doors.set(key, door)
    return door
  }

  // flat is each road of a folder as short straight pieces, to find the one under a pointer.
  flat(id) {
    const map = this.inside(id)
    map.flat ??= [...map.roads].map(([road, line]) => ({ road, points: pieces(line) }))
    return map.flat
  }

  // roadsAt lists the roads of a folder within a distance of a place of its inside, the nearest first. Roads that run
  // together there are all in it.
  roadsAt(id, x, y, far) {
    const out = []
    for (const { road, points } of this.flat(id)) {
      let near = Infinity
      for (let i = 2; i < points.length && near > 0; i += 2) near = Math.min(near, away(x, y, points[i - 2], points[i - 1], points[i], points[i + 1]))
      if (near <= far) out.push({ road: this.inside(id).own.get(road), near })
    }
    return out.sort((a, b) => a.near - b.near || b.road.weight - a.road.weight)
  }
}

const STEPS = 10
function pieces({ points, side, under }) {
  const out = [...points[0]]
  for (let i = 1; i < points.length; i++) {
    const [[x1, y1], [x2, y2]] = [points[i - 1], points[i]]
    if (!side && !under && Math.abs(x1 - x2) >= 0.5) {
      const bend = (y2 - y1) / 2
      for (let step = 1; step < STEPS; step++) {
        const t = step / STEPS
        const [a, b, c, d] = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3]
        out.push((a + b) * x1 + (c + d) * x2, a * y1 + b * (y1 + bend) + c * (y2 - bend) + d * y2)
      }
    }
    out.push(x2, y2)
  }
  return out
}

// away is how far a place is from a straight piece.
function away(x, y, x1, y1, x2, y2) {
  const [dx, dy] = [x2 - x1, y2 - y1]
  const long = dx * dx + dy * dy
  const t = long ? Math.min(1, Math.max(0, ((x - x1) * dx + (y - y1) * dy) / long)) : 0
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy)
}
