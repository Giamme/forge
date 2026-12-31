// loops.js: cuts long narrow faces square before a brush makes the mesh finer about it. The round edge of a box is a few strips, each
// as long as the box and a hair wide. Cut in triangles where a brush needs them, some strip has more of them than the one beside it,
// and the light, which goes by the faces about each point, is another one from place to place. Here a cut goes straight across all the
// strips that lie side by side, so that they stay faces of four corners, and alike on both sides of each line between them.
//
//   looped(work, seeds, want)       halves the long faces about some points for as long as they are longer than want(a, b, far) says, and
//                                   gives the points that it has touched. work is a Work of fit.js
const LONG = 4 / 3 // of the length that is wanted: a side longer than that is cut,
const FAR = 0.5 // and those of the strips beside it too, down to so much of it
const SLIM = 1.5 // times as long as it is wide: a face that is a strip
const ROUND = 0.035 // the sine of how far an edge leaves the surface at its ends where that is round along it
const PASSES = 24

export function looped(work, seeds, want) {
  const { on } = work
  const all = new Set()
  let list = seeds.filter((i) => !on.gone[i])
  for (let pass = 0; pass < PASSES; pass++) {
    const long = work.edges(list, (a, b, far) => {
      if (acrossFrom(on, a, b, far) < 0 && acrossFrom(on, b, a, far) < 0) return 0
      const to = want(a, b, far)
      return to > 0 && far > to * LONG ? far : 0
    })
    if (!long.length) break
    list = halved(work, besides(on, long, want))
    for (const i of list) all.add(i)
  }
  return all
}

const lengthOf = ({ points: p }, a, b) => Math.sqrt((p[a * 3] - p[b * 3]) ** 2 + (p[a * 3 + 1] - p[b * 3 + 1]) ** 2 + (p[a * 3 + 2] - p[b * 3 + 2]) ** 2)
const keyOf = (a, b) => (a < b ? a * 0x4000000 + b : b * 0x4000000 + a)

// acrossFrom is the corner where the other long side of a strip begins, whose one goes from a to b, or -1 where no strip lies there.
function acrossFrom(on, a, b, far) {
  const c = on.edgeAt(a, b)
  if (c < 0 || on.sides[on.owner[c]] !== 4) return -1
  const [r, s] = [on.after(on.after(c)), on.before(c)]
  const wide = Math.max(lengthOf(on, b, on.corners[r]), lengthOf(on, a, on.corners[s]))
  return Math.min(far, lengthOf(on, on.corners[r], on.corners[s])) > SLIM * wide ? r : -1
}

// besides are some long sides with all that lie across from them, from strip to strip, for as long as those are long too: whichever it
// begins with, they are the same ones.
function besides(on, long, want) {
  const out = new Map(long.map(({ a, b }) => [keyOf(a, b), [a, b]]))
  // Those that are added while it goes on come up as well.
  for (const [a, b] of out.values()) {
    for (const [p, q] of [[a, b], [b, a]]) {
      const c = acrossFrom(on, p, q, lengthOf(on, p, q))
      if (c < 0) continue
      const [r, s] = [on.corners[c], on.corners[on.after(c)]]
      const far = lengthOf(on, r, s)
      if (!out.has(keyOf(r, s)) && far > want(r, s, far) * LONG * FAR) out.set(keyOf(r, s), [r, s])
    }
  }
  return out
}

// halved cuts some edges in halves, and the strips between two of them with them. Any other face at one gets a corner more.
function halved(work, edges) {
  const { on } = work
  const middles = new Map()
  const faces = new Set()
  for (const [key, [a, b]] of edges) {
    const sides = [on.edgeAt(a, b), on.edgeAt(b, a)]
    const m = on.addPoint(a, b, 0.5)
    on.rim[m] = sides.some((c) => c < 0) ? 1 : 0
    if (isRound(on, a, b)) work.curve(m, a, b, sides)
    work.place(m)
    middles.set(key, m)
    for (const c of sides) if (c >= 0) faces.add(on.owner[c])
  }
  if (work.axes.length) for (const [a, b] of edges.values()) work.pair(work.images(a, b).map((one) => (one ? (middles.get(keyOf(...one)) ?? -1) : -1)))
  const touched = new Set(middles.values())
  for (const f of faces) {
    const own = on.listOf(f)
    const points = own.map((c) => on.corners[c])
    const cuts = points.map((i, n) => middles.get(keyOf(i, points[(n + 1) % points.length])) ?? -1)
    const uvs = on.uvs && own.map(on.uvAt)
    const between = (n) => uvs && [0, 1].map((k) => (uvs[n][k] + uvs[(n + 1) % own.length][k]) / 2)
    for (const i of points) touched.add(i)
    on.dropFace(f)
    const first = own.length === 4 && cuts.filter((m) => m >= 0).length === 2 ? cuts.findIndex((m, n) => m >= 0 && cuts[(n + 2) % 4] >= 0) : -1
    if (first >= 0) {
      const [p, q, r, s] = [0, 1, 2, 3].map((n) => (first + n) % 4)
      const [low, high] = [between(p), between(r)]
      on.addFace([points[p], cuts[p], cuts[r], points[s]], uvs && [uvs[p], low, high, uvs[s]], f)
      on.addFace([cuts[p], points[q], points[r], cuts[r]], uvs && [low, uvs[q], uvs[r], high], f)
      continue
    }
    const more = points.flatMap((i, n) => (cuts[n] < 0 ? [[i, uvs?.[n]]] : [[i, uvs?.[n]], [cuts[n], between(n)]]))
    on.addFace(more.map(([i]) => i), uvs && more.map(([, uv]) => uv), f)
  }
  return [...touched]
}

// isRound says whether the surface is round along an edge. One that is as good as straight stays so to the last bit: the face beside it
// may have many corners on that side, and would be cut in splinters else.
function isRound({ points: p, normals: n }, a, b) {
  let [one, two, far] = [0, 0, 0]
  for (let k = 0; k < 3; k++) {
    const along = p[b * 3 + k] - p[a * 3 + k]
    one += along * n[a * 3 + k]
    two += along * n[b * 3 + k]
    far += along * along
  }
  return Math.max(Math.abs(one), Math.abs(two)) > Math.sqrt(far) * ROUND
}
