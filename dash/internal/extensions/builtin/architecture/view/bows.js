// bows.js: the bows from one card to another: how far one is pulled to its side, where on it one is at a share of its
// way, and which pieces of it can be seen where cards lie over it.

// bent is the place that pulls a bow to its side, the further the more of them join the same two.
export function bent(a, b, turn = 0) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  const bow = Math.min(80, long * 0.22) * (1 + turn * 0.7)
  return [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / long) * bow, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / long) * bow]
}

// sharesOf says where on a bow so many dots long its number may stand, from its middle on. One that goes far leaves the
// window soon: the nearer to its ends, the closer to each other they are.
const SHARES = [0.5, 0.43, 0.57, 0.36, 0.64, 0.29, 0.71, 0.22, 0.78, 0.15, 0.85, 0.08, 0.92]
export function sharesOf(long) {
  const all = [...SHARES]
  for (let far = 24; far < long / 2; far *= 1.2) all.push(far / long, 1 - far / long)
  return all.sort((a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5))
}

// sharesFrom says where to look on a bow so many dots long, on the way from its start to where it leaves the window: every
// few dots as far as a window reaches, and in larger steps from there on.
export function sharesFrom(long) {
  const all = [0]
  for (let far = 6; far < long; far += Math.max(6, (far - 1800) / 8)) all.push(far / long)
  return [...all, 1]
}

// bowed says where on such a bow one is at a share of the way.
export const bowed = (a, c, b) => (t) => [0, 1].map((k) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * c[k] + t * t * b[k])

// piece is the bow between two shares of the way: its two ends, and the place between them that pulls it to its side.
export function piece(a, c, b, from, to) {
  const at = bowed(a, c, b)
  return [at(from), [0, 1].map((k) => (1 - from) * (1 - to) * a[k] + (from + to - 2 * from * to) * c[k] + from * to * b[k]), at(to)]
}

// beside is what of a bow lies over none of the boxes, as shares of its way: [[from, to], ...].
export function beside(a, c, b, boxes) {
  const spans = [0, 1].map((k) => [Math.min(a[k], b[k], c[k]), Math.max(a[k], b[k], c[k])])
  const near = boxes.filter(({ x, y, width, height }) => x < spans[0][1] && x + width > spans[0][0] && y < spans[1][1] && y + height > spans[1][0])
  if (!near.length) return [[0, 1]]
  const at = bowed(a, c, b)
  // Between two places where it comes to a side of a box it is over that box all the way, or not at all.
  const turns = near.flatMap(({ x, y, width, height }) => [[0, x], [0, x + width], [1, y], [1, y + height]].flatMap(([k, side]) => meets(a[k], c[k], b[k], side)))
  const all = [0, ...turns.sort((one, two) => one - two), 1]
  const seen = []
  for (let i = 1; i < all.length; i++) {
    const [from, to] = [all[i - 1], all[i]]
    const [mx, my] = at((from + to) / 2)
    if (near.some(({ x, y, width, height }) => mx > x && mx < x + width && my > y && my < y + height)) continue
    const last = seen[seen.length - 1]
    if (last?.[1] === from) last[1] = to
    else if (to > from) seen.push([from, to])
  }
  return seen
}

// meets is where on its way, seen from one side only, it is as far as that.
function meets(a, c, b, far) {
  const [square, line, rest] = [a - 2 * c + b, 2 * (c - a), a - far]
  const within = (all) => all.filter((t) => t > 0 && t < 1)
  if (Math.abs(square) < 1e-9) return within([-rest / line])
  const root = line * line - 4 * square * rest
  return root < 0 ? [] : within([-1, 1].map((way) => (-line + way * Math.sqrt(root)) / (2 * square)))
}
