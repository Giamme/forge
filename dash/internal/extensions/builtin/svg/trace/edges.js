// edges.js: where a part ends, finer than a pixel: the line at which half of a pixel would be its own.
const ROOM = 4 // pixels around a part that are looked at too
const LAP = 0.35 // how far a part goes beneath one that shows what is beneath it, just so that nothing shows between them
export const REACH = 2 // how far one goes beneath a part that hides it
const FAR = 8 // as far as this is looked for a place where it would show

// A contour is a closed line of points [x, y] in the picture's pixels, with the part on its right: around the part
// clockwise as one sees it, around a hole the other way. count says how much each point is worth: less where the edge
// runs along the way it was measured, and hardly anything where the picture itself has no edge, only a colour that
// changes slowly. hidden is 0 where the edge shows; where it runs beneath another part it is how much further out it could
// go until it did.
export function contours(picture, { region, parts, colors, covers, beside, part, thin }, one, role, band) {
  const { width, height, mix } = picture
  const [x0, y0] = [one.x0 - ROOM, one.y0 - ROOM]
  const [w, h] = [one.x1 - one.x0 + 1 + 2 * ROOM, one.y1 - one.y0 + 1 + 2 * ROOM]
  const [f, under] = [new Float32Array(w * h), new Uint8Array(w * h)]
  const [fromX, toX] = [Math.max(0, x0), Math.min(width, x0 + w)]
  const [fromY, toY] = [Math.max(0, y0), Math.min(height, y0 + h)]
  // Its own pixels, role 1; and where a part beside it lies on top of it, role 2, or 3 for one that can be seen through,
  // a little of that one's room, so that no gap shows.
  if (band) {
    for (let y = fromY; y < toY; y++) {
      for (let x = fromX; x < toX; x++) {
        if (role[region[y * width + x]] !== 1) continue
        const at = (y - y0) * w + x - x0
        for (let dy = -REACH; dy <= REACH; dy++) for (let dx = -REACH; dx <= REACH; dx++) if (dx * dx + dy * dy <= 5) under[at + dy * w + dx] = 1
      }
    }
  }
  for (let y = fromY; y < toY; y++) {
    for (let x = fromX; x < toX; x++) {
      const p = y * width + x
      const at = (y - y0) * w + x - x0
      const has = (r) => (r < 0 ? 0 : role[r] === 1 ? 1 : role[r] === 2 ? under[at] : role[r] === 3 ? under[at] * LAP : 0)
      const own = has(region[p])
      const share = part[p]
      let v = own * share + has(beside[p]) * (1 - share)
      if (share === 1) v = own
      // What is thinner than a pixel is nowhere more than half; it is there all the same.
      else if (thin[p] && own && v < 0.62) v = 0.62
      f[at] = v
      if (role[region[p]] !== 2) under[at] = 0
    }
  }
  // sharp is how much of the step from one colour to the other the picture takes at once: 1 at an edge of its own, and
  // where nothing would hide it if the two parts did not meet.
  const sharp = (rx, ry, dx, dy) => {
    const at = (k) => Math.min(height - 1, Math.max(0, y0 + ry + dy * k)) * width + Math.min(width - 1, Math.max(0, x0 + rx + dx * k))
    const next = parts[region[at(1)]].label
    const [own, other] = [colors[one.label], colors[next]]
    if (own.at || other.at || own === other || !covers[one.label] || !covers[next]) return 1
    const step = Math.max(apart(mix, at(0), mix, at(1)), apart(mix, at(-1), mix, at(2)))
    return Math.min(1, (step / (apart(own.mix, 0, other.mix, 0) || 1)) * 2)
  }
  // room is how far it is from a pixel to the nearest one where something else shows.
  const room = (rx, ry) => {
    const [x, y] = [x0 + rx, y0 + ry]
    let least = FAR
    for (let far = 1; far < least; far++) {
      for (let k = -far; k <= far; k++) {
        for (const [px, py] of [[x + k, y - far], [x + k, y + far], [x - far, y + k], [x + far, y + k]]) {
          if (px < 0 || py < 0 || px >= width || py >= height) continue
          const r = role[region[py * width + px]]
          if (r !== 1 && r !== 2) least = Math.min(least, Math.hypot(px - x, py - y))
        }
      }
    }
    return least
  }
  return follow(f, under, w, h, x0, y0, sharp, room)
}

const apart = (v, p, w, q) => Math.hypot(v[p * 4] - w[q * 4], v[p * 4 + 1] - w[q * 4 + 1], v[p * 4 + 2] - w[q * 4 + 2], v[p * 4 + 3] - w[q * 4 + 3])

const RIGHT = [1, 0]
const TURNS = [RIGHT, [0, 1], [-1, 0], [0, -1]]

function follow(f, under, w, h, x0, y0, sharp, room) {
  const seen = new Uint8Array(w * h)
  const out = []
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w; x++) {
      const above = y * w + x
      if (f[above] >= 0.5 || f[above + w] < 0.5 || seen[above]) continue
      out.push(walk(f, under, seen, w, x0, y0, x, y, sharp, room))
    }
  }
  return out
}

function walk(f, under, seen, w, x0, y0, startX, startY, sharp, room) {
  const points = []
  const [count, hidden] = [[], []]
  // The way crosses from between out (left) and own (right) into the next four pixels, in direction turn.
  let [turn, lx, ly, rx, ry] = [0, startX, startY, startX, startY + 1]
  do {
    const [out, own] = [ly * w + lx, ry * w + rx]
    if (!turn) seen[out] = 1
    const [a, b] = [f[own], f[out]]
    // How far from the middle of the inner pixel: right for every straight edge, whatever share of the two it takes.
    const far = Math.min(0.98, Math.max(0.02, a + b - 0.5))
    points.push([x0 + rx + 0.5 + (lx - rx) * far, y0 + ry + 0.5 + (ly - ry) * far])
    const [dx, dy] = TURNS[turn]
    const step = dy * w + dx
    const along = (f[own + step] - f[own - step] + f[out + step] - f[out - step]) / 4
    const across = a - b
    count.push(((across * across) / (across * across + along * along + 1e-6)) * Math.max(0.12, sharp(rx, ry, lx - rx, ly - ry) ** 2))
    hidden.push(under[own] ? room(rx, ry) : 0)
    // The two pixels ahead.
    const [fl, fr] = [f[out + step] >= 0.5, f[own + step] >= 0.5]
    let to
    if (!fr && fl) to = f[out] + f[own] + f[out + step] + f[own + step] > 2 ? -1 : 1
    else to = !fr ? 1 : fl ? -1 : 0
    if (to === 0) [lx, ly, rx, ry] = [lx + dx, ly + dy, rx + dx, ry + dy]
    else if (to === 1) [lx, ly] = [rx + dx, ry + dy]
    else [rx, ry] = [lx + dx, ly + dy]
    turn = (turn + to + 4) % 4
  } while (turn || lx !== startX || ly !== startY)
  return { points, count, hidden }
}
