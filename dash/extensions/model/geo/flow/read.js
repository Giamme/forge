// read.js: reads the mesh off a grid that lies on a surface (grid.js). Every point of the surface belongs to the crossing of
// the grid that is nearest to it. All that belong to one are drawn together to a single point, edge after edge, and never so
// that the surface would grow together with itself or fall apart: so the mesh hangs together as the surface does, whatever
// the grid is like. Of the triangles that are left two make a face with four corners each: what parts them goes from one
// crossing to the one across the square.
import { back, faceOf, next, turned } from './triangles.js'

const FINE = 0.5 // squares: how long an edge of the surface may be in the grid

// readOff gives { points, faces, lines, on }: the mesh that a grid makes, faces of four corners and a few of three; lines are
// its edges that lie on a line, [a, b, which], and on[i] the number of the line that a point lies on.
export function readOff(on) {
  finer(on)
  const { place, isThere } = belonging(on)
  drawnTogether(on, place)
  return facesOf(on, place, isThere)
}

// finer cuts the edges of the surface until each is short against a square of the grid.
function finer(on) {
  const far = (e) => Math.max(Math.abs(on.on[e * 2] - on.on[next(e) * 2]), Math.abs(on.on[e * 2 + 1] - on.on[next(e) * 2 + 1]))
  for (let pass = 0; pass < 12; pass++) {
    const list = []
    for (let e = 0; e < on.faces * 3; e++) {
      if (on.across[e] > e) continue
      const much = far(e)
      if (much > FINE) list.push([much, e])
    }
    if (!list.length) return
    list.sort((a, b) => b[0] - a[0] || a[1] - b[1])
    for (const [much, e] of list) if (Math.abs(far(e) - much) < 1e-9) on.split(e)
  }
}

// belonging finds the crossing that each corner belongs to, as two whole numbers in its own triangle, and where on the surface
// those crossings are: isThere has the place of one by a point that belongs to it.
function belonging(on) {
  const { count, corners, across } = on
  const place = new Int32Array(on.corners.length * 2)
  // spread tells all corners at a point what one of them belongs to.
  const spread = (from, u, v) => {
    const i = corners[from]
    const many = on.spokes(i)
    const at = on.round.indexOf(from)
    place[from * 2] = u
    place[from * 2 + 1] = v
    let [x, y] = [u, v]
    for (let k = at; k < many - 1 || (k < at + many - 1 && !on.isRim(i)); k++) {
      const over = back(on.round[k % many])
      ;[x, y] = turned(on.turn[over], x, y)
      x += on.shift[over * 2]
      y += on.shift[over * 2 + 1]
      const e = on.round[(k + 1) % many]
      place[e * 2] = x
      place[e * 2 + 1] = y
    }
    ;[x, y] = [u, v]
    if (on.isRim(i)) for (let k = at; k > 0; k--) {
      const over = across[back(on.round[k - 1])]
      ;[x, y] = turned(on.turn[over], x, y)
      x += on.shift[over * 2]
      y += on.shift[over * 2 + 1]
      const e = on.round[k - 1]
      place[e * 2] = x
      place[e * 2 + 1] = y
    }
  }
  for (let i = 0; i < count; i++) if (on.at[i] >= 0) spread(on.at[i], Math.round(on.on[on.at[i] * 2]), Math.round(on.on[on.at[i] * 2 + 1]))
  // Those that hang together and belong to one crossing are a part. One that does not have it within goes to its neighbours.
  const same = (e) => place[e * 2] === place[next(e) * 2] && place[e * 2 + 1] === place[next(e) * 2 + 1]
  for (let round = 0; ; round++) {
    const part = new Int32Array(count).fill(-1)
    let parts = 0
    for (let i = 0; i < count; i++) {
      if (on.at[i] < 0 || part[i] >= 0) continue
      const list = [i]
      part[i] = parts
      for (const j of list) {
        const look = (e, k) => {
          if (!same(e) || part[k] >= 0) return
          part[k] = parts
          list.push(k)
        }
        const many = on.spokes(j)
        for (let k = 0; k < many; k++) look(on.round[k], corners[next(on.round[k])])
        if (on.isRim(j)) look(back(on.round[many - 1]), corners[back(on.round[many - 1])])
      }
      parts++
    }
    const isThere = centresOf(on, place, part, parts)
    const lost = []
    for (let i = 0; i < count; i++) if (on.at[i] >= 0 && !isThere[part[i]]) lost.push(i)
    if (!lost.length || round > 8) return { place, isThere: (i) => isThere[part[i]] }
    // From the rim of such a part inwards.
    let moved = 0
    for (let list = lost; list.length; ) {
      const rest = []
      const go = []
      for (const i of list) {
        const votes = new Map()
        for (let k = 0, many = on.spokes(i); k < many; k++) {
          const e = on.round[k]
          for (const c of [next(e), back(e)]) if (isThere[part[corners[c]]]) votes.set(part[corners[c]], [(votes.get(part[corners[c]])?.[0] ?? 0) + 1, e, c])
        }
        if (!votes.size) rest.push(i)
        else go.push([i, [...votes].reduce((a, b) => (b[1][0] > a[1][0] ? b : a))])
      }
      if (!go.length) break
      for (const [i, [own, [, e, c]]] of go) {
        spread(e, place[c * 2], place[c * 2 + 1])
        part[i] = own
        moved++
      }
      list = rest
    }
    if (!moved) return { place, isThere: (i) => isThere[part[i]] }
  }
}

// centresOf finds for each part the place of its crossing on the surface.
function centresOf(on, place, part, parts) {
  const out = Array.from({ length: parts }, () => null)
  const { points: p, corners } = on
  const sure = new Float64Array(parts).fill(-1)
  for (let f = 0; f < on.faces; f++) {
    const o = f * 3
    const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap((k) => [on.on[(o + k) * 2], on.on[(o + k) * 2 + 1]])
    const all = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (!(Math.abs(all) > 1e-14)) continue
    for (let k = 0; k < 3; k++) {
      const own = part[corners[o + k]]
      const [x, y] = [place[(o + k) * 2], place[(o + k) * 2 + 1]]
      const s = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / all // of c
      const t = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / all // of b
      const least = Math.min(s, t, 1 - s - t)
      // One on an edge is within both of its triangles, and one that lies the right way round counts for more.
      if (least < -1e-7 || least + (all > 0 ? 1 : 0) <= sure[own]) continue
      sure[own] = least + (all > 0 ? 1 : 0)
      out[own] = [0, 1, 2].map((d) => p[corners[o] * 3 + d] * (1 - s - t) + p[corners[o + 1] * 3 + d] * t + p[corners[o + 2] * 3 + d] * s)
    }
  }
  return out
}

function drawnTogether(on, place) {
  const { corners, across } = on
  for (let pass = 0; pass < 60; pass++) {
    let many = 0
    for (let e = 0; e < on.faces * 3; e++) {
      if (corners[e] < 0 || across[e] > e) continue
      const n = next(e)
      if (place[e * 2] !== place[n * 2] || place[e * 2 + 1] !== place[n * 2 + 1] || !on.canDraw(e)) continue
      on.draw(e)
      many++
    }
    if (!many) return
  }
}

function facesOf(on, place, isThere) {
  const { corners, across, points: p } = on
  const to = new Int32Array(on.count).fill(-1)
  const points = []
  const faces = []
  const lines = []
  const at = (i) => {
    if (to[i] < 0) {
      to[i] = points.length / 3
      points.push(...(isThere(i) ?? [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]))
    }
    return to[i]
  }
  // An edge that goes across a square, from the one corner to the other.
  const slants = (e) => Math.abs(place[e * 2] - place[next(e) * 2]) === 1 && Math.abs(place[e * 2 + 1] - place[next(e) * 2 + 1]) === 1
  const used = new Uint8Array(on.faces)
  const pair = (e) => {
    const other = across[e]
    faces.push([at(corners[next(e)]), at(corners[back(e)]), at(corners[e]), at(corners[back(other)])])
    used[faceOf(e)] = used[faceOf(other)] = 1
  }
  const canPair = (e) => across[e] >= 0 && !on.line[e] && !used[faceOf(e)] && !used[faceOf(across[e])] && corners[back(e)] !== corners[back(across[e])]
  const isLive = (e) => corners[e] >= 0
  for (let e = 0; e < on.faces * 3; e++) if (isLive(e) && across[e] > e && slants(e) && canPair(e)) pair(e)
  for (let f = 0; f < on.faces; f++) if (isLive(f * 3) && !used[f]) faces.push([at(corners[f * 3]), at(corners[f * 3 + 1]), at(corners[f * 3 + 2])])
  for (let e = 0; e < on.faces * 3; e++) if (isLive(e) && on.line[e] && across[e] < e) lines.push([at(corners[e]), at(corners[next(e)]), on.line[e]])
  return { points, faces, lines }
}
