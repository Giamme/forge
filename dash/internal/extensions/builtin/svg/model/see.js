// see.js: a picture as the model sees it: whole, in the middle of a grey square, and white where it is see-through.
import { AROUND, SIDE } from './about.js'

// placeOf is where in the square a picture is: {x, y, width, height}.
export function placeOf({ width, height }) {
  const by = SIDE / Math.max(width, height)
  const [w, h] = [width, height].map((long) => Math.max(1, Math.round(long * by)))
  return { x: Math.floor((SIDE - w) / 2), y: Math.floor((SIDE - h) / 2), width: w, height: h }
}

const SCALE = Float32Array.from({ length: 256 }, (_, value) => value / 127.5 - 1)

// planesOf turns pixels into the numbers the model was taught with: all reds, all greens, all blues, each from -1 to 1.
export function planesOf(data, Numbers) {
  const n = data.length / 4
  const out = new Numbers(3 * n)
  for (let i = 0, at = 0; i < n; i++, at += 4) {
    out[i] = SCALE[data[at]]
    out[i + n] = SCALE[data[at + 1]]
    out[i + 2 * n] = SCALE[data[at + 2]]
  }
  return out
}

// see answers a picture's numbers; Numbers is the kind of array that the model takes.
export function see({ bitmap, width, height }, Numbers) {
  const at = placeOf({ width, height })
  const to = new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true })
  to.fillStyle = `rgb(${AROUND} ${AROUND} ${AROUND})`
  to.fillRect(0, 0, SIDE, SIDE)
  to.fillStyle = '#fff'
  to.fillRect(at.x, at.y, at.width, at.height)
  to.imageSmoothingQuality = 'high'
  to.drawImage(bitmap, at.x, at.y, at.width, at.height)
  return planesOf(to.getImageData(0, 0, SIDE, SIDE).data, Numbers)
}
