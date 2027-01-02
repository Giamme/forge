// picture.js: the map as a still picture, for the app's own pages, for a message and for an AI: the same cards and
// roads as on the page, drawn once, without it being open.
import { changesOf } from '../map/compare.js'
import { findingsOf } from '../map/health.js'
import { labelOf } from '../map/names.js'
import { sketch } from '../map/sketch.js'
import { cameraOf, standsFor } from './camera.js'
import { readColours } from './colours.js'
import { font, widthOf } from './glyphs.js'
import { heightsOf, heightsOfFelt } from './heights.js'
import { Painter } from './paint.js'
import { Scene } from './scene.js'
import { Solid } from './solid.js'
import { againstOf, lensOf, lensOfFelt, marksOf, spotFor, spotOfFelt, wrongOf } from './spot.js'

// A sketch's cards are as wide as their names, in letters of one of these sizes.
const CARD = { width: 138, most: 300, height: 42 }
const LETTERS = [16, 20, 24]
const EDGE = 28 // what is left free around a picture that is cut to what is on it

// around is what to have in the picture so that some parts are seen where they stand: a file in its folder, and parts
// that lie far from each other by the folders they are in, where the ways to them begin to differ.
export function around(atlas, ids) {
  const chains = [...new Set(ids)].map((id) => atlas.chain(id))
  if (chains.length === 1) return [atlas.get(ids[0]).kind === 'file' ? atlas.get(ids[0]).over : ids[0]]
  let deep = 0
  while (chains.every((chain) => chain[deep + 1] !== undefined && chain[deep + 1] === chains[0][deep + 1])) deep++
  const next = [...new Set(chains.map((chain) => chain[deep + 1] ?? chain[deep]))]
  return next.some((id) => id === chains[0][deep] || atlas.get(id).kind === 'file') ? [chains[0][deep]] : next
}

// still draws on a canvas and answers it. size is the picture's, {width, height}; scale how many dots one of them has.
//   only     just these parts, side by side, with what joins them; else
//   of       the parts to go close to: by default all of the project
//   changes  tell the two states of the atlas apart: 'both', 'before' or 'after'
//   road, parts, one   what stays bright, as spotFor takes it
//   flow, step   a flow, all of it or at one step, counted from 0
//   felt     how far a change is felt (map/felt.js), which stays bright then, tinted and as high as it is near
//   layers, lens, health, history, covered   how the map is looked at
//   solid    what the height of a part says, where the map is to stand up (heights.js)
//   least    cut it to what is on it, but to no less than this, {width, height}: two parts need no large picture
export function still(canvas, atlas, { size, scale = 2, only = null, of = [''], changes = atlas.before ? 'both' : '', layers = false, lens = '', health = false, history = null, covered = null, solid = '', flow = null, step = null, felt = null, colours = readColours(), ground = '', least = null, ...lit }) {
  const shown = only ? sketch(atlas, only) : atlas
  const painter = new (solid ? Solid : Painter)(canvas)
  const camera = cameraOf(solid ? standsFor(size.width / size.height) : {})
  const cards = (letters) => (id) => {
    painter.ctx.font = font(colours, letters, { weight: 600 })
    return { width: Math.round(Math.min(CARD.most, Math.max(CARD.width, widthOf(painter.ctx, labelOf(shown, id)) / 0.84))), height: CARD.height }
  }
  const draw = (letters) => {
    const scene = new Scene(shown, { layers, groups: !only, shape: size.width / size.height, card: letters && cards(letters) })
    painter.draw({
      scene,
      at: scene.view(of, { x: 0, y: 0, ...size }, camera),
      camera,
      size,
      scale,
      colours,
      look: {
        calm: true,
        mode: changes ? 'changes' : health ? 'health' : '',
        show: changes,
        lit: only ? null : felt ? spotOfFelt(atlas, scene.atlas, felt) : spotFor(atlas, scene.atlas, { ...lit, flow, step: flow?.steps[step] }),
        wrong: changes ? wrongOf(changesOf(atlas)) : null,
        picked: only ? [] : (lit.parts ?? []).flatMap((id) => scene.atlas.standing(id)),
        lens: felt ? lensOfFelt(felt, { colours }) : changes ? null : lensOf(atlas, lens, { colours, history, covered }),
        ...(health ? marksOf(scene.atlas, findingsOf(atlas, history)) : scene.layers && !changes && { bad: againstOf(atlas) }),
        flow: flow && { flow, step },
        heights: !solid ? null : felt ? heightsOfFelt(felt) : heightsOf(scene.atlas, changes ? 'changes' : solid, { history }),
      },
    })
    return painter.cuts
  }
  if (!only) draw(0)
  else {
    // The narrowest on which the most names stand in full.
    const cuts = []
    while (cuts.length < LETTERS.length && cuts.at(-1) !== 0) cuts.push(draw(LETTERS[cuts.length]))
    const best = cuts.indexOf(Math.min(...cuts))
    if (best < cuts.length - 1) draw(LETTERS[best])
  }
  if (least) trim(canvas, painter.ctx, least, scale)
  if (ground) {
    const { ctx } = painter
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = colours[ground] ?? ground
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  return canvas
}

// edgesOf is where the dots of a picture ({data, width, height}, as a canvas gives them) are drawn on, or null where
// none is.
export function edgesOf({ data, width, height }) {
  const drawn = (from, to, step) => {
    for (let i = from; i <= to; i += step) if (data[i * 4 + 3]) return true
    return false
  }
  const row = (y) => drawn(y * width, y * width + width - 1, 1)
  let [top, bottom, left, right] = [0, height - 1, 0, width - 1]
  while (top < height && !row(top)) top++
  if (top === height) return null
  while (!row(bottom)) bottom--
  const column = (x) => drawn(top * width + x, bottom * width + x, width)
  while (!column(left)) left++
  while (!column(right)) right--
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}
function trim(canvas, ctx, least, scale) {
  const all = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const box = edgesOf(all)
  if (!box) return
  const [width, height] = ['width', 'height'].map((side) => Math.min(canvas[side], Math.ceil(Math.max(least[side], box[side] / scale + EDGE * 2) * scale)))
  Object.assign(canvas, { width, height })
  ctx.putImageData(all, Math.round((width - box.width) / 2) - box.x, Math.round((height - box.height) / 2) - box.y, box.x, box.y, box.width, box.height)
}
