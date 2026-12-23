// layout.js: where the parts of one open folder stand, and how the roads between them run. Who uses stands over what
// it uses, in rows; a road that passes a row goes through it between two parts, and all roads to one part join into
// one on the way, so that the parts everybody uses show by the thick road that leads to them. Roads that lead back up
// are those of a circle, or against the layers.
//
// The same parts and roads always give the same picture: nothing here is random.
import { order } from '../map/cycles.js'

const GAP = { x: 30, y: 54, thin: 13 }
const PASS = 9 // the width of a road that passes a row
const MOST_SPREAD = { x: 5, y: 2.1 }
const MOST_PASSED = 260 // of more parts than this the roads are not led around

// place answers
//   {width, height, boxes: Map(id -> {x, y, width, height, row}), roads: Map(id -> {points, up, side}), rows, bands}
//   items: [{id, width, height, band, last, base}]   band: the layer it must stand in, from the top; undefined for none
//                                                    last: it stands under all the others
//                                                    base: it lies under all of them, as wide as they stand
//   roads: [{id, from, to, weight}]
//   aspect: how much wider than high the place is that the picture is made for
//   air: how much of the usual room is between two rows; a small picture has less
//   aside: roads that do not say where the parts stand: they take the ways that are left between them
export function place(every, roads, { aspect: shape = 1.6, air = 1, aside = [] } = {}) {
  const [items, bases] = [every.filter((item) => !item.base), every.filter((item) => item.base)]
  // What lies under the rest leaves it so much less of the height.
  const aspect = bases.length ? 1 / Math.max(0.2, 1 / shape - sum(bases.map(({ width, height }) => height / width)) - 0.04) : shape
  const all = new Map(items.map((item) => [item.id, item]))
  const own = roads.filter((road) => road.from !== road.to && all.has(road.from) && all.has(road.to))
  const joined = new Set(own.flatMap((road) => [road.from, road.to]))
  const bands = items.some((item) => item.band !== undefined)
  const linked = items.filter((item) => joined.has(item.id) || (bands && item.band !== undefined))
  const alone = items.filter((item) => !linked.includes(item))

  const area = items.reduce((sum, item) => sum + (item.width + GAP.x) * (item.height + GAP.y), 0)
  const widest = Math.max(1, ...items.map((item) => item.width))
  const room = Math.max(widest, Math.sqrt(area * aspect) * 1.06)

  const rows = bands ? banded(linked, own, room) : layered(linked, own, room, aspect)
  const lines = passes(rows, own, linked.length <= MOST_PASSED)
  sort(lines)
  const { spread, wide } = roomier(lines, aspect, air)
  across(lines, Math.max(room, wide), spread)
  const out = finish({ lines, own, alone, room, aspect, air, bands: bands ? rows.map((row) => row.band) : null })
  for (const item of bases) under(item, out, air)
  // Those to and from a base go the same way.
  const joins = [...aside, ...(bases.length ? roads.filter((road) => !out.roads.has(road.id)) : [])]
  for (const road of joins) if (road.from !== road.to && out.boxes.has(road.from) && out.boxes.has(road.to)) out.roads.set(road.id, through(road, out))
  return out
}

// under lays a part as a base under all that stands already, and keeps its shape.
function under({ id, width, height }, out, air) {
  const wide = Math.max(width, out.width)
  const high = (height * wide) / width
  // What is narrower stands in the middle over it.
  const off = (wide - out.width) / 2
  if (off) {
    for (const box of out.boxes.values()) box.x += off
    for (const { points } of out.roads.values()) for (const point of points) point[0] += off
  }
  const y = out.height + GAP.y * 0.7 * air
  out.boxes.set(id, { x: 0, y, width: wide, height: high, row: out.rows.length, alone: true })
  out.rows.push({ y, height: high, band: null })
  Object.assign(out, { width: wide, height: y + high })
}

// ---- rows

// levels gives each part the row under all that use it, roads that lead back left out.
function levels(items, roads) {
  const ids = items.map((item) => item.id).sort()
  const line = order(ids, [...roads].sort((a, b) => (a.id < b.id ? -1 : 1)))
  const rank = new Map(line.map((id, i) => [id, i]))
  const down = roads.filter((road) => rank.get(road.from) < rank.get(road.to))
  const out = new Map(ids.map((id) => [id, []]))
  const into = new Map(ids.map((id) => [id, []]))
  for (const road of down) {
    out.get(road.from).push(road.to)
    into.get(road.to).push(road.from)
  }
  const level = new Map()
  for (const id of line) level.set(id, Math.max(0, ...into.get(id).map((from) => (level.get(from) ?? 0) + 1)))
  // One that nobody uses stands right over the first it uses, not at the very top.
  for (const id of [...line].reverse()) if (out.get(id).length) level.set(id, Math.max(level.get(id), Math.min(...out.get(id).map((to) => level.get(to))) - 1))
  const under = Math.max(0, ...items.filter((item) => !item.last).map((item) => level.get(item.id) + 1))
  for (const item of items) if (item.last) level.set(item.id, under)
  return level
}

const sum = (all) => all.reduce((total, one) => total + one, 0)
const widthOf = (row) => sum(row.map((item) => item.width + GAP.x)) - GAP.x
const heightOf = (row) => Math.max(...row.map((item) => item.height))

function layered(items, roads, room, aspect) {
  if (!items.length) return []
  const level = levels(items, roads)
  const by = new Map()
  for (const item of items) by.get(level.get(item.id))?.push(item) ?? by.set(level.get(item.id), [item])
  // Where a row is too long, those that belong more to what is under it go to its lower half.
  const pull = new Map(items.map((item) => [item.id, 0]))
  for (const road of roads) {
    const step = level.get(road.to) - level.get(road.from)
    pull.set(road.from, pull.get(road.from) + 1 / (Math.abs(step) || 1))
    pull.set(road.to, pull.get(road.to) - 1 / (Math.abs(step) || 1))
  }
  let rows = []
  for (const key of [...by.keys()].sort((a, b) => a - b)) {
    const row = by.get(key).sort((a, b) => pull.get(a.id) - pull.get(b.id) || (a.id < b.id ? -1 : 1))
    const parts = Math.max(1, Math.ceil(widthOf(row) / (room * 1.12)))
    let left = row
    for (let n = parts; n > 0; n--) {
      const want = widthOf(left) / n
      let i = 1
      while (i < left.length - (n - 1) && widthOf(left.slice(0, i + 1)) <= want + left[i].width / 2) i++
      rows.push(n === 1 ? left : left.slice(0, i))
      left = left.slice(i)
    }
  }
  // A long chain would make a tower: two rows with room in them become one, until the shape is right.
  const shape = () => Math.max(...rows.map(widthOf)) / rows.reduce((sum, row) => sum + heightOf(row) + GAP.y, 0)
  const ends = (row) => row.some((item) => item.last)
  while (rows.length > 1 && shape() < aspect * 0.72) {
    let best = -1
    for (let i = 0; i + 1 < rows.length; i++) {
      if (ends(rows[i]) !== ends(rows[i + 1])) continue
      const both = widthOf(rows[i]) + widthOf(rows[i + 1]) + GAP.x
      if (both <= room * 1.12 && (best < 0 || both < widthOf(rows[best]) + widthOf(rows[best + 1]) + GAP.x)) best = i
    }
    if (best < 0) break
    rows.splice(best, 2, [...rows[best], ...rows[best + 1]])
  }
  rows = rows.map((row) => Object.assign(row, { band: null }))
  return rows
}

// banded puts the parts into the layers they were given, each in as many rows as it takes; the rest stands under them.
function banded(items, roads, room) {
  const level = levels(items, roads)
  const rows = []
  const last = Math.max(0, ...items.map((item) => item.band ?? 0)) + 1
  for (let band = 0; band <= last; band++) {
    const inside = items.filter((item) => (item.band ?? last) === band).sort((a, b) => level.get(a.id) - level.get(b.id) || (a.id < b.id ? -1 : 1))
    let row = null
    for (const item of inside) {
      if (!row || widthOf([...row, item]) > room * 1.12) rows.push((row = Object.assign([], { band: band === last ? null : band })))
      row.push(item)
    }
  }
  return rows
}

// ---- roads that pass a row: one for all that lead to the same part

function passes(rows, roads, led) {
  const lines = rows.map((row) => row.map((item) => ({ id: item.id, item, width: item.width, near: [] })))
  const at = new Map()
  lines.forEach((line, row) => line.forEach((node) => at.set(node.id, { row, node })))
  const ways = new Map()
  const pass = (row, id) => {
    const known = at.get(id)
    if (known) return known.node
    const node = { id, item: null, width: PASS, near: [] }
    lines[row].push(node)
    at.set(id, { row, node })
    return node
  }
  const join = (a, b, weight) => {
    a.near.push([b, weight])
    b.near.push([a, weight])
  }
  for (const road of roads) {
    const [a, b] = [at.get(road.from), at.get(road.to)]
    const way = [a.node]
    if (a.row !== b.row && led) {
      const step = a.row < b.row ? 1 : -1
      for (let row = a.row + step; row !== b.row; row += step) way.push(pass(row, `${step > 0 ? '' : 'up '}${road.to}\n${row}`))
    }
    way.push(b.node)
    for (let i = 1; i < way.length; i++) join(way[i - 1], way[i], Math.min(4, road.weight ?? 1))
    ways.set(road.id, way)
  }
  return Object.assign(lines, { ways, at })
}

// ---- the order in each row, so that few roads cross

function sort(lines) {
  const place = new Map()
  const note = () => lines.forEach((line) => line.forEach((node, i) => place.set(node, line.length > 1 ? i / (line.length - 1) : 0.5)))
  const rowOf = new Map(lines.flatMap((line, row) => line.map((node) => [node, row])))
  note()
  const crossings = () => {
    let sum = 0
    for (let row = 0; row + 1 < lines.length; row++) {
      const pairs = []
      for (const node of lines[row]) for (const [other] of node.near) if (rowOf.get(other) === row + 1) pairs.push([lines[row].indexOf(node), lines[row + 1].indexOf(other)])
      if (pairs.length > 1500) return Infinity
      pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1])
      for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) if (pairs[j][1] < pairs[i][1]) sum++
    }
    return sum
  }
  let best = { sum: Infinity, lines: lines.map((line) => [...line]) }
  const turns = lines.length > 1 ? 14 : 1
  for (let turn = 0; turn < turns; turn++) {
    const down = turn % 2 === 0
    for (let k = 0; k < lines.length; k++) {
      const row = down ? k : lines.length - 1 - k
      const line = lines[row]
      const want = new Map(
        line.map((node) => {
          let [sum, weight] = [0, 0]
          for (const [other, w] of node.near) {
            const step = rowOf.get(other) - row
            // Those of the row that was just put in order say most.
            const say = w * (step === 0 ? 0.5 : (down ? step < 0 : step > 0) ? 2 : 0.4)
            sum += place.get(other) * say
            weight += say
          }
          return [node, weight ? sum / weight : place.get(node)]
        }),
      )
      line.sort((a, b) => want.get(a) - want.get(b) || (a.id < b.id ? -1 : 1))
      line.forEach((node, i) => place.set(node, line.length > 1 ? i / (line.length - 1) : 0.5))
    }
    const sum = crossings()
    if (sum < best.sum) best = { sum, lines: lines.map((line) => [...line]) }
    if (sum === 0) break
  }
  best.lines.forEach((line, row) => lines[row].splice(0, line.length, ...line))
}

// ---- where in its row each stands: near the middle of what it is joined with

const gap = (a, b) => (a.item && b.item ? GAP.x : a.item || b.item ? GAP.x * 0.62 : GAP.thin)
const apart = (a, b, spread) => (a.width + b.width) / 2 + gap(a, b) * spread

// How high a row is, and how much room is over it: more where many roads run to it.
const highOf = (line) => Math.max(20, ...line.filter((node) => node.item).map((node) => node.item.height))
const overOf = (lines, row, air) => (row ? air * (GAP.y + Math.min(46, sum(lines[row - 1].map((node) => node.near.length)) * 1.3)) : 0)

// roomier is how much wider the gaps may be: a picture that is high for its place leaves room at its sides, and roads
// are told apart more easily where the parts stand further from each other.
function roomier(lines, aspect, air) {
  const high = sum(lines.map((line, row) => highOf(line) + overOf(lines, row, air)))
  const wanted = high * aspect * 0.95
  let spread = MOST_SPREAD.x
  for (const line of lines) {
    const cards = line.reduce((sum, node) => sum + node.width, 0)
    const gaps = line.reduce((sum, node, i) => sum + (i ? gap(line[i - 1], node) : 0), 0)
    if (gaps) spread = Math.min(spread, (wanted - cards) / gaps)
  }
  return spread > 1 ? { spread, wide: wanted } : { spread: 1, wide: 0 }
}

// settle finds the places nearest to those wanted that keep the order and the gaps: neighbours that want to pass each
// other move as one.
function settle(line, want, weight, spread) {
  const offset = [0]
  for (let i = 1; i < line.length; i++) offset.push(offset[i - 1] + apart(line[i - 1], line[i], spread))
  const groups = []
  line.forEach((node, i) => {
    groups.push({ sum: (want[i] - offset[i]) * weight[i], weight: weight[i], count: 1 })
    while (groups.length > 1) {
      const [a, b] = groups.slice(-2)
      if (a.sum / a.weight <= b.sum / b.weight) break
      groups.splice(-2, 2, { sum: a.sum + b.sum, weight: a.weight + b.weight, count: a.count + b.count })
    }
  })
  let i = 0
  for (const group of groups) for (let n = 0; n < group.count; n++, i++) line[i].x = group.sum / group.weight + offset[i]
}

function across(lines, room, spread) {
  for (const line of lines) {
    let x = 0
    line.forEach((node, i) => {
      x += i ? apart(line[i - 1], node, spread) : node.width / 2
      node.x = x
    })
    const long = x + (line[line.length - 1]?.width ?? 0) / 2
    for (const node of line) node.x += (room - long) / 2
  }
  for (let turn = 0; turn < 24; turn++) {
    const down = turn % 2 === 0
    for (let k = 0; k < lines.length; k++) {
      const line = lines[down ? k : lines.length - 1 - k]
      if (!line.length) continue
      const want = line.map((node) => {
        let [sum, weight] = [0, 0]
        for (const [other, w] of node.near) {
          sum += other.x * w
          weight += w
        }
        // A little pull to the middle keeps the whole together.
        return weight ? (sum + room * 0.5 * 0.35) / (weight + 0.35) : room / 2
      })
      settle(line, want, line.map((node) => (node.item ? 1 : 2.2)), spread)
    }
  }
}

// ---- the picture

function finish({ lines, own, alone, room, aspect, air, bands }) {
  const boxes = new Map()
  const rows = []
  let y = 0
  const nodes = lines.flat()
  const left = nodes.length ? Math.min(...nodes.map((node) => node.x - node.width / 2)) : 0
  const heights = lines.map(highOf)
  const over = lines.map((_, row) => overOf(lines, row, air))
  // A picture that is wide for its place has the rest of its height for the roads.
  const long = nodes.length ? Math.max(...nodes.map((node) => node.x + node.width / 2)) - left : 0
  const free = alone.length ? 0 : (long / aspect - sum(heights)) / sum(over)
  const spread = Math.min(MOST_SPREAD.y, Math.max(1, free || 1))
  lines.forEach((line, row) => {
    const height = heights[row]
    y += over[row] * spread
    rows.push({ y, height, band: bands ? bands[row] : null })
    for (const node of line) {
      node.x -= left
      node.row = row
      if (node.item) boxes.set(node.id, { x: node.x - node.item.width / 2, y: y + (height - node.item.height) / 2, width: node.item.width, height: node.item.height, row })
    }
    y += height
  })
  let width = Math.max(1, long)

  // Those that nothing joins stand under the rest, in rows as wide as it.
  if (alone.length) {
    const line = [...alone].sort((a, b) => b.height - a.height || b.width - a.width || (a.id < b.id ? -1 : 1))
    const most = lines.length ? Math.max(width, Math.min(room, widthOf(line)), ...line.map((item) => item.width)) : fitting(line, aspect)
    if (lines.length) y += GAP.y * air
    for (const row of filled(line, most)) {
      const height = heightOf(row)
      let x = lines.length ? (most - widthOf(row)) / 2 : 0
      for (const item of row) {
        boxes.set(item.id, { x, y: y + (height - item.height) / 2, width: item.width, height: item.height, row: rows.length, alone: true })
        x += item.width + GAP.x
      }
      width = Math.max(width, x - GAP.x)
      rows.push({ y, height, band: null })
      y += height + GAP.x
    }
    y -= GAP.x
  }
  return { width, height: Math.max(1, y), boxes, rows, roads: routes({ lines, own, rows, boxes }) }
}

// filled puts parts one after the other into rows of a width.
function filled(line, most) {
  const rows = []
  let row = null
  for (const item of line) {
    if (!row || widthOf([...row, item]) > most) rows.push((row = []))
    row.push(item)
  }
  return rows
}

// fitting is the width at which rows of parts fill a place best: with so many beside each other as take its shape.
function fitting(line, aspect) {
  let best = { off: Infinity, most: 0 }
  for (let n = 1; n <= Math.min(line.length, 60); n++) {
    const most = widthOf(line.slice(0, n))
    const rows = filled(line, most)
    const shape = Math.max(...rows.map(widthOf)) / (sum(rows.map(heightOf)) + GAP.x * (rows.length - 1))
    const off = Math.abs(Math.log(shape / aspect))
    if (off < best.off) best = { off, most }
  }
  return best.most
}

// routes leads each road from its part to the next: {points: [[x, y]], up, side}. Down it leaves at the bottom and
// comes in at the top; one that leads back up does the opposite; two of one row are joined at their sides, or under it.
function routes({ lines, own, rows, boxes }) {
  const out = new Map()
  const bottom = new Map() // part to the roads that leave at its bottom, and so on
  const top = new Map()
  const ends = (map, id, road, x) => map.get(id)?.push({ road, x }) ?? map.set(id, [{ road, x }])
  for (const road of own) {
    const way = lines.ways.get(road.id)
    const [a, b] = [way[0], way[way.length - 1]]
    if (a.row === b.row) continue
    ends(a.row < b.row ? bottom : top, a.id, road.id, way[1].x)
  }
  // The places where a part's roads leave, in the order of where they go, so that they do not cross at once. All that
  // take the same way leave as one.
  const leave = new Map()
  for (const map of [bottom, top]) {
    for (const [id, list] of map) {
      const box = boxes.get(id)
      const xs = [...new Set(list.map((one) => Math.round(one.x)))].sort((a, b) => a - b)
      const room = Math.min(box.width * 0.66, xs.length * 22)
      for (const { road, x } of list) leave.set(road, box.x + box.width / 2 + (xs.length > 1 ? (xs.indexOf(Math.round(x)) / (xs.length - 1) - 0.5) * room : 0))
    }
  }
  for (const road of own) {
    const way = lines.ways.get(road.id)
    const [a, b] = [boxes.get(road.from), boxes.get(road.to)]
    const [one, two] = [way[0], way[way.length - 1]]
    if (one.row === two.row) {
      const line = lines[one.row]
      const [i, j] = [line.indexOf(one), line.indexOf(two)].sort((x, y) => x - y)
      out.set(road.id, beside(a, b, line.slice(i + 1, j).some((node) => node.item) ? j - i : 0))
      continue
    }
    const up = one.row > two.row
    const points = [[leave.get(road.id), up ? a.y : a.y + a.height]]
    for (const node of way.slice(1, -1)) {
      const { y, height } = rows[node.row]
      points.push(up ? [node.x, y + height] : [node.x, y], up ? [node.x, y] : [node.x, y + height])
    }
    points.push([b.x + b.width / 2 + (up ? b.width * 0.12 : 0), up ? b.y + b.height : b.y])
    out.set(road.id, { points, up })
  }
  return out
}

// beside joins two parts of one row: at their sides, or under those that stand between them, the further down the more
// there are.
function beside(a, b, between) {
  const right = a.x < b.x
  if (!between) return { points: [[right ? a.x + a.width : a.x, a.y + a.height / 2], [right ? b.x : b.x + b.width, b.y + b.height / 2]], side: true, up: false }
  const low = Math.max(a.y + a.height, b.y + b.height) + Math.min(22 + between * 4, 38)
  const [from, to] = [a.x + a.width * (right ? 0.62 : 0.38), b.x + b.width * (right ? 0.38 : 0.62)]
  return { points: [[from, a.y + a.height], [from, low], [to, low], [to, b.y + b.height]], under: true, up: false }
}

// through leads a road past the rows between its two ends where there is room, and nothing moves for it.
const CLEAR = 9 // of a part it passes
function through({ from, to }, { boxes, rows }) {
  const [a, b] = [boxes.get(from), boxes.get(to)]
  const middle = ({ x, width }) => x + width / 2
  const line = (row) => [...boxes.values()].filter((box) => box.row === row).sort((one, two) => one.x - two.x)
  if (a.row === b.row) {
    const [left, right] = [Math.min(a.x, b.x), Math.max(a.x, b.x)]
    const between = line(a.row).filter(({ x }) => x > left && x < right).length
    return beside(a, b, between && between + 1)
  }
  const up = a.row > b.row
  const step = up ? -1 : 1
  const end = middle(b) + (up ? b.width * 0.12 : 0)
  const points = []
  let x = middle(a)
  for (let row = a.row + step; row !== b.row; row += step) {
    const want = x + (end - x) / (Math.abs(b.row - row) + 1)
    const own = line(row)
    const gaps = [...own, null].map((box, i) => [i ? own[i - 1].x + own[i - 1].width + CLEAR : -Infinity, box ? box.x - CLEAR : Infinity])
    const near = gaps.map(([low, high]) => (low > high ? (low + high) / 2 : Math.min(high, Math.max(low, want))))
    x = near.reduce((best, one) => (Math.abs(one - want) < Math.abs(best - want) ? one : best))
    const { y, height } = rows[row]
    points.push(up ? [x, y + height] : [x, y], up ? [x, y] : [x, y + height])
  }
  const lean = Math.max(-0.33, Math.min(0.33, ((points[0]?.[0] ?? end) - middle(a)) / 600)) * a.width
  return { points: [[middle(a) + lean, up ? a.y : a.y + a.height], ...points, [end, up ? b.y + b.height : b.y]], up }
}
