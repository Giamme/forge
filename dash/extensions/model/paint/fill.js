// fill.js: outlines filled on a sheet of pixels. Each pixel takes exactly as much of a colour as the outline covers of it, so
// a border is smooth however it runs. It needs no canvas, so a worker can print, and what it prints is the same everywhere.

// Print is a sheet of pixels { width, height, data } that is clear to begin with. An outline is [[x, y], …] in its pixels,
// with y going up from its lower side, and closes by itself; one that runs round the other way within another is its hole.
export class Print {
  constructor(width, height) {
    this.width = width
    this.height = height
    this.data = new Uint8ClampedArray(width * height * 4)
  }

  // fill lays a colour, [r, g, b] from 0 to 255, on what some outlines cover. Without a colour it takes away what is there.
  fill(loops, colour) {
    const { width, height, data } = this
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const loop of loops) {
      for (const [x, y] of loop) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
    const left = Math.max(0, Math.floor(x0))
    const foot = Math.max(0, Math.floor(y0))
    const wide = Math.min(width, Math.ceil(x1)) - left
    const high = Math.min(height, Math.ceil(y1)) - foot
    if (!(wide > 0 && high > 0)) return this
    const sums = covered(loops, left, foot, wide, high)
    for (let y = 0; y < high; y++) {
      let sum = 0
      let p = ((height - 1 - y - foot) * width + left) * 4
      for (let x = 0, s = y * (wide + 2); x < wide; x++, s++, p += 4) {
        sum += sums[s]
        const part = Math.min(1, Math.abs(sum))
        if (part < 0.002) continue
        if (!colour) {
          data[p + 3] *= 1 - part
          continue
        }
        const before = (data[p + 3] / 255) * (1 - part)
        const all = part + before
        for (let k = 0; k < 3; k++) data[p + k] = (colour[k] * part + data[p + k] * before) / all
        data[p + 3] = all * 255
      }
    }
    return this
  }
}

// covered gives for each row of some pixels what to add from one to the next, for how much of each lies in the outlines.
function covered(loops, left, foot, wide, high) {
  const row = wide + 2
  const sums = new Float32Array(row * high)
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      let [ax, ay] = [loop[j][0] - left, loop[j][1] - foot]
      let [bx, by] = [loop[i][0] - left, loop[i][1] - foot]
      if (ay === by) continue
      const way = ay < by ? 1 : -1
      if (way < 0) [ax, ay, bx, by] = [bx, by, ax, ay]
      const lean = (bx - ax) / (by - ay)
      if (ay < 0) [ax, ay] = [ax - ay * lean, 0]
      for (let y = Math.floor(ay), x = ax; y < high && y < by; y++) {
        const tall = Math.min(y + 1, by) - Math.max(y, ay)
        const next = x + lean * tall
        const [from, to] = x < next ? [x, next] : [next, x]
        edge(sums, y * row, Math.min(Math.max(from, 0), wide), Math.min(Math.max(to, 0), wide), tall * way)
        x = next
      }
    }
  }
  return sums
}

// edge adds a piece of a border within one row: from and to are where it runs, by how much of the row it goes through.
function edge(sums, row, from, to, by) {
  const first = Math.floor(from)
  const last = Math.ceil(to)
  if (last <= first + 1) {
    const middle = (from + to) / 2 - first
    sums[row + first] += by * (1 - middle)
    sums[row + first + 1] += by * middle
    return
  }
  // It crosses several pixels: what each has of it is the area beside it.
  const each = 1 / (to - from)
  const begin = first + 1 - from
  const end = to - last + 1
  const a = 0.5 * each * begin * begin
  const z = 0.5 * each * end * end
  sums[row + first] += by * a
  if (last === first + 2) sums[row + first + 1] += by * (1 - a - z)
  else {
    const b = each * (begin + 0.5)
    sums[row + first + 1] += by * (b - a)
    for (let x = first + 2; x < last - 1; x++) sums[row + x] += by * each
    sums[row + last - 1] += by * (1 - (b + (last - first - 3) * each) - z)
  }
  sums[row + last] += by * z
}
