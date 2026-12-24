// camera.js: from where one looks at the map. From right above, the sheet lies in the window as it is. A camera that is
// turned, and goes down beside it, sees how high the parts stand. There is no perspective: what is alike looks alike
// wherever it stands, and a place on the sheet comes to its place in the window by four numbers and its height.

export const DEEPEST = 1.27 // how far down the camera goes: a little more and one would look along the sheet
export const LOWEST = 0.12 // and how near to right above it stays, where the map stands up
// standsFor is where it goes when nobody has chosen: names lean only a little, and two sides of each block show. In a
// window that is higher than wide, as shape says it, it turns less and looks more from above: the sheet fills more of it.
export function standsFor(shape = 1.4) {
  const t = Math.min(1, Math.max(0, (shape - 0.8) / 0.5))
  return { yaw: 0.34 + 0.18 * t, tilt: 0.74 + 0.16 * t }
}

export function cameraOf({ yaw = 0, tilt = 0 } = {}) {
  const [cos, sin, low, up] = [Math.cos(yaw), Math.sin(yaw), Math.cos(tilt), Math.sin(tilt)]
  const [a, b, c, d] = [cos, sin * low, -sin, cos * low]
  const det = a * d - b * c
  return {
    yaw,
    tilt,
    flat: !yaw && !tilt,
    matrix: [a, b, c, d],
    up, // how much of a height one sees
    near: 1 + 0.42 * Math.min(1, tilt / 0.6), // how much nearer a folder has to be than on the flat map before it opens
    // put is where a place of the sheet, at a height over it, is seen; take the place at that height that is seen there.
    put: (x, y, z = 0) => [a * x + c * y, b * x + d * y - z * up],
    take: (x, y, z = 0) => [(d * x - c * (y + z * up)) / det, (a * (y + z * up) - b * x) / det],
    // around is the box in the window that holds a block: one that stands on a rectangle of the sheet, from low to high.
    around({ x, y, width, height }, from = 0, to = 0) {
      const [left, top] = [a * x + c * y + Math.min(0, a * width) + Math.min(0, c * height), b * x + d * y + Math.min(0, b * width) + Math.min(0, d * height) - to * up]
      return { x: left, y: top, width: Math.abs(a * width) + Math.abs(c * height), height: Math.abs(b * width) + Math.abs(d * height) + (to - from) * up }
    },
    // meets says whether such a block is what one sees at a place of the window.
    meets(box, from, to, px, py) {
      const [start, end] = [this.take(px, py, from), this.take(px, py, to)]
      let [first, last] = [0, 1]
      for (const [p, q, least, most] of [[start[0], end[0], box.x, box.x + box.width], [start[1], end[1], box.y, box.y + box.height]]) {
        const way = q - p
        if (Math.abs(way) < 1e-9) {
          if (p < least || p > most) return false
          continue
        }
        const [one, two] = [(least - p) / way, (most - p) / way]
        first = Math.max(first, Math.min(one, two))
        last = Math.min(last, Math.max(one, two))
      }
      return first <= last
    },
    // Which of two neighbours is nearer to one who looks: the one further down the sheet, or to the right?
    down: cos >= 0,
    right: sin >= 0,
  }
}

// turned is the quarter turn in which words on the sheet read from left to right. It keeps the one it had until another
// is clearly better, so that they do not flicker at the edge between two.
export function turned(yaw, had = 0) {
  const quarter = Math.PI / 2
  const off = Math.abs((((yaw - had * quarter + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI)
  return off <= quarter * 0.58 ? had : ((Math.round(yaw / quarter) % 4) + 4) % 4
}

// between is a camera on the way from one place to another, the shorter way round.
export function between(from, to, t) {
  const whole = Math.PI * 2
  const way = ((((to.yaw - from.yaw + Math.PI) % whole) + whole) % whole) - Math.PI
  return { yaw: from.yaw + way * t, tilt: from.tilt + (to.tilt - from.tilt) * t }
}
