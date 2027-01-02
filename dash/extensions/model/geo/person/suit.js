// suit.js: what a whole figure wears: a plain suit from its neck to the middle of its upper arms and of its thighs, drawn over its body as
// cloth is, over the hollows and not into them. It is a mannequin to dress further, to sculpt on, or to pose.

const DM = 1e-3
const THICK = 0.0032 // metres that it stands off the skin, of a person as tall as most are
const ROUNDS = 12 // times that what lies under it is smoothed
const NEAR = 0.5 // of an edge: a point that is no further from the hem goes to it

const clamp = (n, low, high) => Math.min(Math.max(n, low), high)

// The limbs by their bones: a suit ends so far along each, and has says whether a point of the plain body may be of it.
const LIMBS = [
  { from: 'l-shoulder', to: 'l-elbow', far: 0.44, has: (side, y) => side > 1.5 && (y > 3.8 || side > 2.3) },
  { from: 'l-upper-leg', to: 'l-knee', far: 0.4, has: (side, y) => y < 0.9 && side < 3 },
]
// Places over which cloth goes as a skin over a drum: [x, y, z], how far it is as round as what lies round it, and where that begins.
const DRUMS = [
  { at: [0.8, 3.79, 1.58], flat: 0.24, far: 0.5 },
  { at: [-0.8, 3.79, 1.58], flat: 0.24, far: 0.5 },
  { at: [0, 1.95, 1.4], flat: 0.16, far: 0.4 },
]

// wornAt says of a point of the plain body, [x, y, z] in tenths of a metre, how far inside the suit it is: below 0 it is bare.
function wornAt(of, [x, y, z]) {
  const side = Math.abs(x)
  let inside = 5.52 - 0.3 * (z - 0.05) - y + Math.max(side - 0.55, 0) * 0.9 // the collar
  for (const { from, to, far, has } of LIMBS) {
    if (!has(side, y)) continue
    const [a, b] = [of.bones[from], of.bones[to]]
    const way = b.map((n, k) => n - a[k])
    const long = Math.hypot(...way)
    inside = Math.min(inside, far * long - way.reduce((sum, n, k) => sum + (n / long) * ([side, y, z][k] - a[k]), 0))
  }
  return inside
}

// suited smooths a cut body where the suit will be, and gives its points how far inside of it they are, as the mark suit: cut is that of
// trimmed (finer.js), and regions what regionsOf found (places.js).
export function suited(of, cut, regions) {
  const { points, starts, corners } = cut
  const many = points.length / 3
  const inside = new Float64Array(many)
  const drums = DRUMS.map(() => [])
  for (const [i, at] of cut.index) {
    const k = i < of.half ? i : i - of.over
    const p = [0, 1, 2].map((j) => of.points[k * 3 + j] * DM)
    inside[at] = clamp(wornAt(of, p), -1, 1)
    if (i >= of.half) p[0] = -p[0]
    DRUMS.forEach((one, n) => {
      const far = Math.hypot(...p.map((v, j) => v - one.at[j]))
      if (far < one.far) drums[n].push([at, far])
    })
  }
  for (let round = 0; round < ROUNDS * 2; round++) {
    const [sum, count] = [new Float64Array(many * 3), new Uint16Array(many)]
    for (let f = 0; f + 1 < starts.length; f++) {
      for (let i = starts[f]; i < starts[f + 1]; i++) {
        const [a, b] = [corners[i], corners[i + 1 === starts[f + 1] ? starts[f] : i + 1]]
        for (let k = 0; k < 3; k++) sum[a * 3 + k] += points[b * 3 + k]
        count[a]++
      }
    }
    const by = round % 2 ? -0.52 : 0.5
    for (let i = 0; i < many; i++) if (inside[i] > 0.25) for (let k = 0; k < 3; k++) points[i * 3 + k] += (sum[i * 3 + k] / count[i] - points[i * 3 + k]) * by
  }
  DRUMS.forEach((one, n) => over(points, drums[n], one))
  return { marks: { ...regions.marks, suit: inside }, tags: regions.tags }
}

// over lays the points of a drum, [point, how far from its middle], on the rounded surface that those near its rim lie on.
function over(points, list, { flat, far }) {
  const rim = list.filter(([, d]) => d >= flat)
  if (rim.length < 12) return
  const middle = [0, 1, 2].map((k) => list.reduce((sum, [i]) => sum + points[i * 3 + k], 0) / list.length)
  // z as it follows from x and y: six numbers, by least squares.
  const sayOf = (i) => { const [x, y] = [0, 1].map((k) => (points[i * 3 + k] - middle[k]) * 50); return [1, x, y, x * x, x * y, y * y] } // prettier-ignore
  const rows = Array.from({ length: 6 }, () => new Float64Array(7))
  for (const [i] of rim) {
    const say = sayOf(i)
    for (let a = 0; a < 6; a++) {
      for (let b = 0; b < 6; b++) rows[a][b] += say[a] * say[b]
      rows[a][6] += say[a] * (points[i * 3 + 2] - middle[2])
    }
  }
  for (let a = 0; a < 6; a++) {
    const best = rows.slice(a).reduce((most, row, n) => (Math.abs(row[a]) > Math.abs(rows[most][a]) ? n + a : most), a)
    ;[rows[a], rows[best]] = [rows[best], rows[a]]
    if (Math.abs(rows[a][a]) < 1e-12) return
    for (let b = 0; b < 6; b++) if (b !== a) for (let k = 6; k >= a; k--) rows[b][k] -= (rows[a][k] * rows[b][a]) / rows[a][a]
  }
  for (const [i, d] of list) {
    const t = clamp((far - d) / (far - flat), 0, 1)
    const z = sayOf(i).reduce((sum, n, a) => sum + (n * rows[a][6]) / rows[a][a], middle[2])
    points[i * 3 + 2] += (z - points[i * 3 + 2]) * t * t * (3 - 2 * t)
  }
}

// drawn has the cloth stand off the skin, with a hem: fine is the body once it is fine (finer.js). It answers how far inside each point is.
export function drawn(fine, scale) {
  const { values, wide, many, starts, corners } = fine
  const at = 3 + fine.names.indexOf('suit')
  const inside = Float64Array.from({ length: many }, (_, i) => values[i * wide + at])
  // The points next to the hem go to it, so that it is a line and no stair.
  const to = new Int32Array(many).fill(-1)
  const part = new Float64Array(many).fill(NEAR)
  for (let f = 0; f + 1 < starts.length; f++) {
    for (let i = starts[f]; i < starts[f + 1]; i++) {
      const [a, b] = [corners[i], corners[i + 1 === starts[f + 1] ? starts[f] : i + 1]]
      if (inside[a] > 0 === inside[b] > 0) continue
      const t = inside[a] / (inside[a] - inside[b])
      if (t <= part[a]) ((part[a] = t), (to[a] = b))
      if (1 - t < part[b]) ((part[b] = 1 - t), (to[b] = a))
    }
  }
  const goes = []
  for (let i = 0; i < many; i++) if (to[i] >= 0) for (let k = 0; k < 3; k++) goes.push([i * wide + k, (values[to[i] * wide + k] - values[i * wide + k]) * part[i]])
  for (const [n, by] of goes) values[n] += by
  for (let i = 0; i < many; i++) if (to[i] >= 0) inside[i] = 0
  const normals = fine.normals()
  for (let i = 0; i < many; i++) {
    const t = clamp(inside[i] / 0.07, 0, 1)
    values[i * wide + at] = t
    if (t) for (let k = 0; k < 3; k++) values[i * wide + k] += normals[i * 3 + k] * THICK * scale * Math.sqrt(1 - (1 - t) ** 2)
  }
  return inside
}

// hemmed gives the faces within the suit its tag. One that the hem goes through from corner to corner becomes two.
export function hemmed(body, inside) {
  const [faces, tags, uvs] = [[], [], []]
  const put = (face, f, pick) => {
    faces.push(face)
    tags.push(face.reduce((sum, i) => sum + inside[i], 0) > 0 ? ['suit', ...(body.tags[f] ?? [])] : body.tags[f])
    uvs.push(pick(body.uvs[f]))
  }
  body.faces.forEach((face, f) => {
    const signs = face.map((i) => Math.sign(inside[i]))
    const from = signs.findIndex((one, k) => face.length === 4 && one === 0 && signs[(k + 2) & 3] === 0 && signs[(k + 1) & 3] * signs[(k + 3) & 3] < 0)
    if (from < 0) return put(face, f, (own) => own)
    for (const turn of [0, 2]) {
      const own = [0, 1, 2].map((k) => (from + turn + k) & 3)
      put(own.map((k) => face[k]), f, (list) => own.flatMap((k) => [list[k * 2], list[k * 2 + 1]])) // prettier-ignore
    }
  })
  return { ...body, faces, tags, uvs }
}
