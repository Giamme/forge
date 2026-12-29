// ease.js: how a movement goes from one key to the next. Each takes a part of the time, 0 to 1, and gives a part of
// the way. "smooth" is no curve between two keys but a line through all of them, which clip.js works out.

const { cos, sin, PI } = Math

export const EASES = {
  smooth: { label: 'Smooth', about: 'one soft movement through all keys', of: (t) => t * t * (3 - 2 * t) },
  linear: { label: 'Even', about: 'the same speed all the way', of: (t) => t },
  hold: { label: 'Hold', about: 'stays, then jumps', of: (t) => (t < 1 ? 0 : 1) },
  'ease-in': { label: 'Slow start', about: 'begins slowly', of: (t) => t * t * t },
  'ease-out': { label: 'Slow end', about: 'ends slowly', of: (t) => 1 - (1 - t) ** 3 },
  'ease-in-out': { label: 'Slow both', about: 'begins and ends slowly', of: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2) },
  overshoot: { label: 'Overshoot', about: 'goes a little too far and comes back', of: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2 },
  bounce: { label: 'Bounce', about: 'falls and bounces', of: bounce },
  elastic: { label: 'Spring', about: 'swings about where it arrives', of: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-9 * t) * sin(((t * 9 - 0.75) * 2 * PI) / 3) + 1) },
  sine: { label: 'Swing', about: 'as a pendulum goes', of: (t) => (1 - cos(PI * t)) / 2 },
}

function bounce(t) {
  const [n, d] = [7.5625, 2.75]
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75
  if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375
  return n * (t - 2.625 / d) ** 2 + 0.984375
}

// curve is the ease of four numbers, as CSS has them: cubic-bezier(x1, y1, x2, y2).
export function curve([x1, y1, x2, y2]) {
  const at = (a, b, t) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t * t + t * t * t
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let [low, high, t] = [0, 1, x]
    for (let i = 0; i < 24; i++) {
      const off = at(x1, x2, t) - x
      if (Math.abs(off) < 1e-6) break
      if (off > 0) high = t
      else low = t
      t = (low + high) / 2
    }
    return at(y1, y2, t)
  }
}

export const easeOf = (ease) => (Array.isArray(ease) ? curve(ease) : (EASES[ease] ?? EASES.smooth).of)
