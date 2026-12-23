// outline.js: a shape as a small drawing of its outline, for the keys that pick one.
import { svg } from '../~kit/html.js'

export function outline({ width, height }, size = 16) {
  const room = size - 2
  const scale = room / Math.max(width, height)
  const [w, h] = [Math.max(4, width * scale), Math.max(4, height * scale)]
  return svg`<svg class="outline" width=${size} height=${size} viewBox="0 0 ${size} ${size}" aria-hidden="true"><rect x=${(size - w) / 2} y=${(size - h) / 2} width=${w} height=${h} rx="1.5"></rect></svg>`
}
