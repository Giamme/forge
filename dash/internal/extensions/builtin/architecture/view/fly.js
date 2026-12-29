// fly.js: the way from one place on the map to another. Far places are reached by going up, over and down again, so
// that one sees where one goes. The way is that of van Wijk and Nuij, "Smooth and efficient zooming and panning".

const RHO = 1.35

// fly answers {long, at(t)}: how long the way is, and the view on it from 0 to 1. A view is {x, y, zoom} as the stage
// has it, size that of the window.
export function fly(from, to, size) {
  const seen = ({ x, y, zoom }) => [(size.width / 2 - x) / zoom, (size.height / 2 - y) / zoom, size.width / zoom]
  const [ux0, uy0, w0] = seen(from)
  const [ux1, uy1, w1] = seen(to)
  const [dx, dy] = [ux1 - ux0, uy1 - uy0]
  const d2 = dx * dx + dy * dy
  const back = (x, y, w) => {
    const zoom = size.width / w
    return { x: size.width / 2 - x * zoom, y: size.height / 2 - y * zoom, zoom }
  }
  if (d2 < (Math.min(w0, w1) * 1e-6) ** 2) {
    const long = Math.log(w1 / w0) / RHO
    return { long: Math.abs(long), at: (t) => back(ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(RHO * t * long)) }
  }
  const d1 = Math.sqrt(d2)
  const b0 = (w1 * w1 - w0 * w0 + RHO ** 4 * d2) / (2 * w0 * RHO ** 2 * d1)
  const b1 = (w1 * w1 - w0 * w0 - RHO ** 4 * d2) / (2 * w1 * RHO ** 2 * d1)
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0)
  const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1)
  const long = (r1 - r0) / RHO
  // Too far for the numbers a computer has: one is there at once.
  if (!Number.isFinite(long)) return { long: 0, at: () => to }
  return {
    long,
    at(t) {
      const s = t * long
      const cosh = Math.cosh(r0)
      const u = (w0 / (RHO ** 2 * d1)) * (cosh * Math.tanh(RHO * s + r0) - Math.sinh(r0))
      return back(ux0 + u * dx, uy0 + u * dy, (w0 * cosh) / Math.cosh(RHO * s + r0))
    },
  }
}
