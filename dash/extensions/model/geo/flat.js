// flat.js: a flat shape with its holes, cut in triangles: what closes the ends of a body that an outline is drawn to.
import earcut from '../vendor/earcut.js'
import { signed } from './path.js'

const evenly = (n) => Array.from({ length: n }, (_, i) => i)

// capOf cuts a flat shape with its holes in triangles that look to the front.
export function capOf(loops) {
  const holes = []
  let count = 0
  for (const loop of loops) {
    if (count) holes.push(count)
    count += loop.length
  }
  const flat = loops.flat()
  const out = earcut(flat.flatMap(([x, y]) => [x, y]), holes)
  // All of them go round the same way. One that is flat does not say which: the others say it.
  const threes = evenly(out.length / 3).map((i) => out.slice(i * 3, i * 3 + 3))
  const front = threes.reduce((sum, three) => sum + signed(three.map((i) => flat[i])), 0) > 0
  return mended(threes.map(([a, b, c]) => (front ? [a, b, c] : [a, c, b])), flat, loops)
}

// mended puts points back that the cutting left out of an edge because they stand in a straight line with its ends: the
// sides, and the triangle at the other side of that edge, meet it there, or the shape would not be closed.
function mended(faces, flat, loops) {
  const key = (a, b) => a * flat.length + b
  const rim = new Set()
  let from = 0
  for (const loop of loops) {
    loop.forEach((_, i) => rim.add(key(from + i, from + ((i + 1) % loop.length))))
    from += loop.length
  }
  // on are the points between two others, in the order in which a line from one to the other meets them.
  const on = (a, b) => {
    const [p, q] = [flat[a], flat[b]]
    const way = [q[0] - p[0], q[1] - p[1]]
    const long = way[0] ** 2 + way[1] ** 2
    const at = (m) => ((m[0] - p[0]) * way[0] + (m[1] - p[1]) * way[1]) / long
    const lies = (m) => at(m) > 1e-9 && at(m) < 1 - 1e-9 && Math.abs(way[0] * (m[1] - p[1]) - way[1] * (m[0] - p[0])) < long * 1e-9
    return evenly(flat.length).filter((i) => i !== a && i !== b && lies(flat[i])).sort((i, j) => at(flat[i]) - at(flat[j]))
  }
  let all = faces
  for (let round = 0; round < 8; round++) {
    const edges = new Set(all.flatMap(([a, b, c]) => [key(a, b), key(b, c), key(c, a)]))
    const next = all.flatMap((face) => {
      for (const k of [0, 1, 2]) {
        const [a, b, c] = [face[k], face[(k + 1) % 3], face[(k + 2) % 3]]
        const between = rim.has(key(a, b)) || edges.has(key(b, a)) ? [] : on(a, b)
        if (between.length) return [a, ...between].map((stop, i) => [stop, between[i] ?? b, c])
      }
      return [face]
    })
    if (next.length === all.length) break
    all = next
  }
  return all
}
