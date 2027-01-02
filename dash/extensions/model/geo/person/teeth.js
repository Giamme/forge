// teeth.js: two rows of teeth in their gums, and the tongue, as they lie in the mouth of a person.
import { noise } from '../pattern.js'

const clamp = (n, low, high) => Math.min(Math.max(n, low), high)
const soft = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x) } // prettier-ignore
// From the middle to the back: how wide each tooth is, how high, how deep, and how pointed, in parts of the row.
const ABOVE = [[8.6, 10.4, 7, 0.05], [6.7, 9, 6, 0.1], [7.7, 10.2, 8, 0.5], [7, 8.4, 9, 0.25], [6.8, 7.8, 9, 0.2], [10, 7.2, 10.5, 0], [9.4, 6.8, 10.5, 0]] // prettier-ignore
const BELOW = [[5.4, 8.8, 6, 0.05], [5.9, 9, 6.2, 0.08], [6.9, 10.4, 7.6, 0.45], [7, 8.6, 7.8, 0.25], [7.1, 8, 8.4, 0.15], [10.8, 7.4, 10.2, 0], [10.4, 7, 10, 0]] // prettier-ignore

// archOf is the line that a row stands on, from its points: { at(s) for s from 0 in the middle to 1 at the back, long }.
function archOf(points, above) {
  let [wide, front, back, low, high] = [0, -Infinity, Infinity, Infinity, -Infinity]
  for (let i = 0; i < points.length; i += 3) {
    wide = Math.max(wide, Math.abs(points[i]))
    front = Math.max(front, points[i + 2])
    back = Math.min(back, points[i + 2])
    low = Math.min(low, points[i + 1])
    high = Math.max(high, points[i + 1])
  }
  // How much the row rises from the front to the back: of those far back against those before.
  const mean = (test) => { let [sum, n] = [0, 0]; for (let i = 0; i < points.length; i += 3) if (test(points[i + 2])) { sum += points[i + 1]; n++ } return n ? sum / n : 0 } // prettier-ignore
  const rises = mean((z) => z < back + (front - back) * 0.3) - mean((z) => z > back + (front - back) * 0.7)
  const line = []
  let long = 0
  for (let i = 0; i <= 80; i++) {
    const a = (i / 80) * Math.PI * 0.5
    // A row is round before and straight behind.
    const p = [wide * 0.93 * Math.sin(a) ** 0.95, back + (front - back) * 0.985 * Math.max(Math.cos(a), 0) ** 0.72]
    if (line.length) long += Math.hypot(p[0] - line.at(-1)[0], p[1] - line.at(-1)[1])
    line.push([...p, long])
  }
  const edge = above ? low : high - Math.max(rises, 0)
  const gum = above ? low + (high - low) * 0.42 : low + (high - Math.max(rises, 0) - low) * 0.45
  return {
    long, front, back, wide, edge, gum,
    at(far, side) {
      const i = clamp(line.findIndex((p) => p[2] >= far), 1, 80)
      const [a, b] = [line[i - 1], line[i]]
      const t = clamp((far - a[2]) / (b[2] - a[2] || 1), 0, 1)
      const way = [(b[0] - a[0]) * side, b[1] - a[1]]
      const size = Math.hypot(...way) || 1
      const s = far / long
      return { x: (a[0] + (b[0] - a[0]) * t) * side, z: a[1] + (b[1] - a[1]) * t, along: [way[0] / size, way[1] / size], lift: rises * s * s }
    },
  }
}

// ROOTS is the mark of where a tooth comes out of its gum, on both of them.
export const ROOTS = 'roots'

// teethOf are the teeth, gums and tongue of a person: said has upper, lower and tongue, the points of the free body's own.
export function teethOf({ pointed, gaps, uneven, missing, tongue: has, seed, detail }, said, tongue) {
  const out = { points: [], faces: [], uvs: null, crease: 60, tags: [], marks: { [ROOTS]: [] }, colours: [] }
  const front = Math.max(...[said.upper, said.lower].map((row) => { let most = -Infinity; for (let i = 2; i < row.length; i += 3) most = Math.max(most, row[i]); return most })) // prettier-ignore
  let wide = 0
  for (let i = 0; i < said.upper.length; i += 3) wide = Math.max(wide, Math.abs(said.upper[i]))
  // Little light comes into a mouth: it is darker the further in, at the foot of a tooth, and where the gums go down behind the lips.
  const lit = (x, z) => 1 - 0.8 * soft((front - z + Math.abs(x) * 0.25) / (wide * 1.5))
  const chance = (n) => { const x = Math.sin(n * 91.7 + seed * 53.3) * 43758.5453; return x - Math.floor(x) } // prettier-ignore
  const [rows, round] = [[5, 8], [7, 14], [10, 22], [14, 32]][detail] // prettier-ignore
  // roots is how near a place is to where a tooth comes out of its gum, on both of them.
  const add = (points, faces, tag, shade = null, roots = null) => {
    const from = out.points.length / 3
    for (const n of points) out.points.push(n)
    for (let i = 0; i < points.length / 3; i++) out.marks[ROOTS].push(roots ? roots[i] : 0)
    for (let i = 0; i < points.length; i += 3) {
      const light = lit(points[i], points[i + 2]) * (shade ? shade[i / 3] : 1)
      // What is dark in there is redder, as what comes back does so from flesh.
      out.colours.push(light ** 0.8, light, light ** 1.05)
    }
    for (const face of faces) {
      out.faces.push(face.map((i) => i + from))
      out.tags.push([tag])
    }
  }
  for (const above of [true, false]) {
    const arch = archOf(above ? said.upper : said.lower, above)
    const table = above ? ABOVE : BELOW
    const sum = table.reduce((all, [wide]) => all + wide, 0)
    const scale = arch.long / sum
    const down = above ? -1 : 1 // the way that a tooth grows
    const high = Math.abs(arch.edge - arch.gum)
    for (const side of [1, -1]) {
      let far = 0
      table.forEach(([wide, tall, deep, point], n) => {
        const id = n * 4 + (side > 0 ? 1 : 0) + (above ? 2 : 0) + 1
        const own = wide * scale
        const mid = far + own / 2
        far += own
        if (chance(id + 0.3) < missing) return
        const { x, z, along, lift } = arch.at(mid, side)
        const sharp = clamp(point * (1 + pointed) + pointed * (0.75 + 0.25 * chance(id)), 0, 1)
        const [w, d, h] = [own * (1 - gaps * 0.45) * 0.52, deep * scale * 0.42, high * (tall / 10.4) * (1 + 0.12 * (chance(id + 0.7) - 0.5) * 4 * uneven + 0.35 * pointed * point)]
        // Pointed ones are as unlike one another as those of a beast: some are half as long, and each is bent its own way.
        const tusk = h * (1 + sharp * (0.15 + 0.35 * uneven) * (chance(id + 0.5) * 2 - 1.15))
        const [back, aside] = [sharp * (0.1 + 0.16 * chance(id + 0.6)), sharp * uneven * 0.5 * (chance(id + 0.8) - 0.5)]
        const [tilt, turn] = [(chance(id + 0.1) - 0.5) * 0.55 * uneven, (chance(id + 0.2) - 0.5) * 0.9 * uneven]
        const axis = [along[0] * side, along[1] * side]
        const [c, s] = [Math.cos(turn), Math.sin(turn)]
        const a = [axis[0] * c - axis[1] * s, axis[0] * s + axis[1] * c]
        const b = [-a[1], a[0]] // out of the mouth
        const [points, faces, shade, roots] = [[], [], [], []]
        for (let i = 0; i <= rows; i++) {
          // t goes from in the gum, 0, to the edge, 1.
          const t = i / rows
          const blunt = (0.8 + 0.2 * soft(t / 0.5)) * (t > 0.86 ? Math.sqrt(Math.max(1 - ((t - 0.86) / 0.14) ** 2 * 0.55, 0)) : 1)
          const fang = (0.9 + 0.1 * soft(t / 0.3)) * (1 - 0.96 * clamp((t - 0.2) / 0.8, 0, 1) ** 1.45) // full below, and a point
          const narrow = blunt + (fang - blunt) * sharp
          const flat = n < 3 ? 1 - 0.62 * soft((t - 0.1) / 0.9) : 1 - 0.15 * t
          const thick = flat + (fang * 0.92 - flat) * sharp
          for (let j = 0; j < round; j++) {
            shade.push(0.4 + 0.6 * soft((t - 0.14) / 0.3))
            roots.push(1 - soft((t - 0.2) / 0.45))
            const r = (j / round) * Math.PI * 2
            // Rather a rounded box than a ring.
            const [cr, sr] = [Math.cos(r), Math.sin(r)]
            const box = 1 / (Math.abs(cr) ** 2.8 + Math.abs(sr) ** 2.8) ** (1 / 2.8)
            const [p, q] = [cr * box * w * narrow, sr * box * d * thick]
            const wave = 1 + 0.03 * noise([p * 900, t * 5, id], seed)
            const grow = (t * 1.28 - 0.28) * tusk
            const [u, v] = [p * wave + t * t * aside * tusk, q - t * t * back * tusk]
            points.push(x + a[0] * u + b[0] * v + along[0] * tilt * grow * side, arch.gum + lift + down * grow, z + a[1] * u + b[1] * v - 0.0006 * (above ? 0 : 1))
          }
        }
        for (let i = 0; i < rows; i++) for (let j = 0; j < round; j++) {
          const k = (j + 1) % round
          const quad = [i * round + j, i * round + k, (i + 1) * round + k, (i + 1) * round + j]
          faces.push(quad)
        }
        const top = points.length / 3
        const last = points.slice(rows * round * 3)
        points.push(...[0, 1, 2].map((k) => { let all = 0; for (let j = k; j < last.length; j += 3) all += last[j]; return all / round + (k === 1 ? down * tusk * 0.02 : 0) })) // prettier-ignore
        for (let j = 0; j < round; j++) faces.push([rows * round + j, rows * round + ((j + 1) % round), top])
        add(points, turnedRight(points, faces), 'teeth', [...shade, 1], [...roots, 0])
      })
    }
    gums(arch, table, scale, above, high, { add, detail, seed })
  }
  if (has) add(tongue.points, tongue.faces, 'tongue')
  return out
}

// turnedRight has faces look out of what they close.
function turnedRight(points, faces) {
  let volume = 0
  const p = (i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]]
  const [ox, oy, oz] = p(0)
  for (const face of faces) for (let k = 1; k + 1 < face.length; k++) {
    const [a, b, c] = [p(face[0]), p(face[k]), p(face[k + 1])].map(([x, y, z]) => [x - ox, y - oy, z - oz]) // prettier-ignore
    volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  }
  return volume < 0 ? faces.map((face) => [...face].reverse()) : faces
}

// gums are a soft band along a row, which goes up between the teeth.
function gums(arch, table, scale, above, high, { add, detail, seed }) {
  const [many, round] = [[40, 8], [90, 12], [180, 18], [260, 24]][detail] // prettier-ignore
  const [points, faces, shade, roots] = [[], [], [], []]
  const ends = []
  let far = 0
  for (const [wide] of table) ends.push((far += wide * scale))
  const down = above ? -1 : 1
  for (let i = 0; i <= many; i++) {
    const s = (i / many) * 2 - 1
    const at = Math.min(Math.abs(s), 1) * arch.long
    const { x, z, along, lift } = arch.at(at, s < 0 ? -1 : 1)
    const out = s < 0 ? [along[1], -along[0]] : [-along[1], along[0]]
    const near = Math.min(at, ...ends.map((one) => Math.abs(one - at))) / (4 * scale)
    const swell = 1 - soft(near) // between two teeth
    for (let j = 0; j < round; j++) {
      const r = (j / round) * Math.PI * 2
      const bumpy = 1 + 0.06 * noise([x * 260, z * 260, j], seed + 2)
      const up = Math.max(-Math.sin(r), 0) // to the teeth
      // Over the root of a tooth they stand out, and between two of them they go up to a point.
      const o = Math.cos(r) * (4.7 + 0.75 * (1 - swell) * (1 - up)) * scale * bumpy
      const u = Math.sin(r) * (3.6 * scale) - soft(up / 0.9) * high * (0.3 * swell ** 1.5 - 0.05)
      shade.push((1 - 0.72 * soft((Math.sin(r) + 0.25) / 1.1)) * (Math.cos(r) < 0 ? 0.55 : 1) * (1 - 0.3 * swell * (1 - up)))
      roots.push(soft((up - 0.35) / 0.55) * (1 - 0.6 * swell))
      points.push(x + out[0] * o, arch.gum + lift - down * (u + 3.1 * scale), z + out[1] * o)
    }
  }
  for (let i = 0; i < many; i++) for (let j = 0; j < round; j++) {
    const k = (j + 1) % round
    faces.push([i * round + j, i * round + k, (i + 1) * round + k, (i + 1) * round + j])
  }
  faces.push(Array.from({ length: round }, (_, j) => round - 1 - j), Array.from({ length: round }, (_, j) => many * round + j))
  add(points, turnedRight(points, faces), 'gums', shade, roots)
}
