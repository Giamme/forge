// emblems.js: the signs that a label can have, drawn by ourselves as outlines: what warns, what says how to handle a thing, and
// some ornaments. Each lies in a field from -1 to 1 with y going up, as steps [outlines, off]: off takes them out of what is there.

const TURN = Math.PI / 180
const on = (r, a, x = 0, y = 0) => [x + r * Math.cos(a * TURN), y + r * Math.sin(a * TURN)]
const arc = (r, from, to, x = 0, y = 0) => {
  const parts = Math.ceil(Math.abs(to - from) / 6)
  return Array.from({ length: parts + 1 }, (_, i) => on(r, from + ((to - from) * i) / parts, x, y))
}
const disc = (r, x = 0, y = 0) => arc(r, 0, 354, x, y)
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const ring = (r, wide, from = 0, to = 360, x = 0, y = 0) => [...arc(r, from, to, x, y), ...arc(r - wide, to, from, x, y)]
const turned = (loop, a) => loop.map(([x, y]) => [x * Math.cos(a * TURN) - y * Math.sin(a * TURN), x * Math.sin(a * TURN) + y * Math.cos(a * TURN)])
const times = (n, loop) => Array.from({ length: n }, (_, i) => turned(loop, (360 / n) * i))
const moved = (loop, x, y, k = 1) => loop.map(([px, py]) => [px * k + x, py * k + y])
const flipped = (loop) => loop.map(([x, y]) => [-x, y])
const star = (n, out, into, from = 90) => Array.from({ length: n * 2 }, (_, i) => on(i % 2 ? into : out, from + (180 / n) * i))

// line is a stroke of one thickness along some points, with round ends.
function line(points, wide) {
  const r = wide / 2
  const side = (list) => list.map((p, i) => {
    const [a, b] = [list[Math.max(0, i - 1)], list[Math.min(list.length - 1, i + 1)]]
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [p[0] - ((b[1] - a[1]) / long) * r, p[1] + ((b[0] - a[0]) / long) * r]
  })
  const end = (a, b) => {
    const way = Math.atan2(b[1] - a[1], b[0] - a[0]) / TURN
    return arc(r, way + 84, way - 84, b[0], b[1])
  }
  const back = points.slice().reverse()
  return [...side(points), ...end(points[points.length - 2], points[points.length - 1]), ...side(back), ...end(back[back.length - 2], back[back.length - 1])]
}

// bow is a smooth line through four pulling points.
const bow = (a, b, c, d, n = 14) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n
  const s = 1 - t
  return [0, 1].map((k) => s ** 3 * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t ** 3 * d[k])
})
const arrow = (x0, y0, y1, wide, head) => [[x0 - wide / 2, y0], [x0 + wide / 2, y0], [x0 + wide / 2, y1 - head], [x0 + head * 0.9, y1 - head], [x0, y1], [x0 - head * 0.9, y1 - head], [x0 - wide / 2, y1 - head]]
const flame = [...bow([0.02, 0.95], [0.1, 0.5], [0.62, 0.3], [0.6, -0.3]), ...bow([0.6, -0.3], [0.58, -0.75], [0.3, -0.9], [0, -0.9]), ...bow([0, -0.9], [-0.35, -0.9], [-0.62, -0.68], [-0.6, -0.25]), ...bow([-0.6, -0.25], [-0.58, 0.05], [-0.42, 0.2], [-0.36, 0.42]), ...bow([-0.36, 0.42], [-0.24, 0.3], [-0.2, 0.15], [-0.18, 0.02]), ...bow([-0.18, 0.02], [0, 0.3], [0.05, 0.6], [0.02, 0.95])] // prettier-ignore
const drop = [...bow([0, 0.9], [0.1, 0.45], [0.58, 0.05], [0.58, -0.35]), ...arc(0.58, 0, -180, 0, -0.35), ...bow([-0.58, -0.35], [-0.58, 0.05], [-0.1, 0.45], [0, 0.9])]
const tooth = [[-0.16, 0.6], [-0.11, 0.92], [0.11, 0.92], [0.16, 0.6]]
const needle = [line([[0, 0], [0, 0.92]], 0.11), line([[0, 0.5], [0.24, 0.74]], 0.1), line([[0, 0.5], [-0.24, 0.74]], 0.1)]
const chase = [...arc(0.82, 128, 42), on(0.94, 42), on(0.68, 12), on(0.42, 42), ...arc(0.54, 42, 128)]

// EMBLEMS: each with what it is for, its steps, and in what frame it stands by itself.
export const EMBLEMS = {
  warning: { in: 'triangle', about: 'an exclamation mark', steps: [[[[[-0.17, 0.85], [0.17, 0.85], [0.1, -0.28], [-0.1, -0.28]], disc(0.16, 0, -0.68)]]] },
  electric: { in: 'triangle', about: 'a flash: high voltage', steps: [[[[[0.22, 0.95], [-0.42, -0.08], [-0.02, -0.02], [-0.2, -0.55], [-0.36, -0.48], [-0.16, -0.98], [0.2, -0.62], [0.02, -0.6], [0.36, 0.2], [-0.02, 0.14], [0.42, 0.95]]]]] },
  radiation: { in: 'triangle', about: 'radioactive', steps: [[[disc(0.18), ...[30, 150, 270].map((a) => ring(0.95, 0.66, a - 30, a + 30))]]] },
  biohazard: { in: 'triangle', about: 'germs', steps: [
    [[90, 210, 330].map((a) => disc(0.5, ...on(0.46, a)))],
    [[90, 210, 330].map((a) => disc(0.39, ...on(0.6, a))), true],
    [[90, 210, 330].map((a) => turned(box(0, -0.045, 1.1, 0.045), a)), true],
    [[disc(0.13)], true],
    [[90, 210, 330].map((a) => ring(0.55, 0.12, a - 52, a + 52, 0, 0))],
  ] },
  flammable: { in: 'diamond', colour: '#c8321f', about: 'a flame', steps: [[[flame]], [[moved(flame, 0.03, -0.42, 0.42)], true]] },
  toxic: { in: 'diamond', colour: '#f1efe8', about: 'a skull over bones: poison', steps: [
    [[line([[-0.72, -0.28], [0.72, -0.86]], 0.15), line([[0.72, -0.28], [-0.72, -0.86]], 0.15), ...[[-0.76, -0.2], [-0.84, -0.36], [0.76, -0.2], [0.84, -0.36], [-0.76, -0.94], [-0.84, -0.78], [0.76, -0.94], [0.84, -0.78]].map(([x, y]) => disc(0.11, x, y))]],
    [[disc(0.56, 0, 0.36), box(-0.32, -0.42, 0.32, 0.1)], true],
    [[disc(0.5, 0, 0.36), box(-0.27, -0.36, 0.27, 0.1)]],
    [[disc(0.14, -0.2, 0.3), disc(0.14, 0.2, 0.3), [[0, 0.16], [-0.08, -0.02], [0.08, -0.02]], box(-0.11, -0.36, -0.07, -0.14), box(0.07, -0.36, 0.11, -0.14), box(-0.02, -0.36, 0.02, -0.14)], true],
  ] },
  explosive: { in: 'diamond', colour: '#e07b1a', about: 'a burst', steps: [[[star(9, 0.62, 0.3), ...[10, 50, 90, 130, 170, 215, 325].map((a) => moved(star(3, 0.14, 0.07, a), ...on(0.84, a)))]]] },
  laser: { in: 'triangle', about: 'a beam of light', steps: [[[disc(0.2), ...times(12, line([[0.28, 0], [0.56, 0]], 0.07)), line([[0, 0], [0.95, 0]], 0.1)]]] },
  hot: { in: 'triangle', about: 'a hot surface', steps: [[[box(-0.85, -0.8, 0.85, -0.6), ...[-0.5, 0, 0.5].map((x) => line(bow([x, -0.4], [x + 0.32, 0], [x - 0.32, 0.35], [x, 0.8]), 0.15))]]] },
  cold: { in: 'none', about: 'a snow crystal: keep it cold', steps: [[needle.flatMap((one) => times(6, one))]] },
  magnetic: { in: 'triangle', about: 'a horseshoe magnet', steps: [[[[...arc(0.72, 180, 0, 0, 0.1), [0.72, -0.8], [0.34, -0.8], ...arc(0.34, 0, 180, 0, 0.1), [-0.34, -0.8], [-0.72, -0.8]]]], [[box(-0.8, -0.5, -0.3, -0.42), box(0.3, -0.5, 0.8, -0.42)], true]] },
  up: { in: 'none', about: 'two arrows: this side up', steps: [[[arrow(-0.42, -0.55, 0.9, 0.24, 0.42), arrow(0.42, -0.55, 0.9, 0.24, 0.42), box(-0.9, -0.9, 0.9, -0.7)]]] },
  fragile: { in: 'none', about: 'a wine glass', steps: [
    [[[[-0.5, 0.95], [0.5, 0.95], ...bow([0.5, 0.5], [0.5, 0.12], [0.3, -0.06], [0.08, -0.12]), [0.08, -0.66], [0.42, -0.76], [0.42, -0.9], [-0.42, -0.9], [-0.42, -0.76], [-0.08, -0.66], ...bow([-0.08, -0.12], [-0.3, -0.06], [-0.5, 0.12], [-0.5, 0.5])]]],
    [[[[0.08, 0.95], [0.2, 0.66], [0.06, 0.52], [0.18, 0.28], [0.1, 0.27], [-0.05, 0.53], [0.08, 0.66], [-0.02, 0.95]]], true],
  ] },
  dry: { in: 'none', about: 'an umbrella in the rain: keep it dry', steps: [
    [[[...arc(0.86, 180, 0, 0, -0.06), ...arc(0.143, 0, 180, 0.717, -0.06), ...arc(0.143, 0, 180, 0.43, -0.06), ...arc(0.143, 0, 180, 0.143, -0.06), ...arc(0.143, 0, 180, -0.143, -0.06), ...arc(0.143, 0, 180, -0.43, -0.06), ...arc(0.143, 0, 180, -0.717, -0.06)], line([[0, 0.3], [0, -0.72], ...arc(0.14, 180, 350, 0.14, -0.74)], 0.09)]],
    [[[-0.66, 0.84], [-0.9, 0.62], [0.66, 0.84], [0.9, 0.62]].map(([x, y]) => moved(drop, x, y, 0.13))],
  ] },
  recycle: { in: 'none', about: 'three arrows that go round', steps: [[times(3, chase)]] },
  medical: { in: 'none', about: 'an upright cross', steps: [[[[[-0.3, 0.9], [0.3, 0.9], [0.3, 0.3], [0.9, 0.3], [0.9, -0.3], [0.3, -0.3], [0.3, -0.9], [-0.3, -0.9], [-0.3, -0.3], [-0.9, -0.3], [-0.9, 0.3], [-0.3, 0.3]]]]] },
  lift: { in: 'none', about: 'a hook: lift it here', steps: [[[line([[0, 0.5], [0, 0.18], ...bow([0, 0.18], [0.1, 0], [0.5, -0.1], [0.46, -0.45]), ...bow([0.46, -0.45], [0.4, -0.95], [-0.45, -0.95], [-0.46, -0.42])], 0.2), [[-0.68, -0.46], [-0.44, -0.1], [-0.28, -0.5]]]], [[disc(0.3, 0, 0.66)]], [[disc(0.14, 0, 0.66)], true]] },
  drop: { in: 'none', about: 'a drop: oil, water, fuel', steps: [[[drop]], [[line(arc(0.38, 200, 262, 0, -0.35), 0.1)], true]] },
  gear: { in: 'none', about: 'a cog wheel', steps: [[[disc(0.68), ...times(8, tooth)]], [[disc(0.28)], true]] },
  power: { in: 'none', about: 'the sign of a switch', steps: [[[line(arc(0.68, 125, 415), 0.18), line([[0, 0.92], [0, 0.1]], 0.18)]]] },
  ground: { in: 'none', about: 'earth of a circuit', steps: [[[box(-0.07, -0.05, 0.07, 0.9), box(-0.8, -0.12, 0.8, 0.03), box(-0.52, -0.45, 0.52, -0.3), box(-0.24, -0.78, 0.24, -0.63)]]] },
  radio: { in: 'none', about: 'waves from a mast', steps: [[[disc(0.14, 0, 0.1), [[-0.05, 0], [0.05, 0], [0.24, -0.92], [-0.24, -0.92]], ...[0.38, 0.64, 0.9].flatMap((r) => [line(arc(r, -42, 42, 0, 0.1), 0.11), flipped(line(arc(r, -42, 42, 0, 0.1), 0.11)).reverse()])]]] },
  lock: { in: 'none', about: 'a padlock', steps: [[[box(-0.62, -0.88, 0.62, 0.14), line([[-0.38, 0.1], ...arc(0.38, 180, 0, 0, 0.42), [0.38, 0.1]], 0.17)]], [[disc(0.13, 0, -0.28), [[-0.06, -0.3], [0.06, -0.3], [0.09, -0.62], [-0.09, -0.62]]], true]] },
  smoke: { in: 'ring', about: 'a cigarette', steps: [[[box(-0.8, -0.3, 0.38, -0.04), box(0.45, -0.3, 0.55, -0.04), box(0.62, -0.3, 0.72, -0.04), line(bow([0.58, 0.1], [0.62, 0.45], [0.2, 0.3], [0.24, 0.62]), 0.09)]]] },
  eye: { in: 'disc', about: 'an eye: look, or cover it', steps: [[[[...bow([-0.9, 0], [-0.45, 0.62], [0.45, 0.62], [0.9, 0]), ...bow([0.9, 0], [0.45, -0.62], [-0.45, -0.62], [-0.9, 0])]]], [[disc(0.34)], true], [[disc(0.2)]]] },
  star: { in: 'none', about: 'five points', steps: [[[star(5, 0.95, 0.363)]]] },
  anchor: { in: 'none', about: 'of a ship', steps: [[[line([[0, 0.5], [0, -0.78]], 0.17), line([[-0.36, 0.34], [0.36, 0.34]], 0.15), line(arc(0.72, 200, 340, 0, -0.08), 0.17), [[-0.92, -0.42], [-0.7, 0.02], [-0.46, -0.4]], [[0.92, -0.42], [0.7, 0.02], [0.46, -0.4]]]], [[disc(0.24, 0, 0.7)]], [[disc(0.11, 0, 0.7)], true]] },
  chevrons: { in: 'none', about: 'three angles of a rank', steps: [[[0.5, 0, -0.5].map((y) => [[-0.85, y - 0.28], [0, y + 0.2], [0.85, y - 0.28], [0.85, y - 0.02], [0, y + 0.46], [-0.85, y - 0.02]])]] },
  arrow: { in: 'none', about: 'to the right', steps: [[[turned(arrow(0, -0.9, 0.95, 0.34, 0.72), -90)]]] },
} // prettier-ignore

// Outlines that lie over one another are one only where they run the same way round.
const area = (loop) => loop.reduce((sum, [x, y], i) => sum + loop[(i || loop.length) - 1][0] * y - x * loop[(i || loop.length) - 1][1], 0)
for (const { steps } of Object.values(EMBLEMS)) for (const step of steps) step[0] = step[0].map((loop) => (area(loop) < 0 ? loop.slice().reverse() : loop))

const rounded = (corners, r) => corners.flatMap(([x, y], i) => {
  const [a, b] = [corners[(i || corners.length) - 1], corners[(i + 1) % corners.length]]
  const way = ([px, py]) => {
    const long = Math.hypot(px - x, py - y)
    return [(px - x) / long, (py - y) / long]
  }
  const [u, v] = [way(a), way(b)]
  return bow([x + u[0] * r, y + u[1] * r], [x + u[0] * r * 0.45, y + u[1] * r * 0.45], [x + v[0] * r * 0.45, y + v[1] * r * 0.45], [x + v[0] * r, y + v[1] * r], 6)
})
const three = (r, y) => [90, 210, 330].map((a) => on(r, a, 0, y))

// FRAMES are what a sign can stand in: its steps [outlines, colour], where the colour is one of the frame, 'paper' or 'ink'; the
// sign itself, where and how large it is in it and its colour; and what comes over that.
export const FRAMES = {
  none: { about: 'the sign by itself', sign: [0, 0, 1, 'ink'] },
  triangle: { about: 'yellow with a black rim: it warns', colour: '#f2b61a', under: [[[rounded(three(1.18, -0.2), 0.26)], '#171717'], [[rounded(three(0.98, -0.2), 0.2)], 'own']], sign: [0, -0.25, 0.45, '#171717'] },
  ring: { about: 'a red ring with a bar: it forbids', colour: '#bf2a20', under: [[[disc(0.98)], 'own'], [[disc(0.78)], '#f4f2ec']], sign: [0, 0, 0.6, '#171717'], over: [[[turned(box(-0.84, -0.085, 0.84, 0.085), -45)], 'own']] },
  disc: { about: 'blue with a white sign: it orders', colour: '#1e5ca3', under: [[[disc(0.98)], 'own']], sign: [0, 0, 0.64, '#f4f2ec'] },
  diamond: { about: 'on its corner with a line within: dangerous goods', colour: '#f1efe8', under: [[[[[0, 1], [1, 0], [0, -1], [-1, 0]]], 'own'], [[[[0, 0.92], [0.92, 0], [0, -0.92], [-0.92, 0]], [[0, 0.875], [-0.875, 0], [0, -0.875], [0.875, 0]]], '#171717']], sign: [0, 0.04, 0.5, '#171717'] },
  square: { about: 'green with a white sign: it helps', colour: '#1c7a48', under: [[[rounded([[-0.96, -0.96], [0.96, -0.96], [0.96, 0.96], [-0.96, 0.96]], 0.14)], 'own']], sign: [0, 0, 0.72, '#f4f2ec'] },
} // prettier-ignore
