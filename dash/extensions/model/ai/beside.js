// beside.js: a picture that a model is made after, set against how the model looks: where the outline of the one lies on that
// of the other, how much of them is the same, and where most is missing or too much. An outline is a mask { w, h, data }, 1
// where the thing is and 0 where nothing is. All of this is sums on numbers: no screen is needed.
const ACROSS = 200 // dots that a mask is wide or high at the most
const SOLID = 190 // of 255: what covers less than that is a shadow or a glow, and none of the thing
const PLAIN = 0.92 // of a picture's rim that has to be of one colour, for that to be what is behind the thing

// lessOf is a picture { width, height, data }, four numbers a dot, with fewer dots: each the mean of those it stands for, so
// that the grain of a photograph is gone.
function lessOf({ width, height, data }) {
  const step = Math.max(1, Math.max(width, height) / ACROSS)
  const [w, h] = [Math.max(1, Math.round(width / step)), Math.max(1, Math.round(height / step))]
  const out = new Float32Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [left, top] = [Math.floor((x * width) / w), Math.floor((y * height) / h)]
      const [right, low] = [Math.max(left + 1, Math.floor(((x + 1) * width) / w)), Math.max(top + 1, Math.floor(((y + 1) * height) / h))]
      for (let j = top; j < low; j++) for (let i = left; i < right; i++) for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] += data[(j * width + i) * 4 + k] / ((right - left) * (low - top))
    }
  }
  return { w, h, dots: out }
}

// How far a colour may be from what is behind the thing: at once, and at the most after many small steps, as a soft shadow
// goes. A step is what two dots side by side may differ by.
const [LIKE, FADED, STEP] = [16, 90, 7]

// maskOf finds the thing in a picture { width, height, data }: by what is clear in it, or by one plain colour round it. how
// says which, and it is null where neither tells.
export function maskOf(picture) {
  const { w, h, dots } = lessOf(picture)
  const rim = []
  for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x)
  for (let y = 0; y < h; y++) rim.push(y * w, y * w + w - 1)
  const out = { w, h, data: new Uint8Array(w * h), how: null }
  if (rim.filter((i) => dots[i * 4 + 3] < 128).length > rim.length * 0.5) return { ...out, data: out.data.map((_, i) => (dots[i * 4 + 3] >= SOLID ? 1 : 0)), how: 'clear' }
  // The colour that most of the rim has, and all that hangs together with the rim and is like it.
  const colour = [0, 1, 2].map((k) => rim.map((i) => dots[i * 4 + k]).sort((a, b) => a - b)[rim.length >> 1])
  const off = (i, from) => Math.hypot(dots[i * 4] - from[0], dots[i * 4 + 1] - from[1], dots[i * 4 + 2] - from[2])
  if (rim.filter((i) => off(i, colour) < 40).length < rim.length * PLAIN) return out
  const behind = new Uint8Array(w * h)
  const stack = rim.filter((i) => off(i, colour) < 40)
  for (const i of stack) behind[i] = 1
  while (stack.length) {
    const i = stack.pop()
    const own = [dots[i * 4], dots[i * 4 + 1], dots[i * 4 + 2]]
    for (const j of [i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= behind.length || behind[j] || off(j, own) > STEP * (off(j, colour) < LIKE ? 2 : 1) || off(j, colour) > FADED) continue
      behind[j] = 1
      stack.push(j)
    }
  }
  const thing = behind.reduce((sum, n) => sum + 1 - n, 0)
  if (thing < behind.length * 0.004 || thing > behind.length * 0.985) return out
  return { ...out, data: behind.map((n) => 1 - n), how: 'plain' }
}

// closedIn fills what is empty in the middle of a mask: of two pictures only one may tell what is a hole.
export function closedIn({ w, h, data }) {
  const out = new Uint8Array(data.length).fill(1)
  const stack = []
  const go = (i) => !data[i] && out[i] && ((out[i] = 0), stack.push(i))
  for (let x = 0; x < w; x++) (go(x), go((h - 1) * w + x))
  for (let y = 0; y < h; y++) (go(y * w), go(y * w + w - 1))
  while (stack.length) {
    const i = stack.pop()
    if (i % w) go(i - 1)
    if (i % w < w - 1) go(i + 1)
    if (i >= w) go(i - w)
    if (i < data.length - w) go(i + w)
  }
  return { w, h, data: out }
}

// boundsOf is the box of a mask, in its dots: { x, y, w, h, area }, or null where there is nothing in it.
export function boundsOf({ w, data }) {
  let [left, top, right, low, area] = [Infinity, Infinity, -1, -1, 0]
  data.forEach((n, i) => {
    if (!n) return
    const [x, y] = [i % w, Math.floor(i / w)]
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    low = Math.max(low, y)
    area++
  })
  return area ? { x: left, y: top, w: right - left + 1, h: low - top + 1, area } : null
}

// laid says how much two masks have in common when the first is put on the second with { size, x, y }: a dot of the second
// is one of the first at (its place - x) / size. flip has the first turned left for right.
function common(a, b, { size, x, y }, flip) {
  let [both, one] = [0, 0]
  for (let j = 0; j < b.h; j++) {
    for (let i = 0; i < b.w; i++) {
      const has = under(a, i, j, { size, x, y }, flip)
      const other = b.data[j * b.w + i]
      if (has && other) both++
      if (has || other) one++
    }
  }
  // What of the first goes over the edge counts as well.
  const own = boundsOf(a).area * size * size
  return both / Math.max(one, own)
}

const under = (a, i, j, { size, x, y }, flip) => {
  const u = Math.floor((i + 0.5 - x) / size)
  const v = Math.floor((j + 0.5 - y) / size)
  return u >= 0 && v >= 0 && u < a.w && v < a.h && a.data[v * a.w + (flip ? a.w - 1 - u : u)] === 1
}

// laidOn finds how the first mask lies best on the second: { size, x, y, overlap }. It keeps its form: what is too wide or too
// high of it shows.
export function laidOn(a, b, flip = false) {
  const [p, q] = [boundsOf(a), boundsOf(b)]
  if (!p || !q) return null
  const left = flip ? a.w - p.x - p.w : p.x
  const from = (size) => ({ size, x: q.x + q.w / 2 - (left + p.w / 2) * size, y: q.y + q.h / 2 - (p.y + p.h / 2) * size })
  const scored = (to) => ({ ...to, overlap: common(a, b, to, flip) })
  const starts = [q.h / p.h, q.w / p.w, Math.sqrt(q.area / p.area)].map((size) => scored(from(size)))
  let best = starts.reduce((x, y) => (y.overlap > x.overlap ? y : x))
  for (let step = Math.max(q.w, q.h) * 0.06, k = 0; k < 40 && step > 0.4; k++) {
    const { size, x, y } = best
    const [cx, cy] = [(left + p.w / 2) * size + x, (p.y + p.h / 2) * size + y]
    const sized = (by) => ({ size: size * by, x: cx - (left + p.w / 2) * size * by, y: cy - (p.y + p.h / 2) * size * by })
    const more = 1 + step / Math.max(q.w, q.h)
    const next = [{ size, x: x + step, y }, { size, x: x - step, y }, { size, x, y: y + step }, { size, x, y: y - step }, sized(more), sized(1 / more)].map(scored).reduce((one, two) => (two.overlap > one.overlap ? two : one)) // prettier-ignore
    if (next.overlap > best.overlap + 1e-6) best = next
    else step /= 2
  }
  return best
}

const ROWS = ['top', 'middle', 'bottom']
const SIDES = ['left', 'middle', 'right']

// setAgainst says how a model's outline differs from that of its reference: { overlap, tall, missing, much, mirrored, to }.
// missing is what only the reference has and much what only the model has: { share, most, where, at }: how much of the
// reference that is, how much of it is in the part where the most is, that part in words, and its middle in dots of the
// second mask. tall is how high each is for its width: [reference, model].
export function setAgainst(reference, model) {
  const [a, b] = [closedIn(reference), closedIn(model)]
  const to = laidOn(a, b)
  if (!to) return null
  const other = laidOn(a, b, true)
  const [p, q] = [boundsOf(a), boundsOf(b)]
  const own = { x: p.x * to.size + to.x, y: p.y * to.size + to.y, w: p.w * to.size, h: p.h * to.size }
  const box = { x: Math.min(own.x, q.x), y: Math.min(own.y, q.y) }
  box.w = Math.max(own.x + own.w, q.x + q.w) - box.x
  box.h = Math.max(own.y + own.h, q.y + q.h) - box.y
  const parts = [0, 1].map(() => Array.from({ length: 9 }, () => ({ n: 0, x: 0, y: 0 })))
  let whole = 0
  for (let j = 0; j < b.h; j++) {
    for (let i = 0; i < b.w; i++) {
      const [has, is] = [under(a, i, j, to, false), b.data[j * b.w + i] === 1]
      if (has) whole++
      if (has === is) continue
      const [u, v] = [Math.floor(((i + 0.5 - box.x) / box.w) * 3), Math.floor(((j + 0.5 - box.y) / box.h) * 3)].map((n) => Math.min(2, Math.max(0, n)))
      const part = parts[has ? 0 : 1][v * 3 + u]
      part.n++
      part.x += i + 0.5
      part.y += j + 0.5
    }
  }
  const told = (list) => {
    const n = list.reduce((sum, one) => sum + one.n, 0)
    const best = list.reduce((x, y) => (y.n > x.n ? y : x))
    const k = list.indexOf(best)
    const where = k === 4 ? 'middle' : [ROWS[Math.floor(k / 3)], SIDES[k % 3]].filter((word) => word !== 'middle').join(' ')
    return { share: n / (whole || 1), most: n ? best.n / n : 0, where, at: n ? { x: best.x / best.n, y: best.y / best.n } : null }
  }
  return { overlap: to.overlap, to, tall: [p.h / p.w, q.h / q.w], missing: told(parts[0]), much: told(parts[1]), mirrored: other.overlap > to.overlap + 0.04 ? other.overlap : null }
}

// besideOf sets a picture, { image, width, height, dots }, against the outline of a model, an ImageData with what is behind
// it left clear: draw shows the picture as large as the model, and over
// lays it on the model's own.
export function besideOf(reference, outline) {
  const mask = maskOf(reference.dots)
  const model = maskOf(outline)
  const found = mask.how && setAgainst(mask, model)
  // Where nothing tells which part of it is the thing, all of it goes in the place that there is.
  const [w, h] = [outline.width, outline.height]
  const size = found ? (found.to.size * (w / model.w)) / (reference.width / mask.w) : Math.min(w / reference.width, h / reference.height)
  const [x, y] = found ? [found.to.x * (w / model.w), found.to.y * (h / model.h)] : [(w - reference.width * size) / 2, (h - reference.height * size) / 2]
  const put = (paper) => paper.drawImage(reference.image, x, y, reference.width * size, reference.height * size)
  return {
    how: mask.how,
    found: found || null,
    // spot is a dot of the model's mask as one of its picture.
    spot: (at) => ({ x: (at.x * w) / model.w, y: (at.y * h) / model.h }),
    draw(paper, { back }) {
      paper.fillStyle = back
      paper.fillRect(0, 0, w, h)
      put(paper)
    },
    over(paper) {
      paper.globalAlpha = 0.45
      put(paper)
      paper.globalAlpha = 1
      if (!found) return
      const [a, b] = [closedIn(mask), closedIn(model)]
      const small = Object.assign(document.createElement('canvas'), { width: b.w, height: b.h })
      const ink = small.getContext('2d')
      const dots = ink.createImageData(b.w, b.h)
      b.data.forEach((is, i) => {
        const has = under(a, i % b.w, Math.floor(i / b.w), found.to, false)
        if (has !== (is === 1)) dots.data.set(has ? [28, 79, 216, 160] : [224, 22, 43, 160], i * 4)
      })
      ink.putImageData(dots, 0, 0)
      paper.imageSmoothingEnabled = false
      paper.drawImage(small, 0, 0, w, h)
      paper.imageSmoothingEnabled = true
    },
  }
}
