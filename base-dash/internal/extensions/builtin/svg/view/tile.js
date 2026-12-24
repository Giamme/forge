// tile.js: the icon of an app as people will see it: on the page, where it follows a control at once, and as the dots of
// its files. How it sits on its square is said by doc/tile.js, for both, and what a place does to it by doc/places.js.
import { html, nothing } from '../~kit/html.js'
import { toBlob } from '../~kit/picture.js'
import { ico } from '../doc/pack.js'
import './look.js'
import { alone, dataOf, drawn } from './picture.js'

const share = (v) => `${Math.round(v * 1e4) / 100}%`
const blank = (px, how) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: px, height: px })
  return { canvas, pen: canvas.getContext('2d', how) }
}

// icon shows a screen of placesOf as large as px, with a ring around what is safe if one wants it.
export function icon({ look, under = 'none', cut = 0, shows = 1, safe = 0, tint, wash }, px, ring = false) {
  const { drawing, scheme, ink, ground, round, margin, gray, shape } = look
  const at = `inset: ${share((1 - look.share) / 2)}`
  const mark = shape
    ? html`<i class="mark" style=${`${at}; background: ${tint}; mask: url("${dataOf(alone(drawing, { scheme, ink }))}") center / contain no-repeat`}></i>`
    : html`<svg-look class="mark" style=${at} .what=${{ text: drawing.text, scheme, ink }}></svg-look>`
  return html`<span class="icon" style=${`width: ${px}px; height: ${px}px; border-radius: ${share(cut)}; background: ${under}`}>
    <span class="whole" style=${`inset: ${share((1 - 1 / shows) / 2)}${gray ? `; filter: grayscale(1) brightness(${gray})` : ''}`}>
      ${ground ? html`<i class="tile-of" style=${`background: ${ground}; clip-path: inset(${share(margin)} round ${share(round)})`}>${mark}</i>` : mark}
      ${ring ? html`<i class="ring" style=${`inset: ${share((1 - safe) / 2)}`}></i>` : nothing}
    </span>
    ${wash ? html`<i class="wash" style=${`background: ${wash}`}></i>` : nothing}
  </span>`
}

// dots are a look on a canvas of so many: with no see-through ones in it where it covers all of them, as a store asks.
export async function dots(look, px) {
  const { drawing, scheme, ink, ground, round, margin, gray, shape } = look
  const { canvas, pen } = blank(px, { alpha: !ground || round > 0 || margin > 0 })
  if (gray) pen.filter = `grayscale(1) brightness(${gray})`
  if (ground) {
    const edge = margin * px
    pen.fillStyle = ground
    pen.beginPath()
    pen.roundRect(edge, edge, px - 2 * edge, px - 2 * edge, round * (px - 2 * edge))
    pen.fill()
    if (look.cut) pen.clip()
  }
  // Whole dots are left at both sides of it, so that what is straight in it stays sharp.
  const edge = Math.round((px * (1 - look.share)) / 2)
  const size = px - 2 * edge
  pen.drawImage(await drawn(drawing, { width: size, height: size, scheme, ink }), edge, edge)
  pen.filter = 'none'
  if (shape) paint(pen, '#000000', 'source-in')
  return canvas
}
function paint(pen, color, how = 'source-over') {
  pen.globalCompositeOperation = how
  pen.fillStyle = color
  pen.fillRect(0, 0, pen.canvas.width, pen.canvas.height)
  pen.globalCompositeOperation = 'source-over'
}

// stamp is a screen's icon on a canvas of so many dots, as the place shows it.
export async function stamp({ look, under, cut = 0, shows = 1, tint, wash }, px) {
  const whole = Math.round(px / shows)
  const from = await dots(look, whole)
  if (look.shape) paint(from.getContext('2d'), tint, 'source-in')
  if (wash) paint(from.getContext('2d'), wash, 'multiply')
  const { canvas, pen } = blank(px)
  pen.beginPath()
  pen.roundRect(0, 0, px, px, cut * px)
  pen.clip()
  if (under) paint(pen, under)
  pen.drawImage(from, Math.round((px - whole) / 2), Math.round((px - whole) / 2))
  return canvas
}

// contentOf is what a file of pack.js holds: a text, or bytes.
export async function contentOf({ as, px, sizes, type }, source, plan) {
  if (type === 'svg') return source.file(plan)
  const look = source.look(as, plan)
  const bytes = async (at) => (await toBlob(await dots(look, at), type === 'webp' ? 'image/webp' : 'image/png', 1)).arrayBuffer()
  if (!sizes) return bytes(px)
  const pictures = []
  for (const at of sizes) pictures.push({ px: at, bytes: await bytes(at) })
  return ico(pictures)
}
