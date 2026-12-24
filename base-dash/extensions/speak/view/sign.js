// sign.js: a voice's sign: nine bars, the shape of its own sound where it says its name.
import { html, svg } from '../~kit/html.js'

const WIDE = 2 // of a bar
const GAP = 1.5

export function sign({ sign: bars }, size = 16) {
  const width = bars.length * WIDE + (bars.length - 1) * GAP
  const high = 20
  return html`<svg class="sign" viewBox="0 0 ${width} ${high}" width=${(size * width) / high} height=${size} aria-hidden="true">
    ${[...bars].map((n, i) => svg`<rect x=${i * (WIDE + GAP)} y=${(high - (Number(n) / 9) * high) / 2} width=${WIDE} height=${(Number(n) / 9) * high} rx="1"></rect>`)}
  </svg>`
}
